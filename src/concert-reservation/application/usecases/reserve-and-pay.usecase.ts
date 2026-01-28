/**
 * 예약/결제 유스케이스
 * STEP5의 아쉬운 구현 (의도적)
 * 
 * 문제점:
 * 1. 좌석 중복 예약: 조건부 UPDATE를 사용하지 않고 앱 레이어에서만 체크
 *    → 읽고(read) 쓰고(write) 사이에 레이스 조건 발생
 * 2. 잔액 차감: balance를 먼저 읽은 후에 안에서 차감하고 save
 *    → 동시에 여러 요청이 같은 balance를 읽으면 중복 차감 가능
 * 3. 조건부 UPDATE 사용 안 함: deductConditionally가 있지만 사용하지 않음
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

    // 2. 좌석 상태 확인: AVAILABLE이어야 함 (앱 레이어 체크만)
    // 문제: 조건부 UPDATE를 사용하지 않음 → 레이스 조건 발생
    if (!seat.isAvailable()) {
      throw new SeatAlreadyReservedError(command.seatId);
    }

    // 3. 사용자 잔액 조회
    const balance = await this.balanceRepository.findByUserId(command.userId);
    if (!balance) {
      throw new Error(`Balance not found for user ${command.userId}`);
    }

    // 4. 잔액 확인: 충분한지 확인 (앱 레이어 체크만)
    // 문제: 조건부 UPDATE를 사용하지 않음 → 레이스 조건 발생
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

    // 잔액 차감 (일반 save 사용, 낙관적 락이 있지만 예외처리 미흡)
    balance.deduct(seat.price);
    await this.balanceRepository.save(balance);

    // 좌석을 SOLD로 변경 (일반 save 사용, 조건부 UPDATE 안 함)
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
