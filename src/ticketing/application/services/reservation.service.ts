import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { DistributedLock } from 'src/common/decorators/distributed-lock.decorator';
import { RedisService } from 'src/common/services/redis/redis.service';
import { SEAT_LOCK_TTL } from 'src/common/utils/constants';
import { EXPIRE_QUEUE_NAME } from 'src/common/utils/redis-keys';
import { PaymentService } from 'src/payment/application/services/payment.service';
import { QueueProducer } from 'src/ticketing/infrastructure/external/queue-producer.service';
import {
	PaymentResponseDto,
	ReserveResponseDto,
} from '../../controllers/dtos/response.dto';
import { Reservation, ReservationStatus } from '../domain/models/reservation';
import { Seat, SeatStatus } from '../domain/models/seat';
import { IReservationRepository } from '../domain/repositories/ireservation.repository';
import { ISeatRepository } from '../domain/repositories/iseat.repository';
import { ITokenService } from './interfaces/itoken.service';
import { SeatLockService } from './seat-lock.service';

@Injectable()
export class ReservationService {
	constructor(
		@Inject('ISeatRepository')
		private readonly seatRepository: ISeatRepository,
		@Inject('IReservationRepository')
		private readonly reservationRepository: IReservationRepository,
		@Inject('QueueTokenService')
		private readonly queueTokenService: ITokenService,
		@Inject('PaymentTokenService')
		private readonly paymentTokenService: ITokenService,
		private readonly seatLockService: SeatLockService,
		private readonly paymentService: PaymentService,
		private readonly txHost: TransactionHost<TransactionalAdapterPrisma>,
		private readonly queueProducer: QueueProducer,
		private readonly redisService: RedisService,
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

		/**
		 * [아쉬운 사례]
		 * - 예약 성공 시 랭킹 업데이트를 위해 Redis 직접 호출 (결합도 높음)
		 * - 콘서트 ID를 가져오기 위해 조회가 필요하나, 여기서는 단순화를 위해 scheduleId를 랭킹 키 멤버로 사용 (지표 애매함)
		 * - 여기서는 랭킹의 지표를 "예약 시도 횟수" 정도로 취급
		 */
		const seat = await this.seatRepository.findOne(seatId);
		await this.redisService.zincrby('concert:ranking', 1, String(seat.scheduleId));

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

			return updatedReservation;
		});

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
