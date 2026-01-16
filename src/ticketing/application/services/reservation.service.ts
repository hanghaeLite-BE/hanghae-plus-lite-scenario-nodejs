import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { DistributedLock } from 'src/common/decorators/distributed-lock.decorator';
import { DomainEventBus } from 'src/common/services/domain-event.bus';
import { RedisService } from 'src/common/services/redis/redis.service';
import { SEAT_LOCK_TTL } from 'src/common/utils/constants';
import { EXPIRE_QUEUE_NAME } from 'src/common/utils/redis-keys';
import { PaymentService } from 'src/payment/application/services/payment.service';
import { QueueProducer } from 'src/ticketing/infrastructure/external/queue-producer.service';
import { ReservationCompletedEvent } from '../domain/events/reservation-completed.event';
import {
	PaymentResponseDto,
	ReserveResponseDto,
} from '../../controllers/dtos/response.dto';
import { Reservation, ReservationStatus } from '../domain/models/reservation';
import { Seat, SeatStatus } from '../domain/models/seat';
import { IConcertRepository } from '../domain/repositories/iconcert.repository';
import { IRankingRepository } from '../domain/repositories/iranking.repository';
import { IReservationRepository } from '../domain/repositories/ireservation.repository';
import { ISeatRepository } from '../domain/repositories/iseat.repository';
import { ITokenService } from './interfaces/itoken.service';
import { SeatLockService } from './seat-lock.service';

@Injectable()
export class ReservationService {
	private readonly logger = new Logger(ReservationService.name);

	constructor(
		@Inject('ISeatRepository')
		private readonly seatRepository: ISeatRepository,
		@Inject('IConcertRepository')
		private readonly concertRepository: IConcertRepository,
		@Inject('IReservationRepository')
		private readonly reservationRepository: IReservationRepository,
		@Inject('IRankingRepository')
		private readonly rankingRepository: IRankingRepository,
		@Inject('QueueTokenService')
		private readonly queueTokenService: ITokenService,
		@Inject('PaymentTokenService')
		private readonly paymentTokenService: ITokenService,
		private readonly seatLockService: SeatLockService,
		private readonly paymentService: PaymentService,
		private readonly txHost: TransactionHost<TransactionalAdapterPrisma>,
		private readonly queueProducer: QueueProducer,
		private readonly domainEventBus: DomainEventBus,
	) {}

	@DistributedLock((args) => `seat:${args[1]}`, 3000)
	async temporaryReserve(
		userId: number,
		seatId: number,
		queueToken: string,
	): Promise<ReserveResponseDto> {
		// 분산락이 이미 획득된 상태로 이 메서드가 실행됨
		// token verify
		const isValidToken = await this.queueTokenService.verifyToken(
			userId,
			queueToken,
		);
		if (!isValidToken) {
			throw new Error('Invalid queue token');
		}

		// if success, issue payment token - set Redis
		const { token: paymentToken } = await this.paymentTokenService.createToken({
			userId,
			seatId,
		});

		// 트랜잭션 시작
		const newReservation = await this.txHost.withTransaction(async () => {
			// domain logic
			const seat = await this.seatRepository.findOne(seatId);
			seat.setReserved();
			const reservation = new Reservation({
				userId,
				seatId: seat.id,
				purchasePrice: seat.price,
			});

			// transaction
			return await this._reserveWithPessimisticLock(seat, reservation);
		});

		// 5분뒤 만료 작업을 큐에 추가
		await this.queueProducer.addJob(
			EXPIRE_QUEUE_NAME,
			{
				reservationId: newReservation.id,
				seatId: seatId,
				lockToken: queueToken, // 잠금 해제시 필요
			},
			{
				delay: SEAT_LOCK_TTL * 1000, // 5분 지연!!
			},
		);

		return {
			reservationId: newReservation.id,
			paymentToken,
		};
	}

	@Transactional()
	async _reserveWithOptimisticLock(
		seat: Seat,
		reservation: Reservation,
	): Promise<Reservation> {
		const seatBefore = await this.seatRepository.findOne(seat.id);
		if (seatBefore.status !== SeatStatus.AVAILABLE) {
			throw new ConflictException('ALREADY_RESERVED');
		}
		await this.seatRepository.update(seat, SeatStatus.AVAILABLE);
		const newReservation = await this.reservationRepository.create(reservation);
		return newReservation;
	}

	@Transactional()
	async _reserveWithPessimisticLock(
		seat: Seat,
		reservation: Reservation,
	): Promise<Reservation> {
		const seatBefore = await this.seatRepository.selectForUpdate(seat.id);
		console.log('seatBefore', seatBefore);
		if (seatBefore.status !== SeatStatus.AVAILABLE) {
			throw new ConflictException('ALREADY_RESERVED');
		}
		await this.seatRepository.update(seat, SeatStatus.AVAILABLE);
		const newReservation = await this.reservationRepository.create(reservation);
		console.log('newReservation', newReservation);
		return newReservation;
	}

	async confirmReservation(
		userId: number,
		reservationId: number,
		paymentToken: string,
	): Promise<PaymentResponseDto> {
		// verify
		const isValidToken = await this.paymentTokenService.verifyToken(
			userId,
			paymentToken,
		);
		if (!isValidToken) {
			throw new Error('Invalid payment token');
		}

		/**
		 * [STEP 8 - 좋은 사례: Application Event]
		 * 트랜잭션 커밋 후 이벤트 발행
		 *
		 * 흐름:
		 * 1. 트랜잭션 실행: 예약 상태/좌석/포인트 변경 + 이벤트 발행 준비
		 * 2. 트랜잭션 커밋 성공
		 * 3. 커밋 이후: eventBus.publishAll()로 데이터 플랫폼에 전송
		 *
		 * 장점:
		 * - 롤백되면 이벤트가 발행되지 않음 (데이터 손실 방지)
		 * - 외부 API 실패가 도메인 트랜잭션에 영향을 주지 않음
		 * - 트랜잭션과 외부 호출이 명확히 분리됨
		 */
		const updatedReservation = await this.txHost.withTransaction(async () => {
			// 예약상태 변경
			const reservation =
				await this.reservationRepository.findOne(reservationId);
			console.log('🟡reservation', reservation);
			if (reservation.status !== ReservationStatus.PENDING) {
				throw new Error('NOT_PENDING_RESERVATION');
			}
			reservation.setConfirmed();
			const updatedReservation = await this.reservationRepository.update(
				reservation,
				ReservationStatus.PENDING,
			);

			// 좌석상태 변경
			const seat = await this.seatRepository.findOne(reservation.seatId);
			seat.setSold();
			await this.seatRepository.update(seat, SeatStatus.RESERVED);

			// 결제 모듈 호출
			await this.paymentService.use(userId, reservation.purchasePrice);

			// ✨ [좋은 사례] 트랜잭션 내부에서는 이벤트 생성 및 등록만 한다
			// 실제 외부 API 호출은 트랜잭션 커밋 이후에 발생한다
			const reservationCompletedEvent = new ReservationCompletedEvent(
				uuidv4(), // eventId
				updatedReservation.id,
				userId,
				seat.scheduleId,
				seat.id,
				updatedReservation.purchasePrice,
				new Date(),
			);

			// 나중에 발행할 이벤트로 등록 (아직 발행하지 않음)
			this.domainEventBus.addEventToPublish(reservationCompletedEvent);

			return updatedReservation;
		});

		// ✨ [좋은 사례] 트랜잭션 커밋 성공 후 이벤트 발행
		// 롤백되었다면 여기에 도달하지 않음
		await this.domainEventBus.publishAll();

		/**
		 * [좋은 사례: 랭킹 시스템 연동]
		 * - 결제 확정 시점에 랭킹 데이터 업데이트
		 * - DB를 소스 오브 트루스로 활용하여 정합성 확보
		 * - 비동기 오버헤드를 고려하여 우선 동기 호출하되, 랭킹 업데이트 로직 내에서 멱등성 보장
		 */
		const seat = await this.seatRepository.findOne(updatedReservation.seatId);
		const schedules = await this.concertRepository.findSchedules(seat.scheduleId);
		const schedule = schedules.find((s) => s.id === seat.scheduleId);

		// DB에서 확정 판매량을 직접 조회하여 정확한 매진 판별
		const reservations = await this.reservationRepository.findAll();
		const confirmedCount = reservations.filter(
			(r) =>
				r.seatId &&
				r.status === ReservationStatus.CONFIRMED &&
				true,
		).length;

		await this.rankingRepository.updateSalesInfo(
			schedule.concertId,
			schedule.totalSeats,
			confirmedCount,
		);

		await this.paymentTokenService.deleteToken(paymentToken);

		return {
			reservation: {
				id: updatedReservation.id,
				seatId: updatedReservation.seatId,
				purchasePrice: updatedReservation.purchasePrice,
				status: updatedReservation.status,
				paidAt: updatedReservation.paidAt,
			},
		};
	}
}
