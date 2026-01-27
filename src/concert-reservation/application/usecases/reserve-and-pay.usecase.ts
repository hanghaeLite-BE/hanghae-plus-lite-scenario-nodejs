/**
 * 예약/결제 유스케이스
 * 클린 아키텍처의 핵심 비즈니스 로직
 * 
 * 순서:
 * 1. 좌석 조회 및 상태 확인 (AVAILABLE이어야 함)
 * 2. 사용자 잔액 조회 및 확인 (금액이 충분해야 함)
 * 3. 결제 실행
 * 4. 결제 성공 시:
 *    - 잔액 차감 저장
 *    - 좌석 SOLD 상태로 변경 저장
 *    - 예약 기록 생성 저장
 * 5. 결제 실패 시: 아무것도 저장하지 않음
 */

import { ReserveAndPayCommand } from '../dtos/reserve-and-pay.command';
import { ReserveAndPayResult } from '../dtos/reserve-and-pay.result';
import { ISeatRepository } from '../../domain/ports/seat.repository';
import { IReservationRepository } from '../../domain/ports/reservation.repository';
import { IBalanceRepository } from '../../domain/ports/balance.repository';
import { IPaymentGateway } from '../../domain/ports/payment.gateway';
import { Reservation, ReservationStatus } from '../../domain/entities/reservation.entity';
import { SeatAlreadyReservedError } from '../../domain/errors/seat-already-reserved.error';
import { InsufficientBalanceError } from '../../domain/errors/insufficient-balance.error';

export class ReserveAndPayUseCase {
  constructor(
    private seatRepository: ISeatRepository,
    private balanceRepository: IBalanceRepository,
    private reservationRepository: IReservationRepository,
    private paymentGateway: IPaymentGateway,
  ) {}

  async execute(command: ReserveAndPayCommand): Promise<ReserveAndPayResult> {
    // 1. 좌석 조회
    const seat = await this.seatRepository.findById(
      command.seatId,
      command.concertId,
    );
    if (!seat) {
      throw new Error(`Seat ${command.seatId} not found`);
    }

    // 2. 좌석 상태 확인: AVAILABLE이어야 함
    if (!seat.isAvailable()) {
      throw new SeatAlreadyReservedError(command.seatId);
    }

    // 3. 사용자 잔액 조회
    const balance = await this.balanceRepository.findByUserId(command.userId);
    if (!balance) {
      throw new Error(`Balance not found for user ${command.userId}`);
    }

    // 4. 잔액 확인: 충분한지 확인
    if (!balance.hasEnoughBalance(seat.price)) {
      throw new InsufficientBalanceError(balance.amount, seat.price);
    }

    // 5. 결제 실행 (이 시점에서 아직 어떤 상태도 변경하지 않음)
    const paymentSuccess = await this.paymentGateway.processPayment(
      command.seatId,
      seat.price,
    );

    if (!paymentSuccess) {
      throw new Error('Payment failed');
    }

    // 6. 결제 성공 - 상태 변경 시작 (이전 단계에서 실패했으면 여기 도달 안 함)

    // 잔액 차감
    balance.deduct(seat.price);
    await this.balanceRepository.save(balance);

    // 좌석을 SOLD로 변경
    seat.markAsSold();
    await this.seatRepository.save(seat);

    // 예약 기록 생성 (ID는 DB 생성)
    const reservation = new Reservation(
      0, // 새로운 예약이므로 임시 ID
      command.userId,
      command.concertId,
      command.seatId,
      ReservationStatus.CONFIRMED,
      seat.price,
      new Date(),
      new Date(),
    );
    const savedReservation = await this.reservationRepository.save(
      reservation,
    );

    return new ReserveAndPayResult(
      savedReservation.id,
      savedReservation.userId,
      savedReservation.concertId,
      savedReservation.seatId,
      savedReservation.paidPrice,
    );
  }
}
