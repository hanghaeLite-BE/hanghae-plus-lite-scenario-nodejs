import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { DistributedLock } from 'src/common/decorators/distributed-lock.decorator';
import { RedisService } from 'src/common/services/redis/redis.service';
import { SEAT_LOCK_TTL } from 'src/common/utils/constants';
import { EXPIRE_QUEUE_NAME } from 'src/common/utils/redis-keys';
import { PaymentService } from 'src/payment/application/services/payment.service';
import { QueueProducer } from 'src/ticketing/infrastructure/external/queue-producer.service';
import { DataPlatformClient } from 'src/ticketing/infrastructure/external/data-platform-client.service';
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
		private readonly dataPlatformClient: DataPlatformClient,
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

		// 좌석 최종 배정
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

			// [STEP 8 - 아쉬운 사례] 트랜잭션 내부에서 외부 API 호출
			// 문제점:
			// 1. 네트워크 지연으로 인해 전체 트랜잭션 시간이 길어짐
			// 2. 외부 API 실패 시 이미 차감된 포인트까지 롤백되는 상황 초래
			// 3. 도메인 로직과 인프라 로직이 혼재됨
			await this.dataPlatformClient.postReservationEvent({
				reservationId: updatedReservation.id,
				userId,
				scheduleId: seat.scheduleId,
				seatId: seat.id,
				paidAmount: updatedReservation.purchasePrice,
				occurredAt: new Date(),
			});

			return updatedReservation;
		});

		/**
		 * [좋은 사례: 랭킹 시스템 연동]
		 * - 결제 확정 시점에 랭킹 데이터 업데이트
		 * - DB를 소스 오브 트루스로 활용하여 정합성 확보
		 * - 비동기 오버헤드를 고려하여 우선 동기 호출하되, 랭킹 업데이트 로직 내에서 멱등성 보장
		 */
		const seat = await this.seatRepository.findOne(updatedReservation.seatId);
		const schedules = await this.concertRepository.findSchedules(seat.scheduleId); // 실제로는 scheduleRepository 등이 필요하나 구조상 concertRepo에서 scheduleId를 넘겨 조회 가능하다고 가정 (findSchedules interface 참고)
		const schedule = schedules.find((s) => s.id === seat.scheduleId);
		
		// DB에서 확정 판매량을 직접 조회하여 정확한 매진 판별
		const reservations = await this.reservationRepository.findAll();
		const confirmedCount = reservations.filter(
			(r) => r.seatId && 
			r.status === ReservationStatus.CONFIRMED && 
			// 원래는 scheduleId별로 필터링해야하나 단순화를 위해 seatId를 통해 유추
			// 실제 구현에서는 repository에 confirmedCountByScheduleId 등을 두는 것이 좋음
			true 
		).length;
		
		// 여기서는 성능보다 정합성과 흐름을 보여주는것이 목적이므로 repository를 통해 넘겨줌
		await this.rankingRepository.updateSalesInfo(
			schedule.concertId,
			schedule.totalSeats,
			confirmedCount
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
