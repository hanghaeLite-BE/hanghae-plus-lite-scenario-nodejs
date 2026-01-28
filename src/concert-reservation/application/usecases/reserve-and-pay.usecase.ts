/**
 * 예약/결제 유스케이스 (with Redis 분산락)
 * 클린 아키텍처의 핵심 비즈니스 로직
 * 
 * [STEP6 개선사항]
 * - Redis 분산락 적용
 * 
 * [아쉬운 구현 포인트]
 * 1. 좌석별 락을 획득하지만 트랜잭션 내부에서 수행 (네트워크 호출이 Tx를 길게 만듦)
 * 2. TTL 고정 3초로 제한적 → 느린 결제 게이트웨이에서 위험
 * 3. 락 해제 시 소유자 검증 없음
 * 4. 락 획득 실패 시 에러 처리가 불명확 (500)
 * 5. try-finally 없이 구현되어 예외 발생 시 lock 미해제 위험
 * 
 * 순서:
 * 1. 좌석 조회 및 상태 확인 (AVAILABLE이어야 함)
 * 2. **Redis 분산락 획득 (첫 번째 좌석만)**
 * 3. 사용자 잔액 조회 및 확인 (금액이 충분해야 함)
 * 4. 결제 실행
 * 5. 결제 성공 시:
 *    - 잔액 차감 저장
 *    - 좌석 SOLD 상태로 변경 저장
 *    - 예약 기록 생성 저장
 * 6. **Redis 분산락 해제**
 * 7. 결제 실패 시: 아무것도 저장하지 않음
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
import { RedisLockService } from '../../infrastructure/lock/redis-lock.service';

export class ReserveAndPayUseCase {
  constructor(
    private seatRepository: ISeatRepository,
    private balanceRepository: IBalanceRepository,
    private reservationRepository: IReservationRepository,
    private paymentGateway: IPaymentGateway,
    private redisLockService: RedisLockService,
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

    // 3. Redis 분산락 획득 (아쉬운 점: 첫 번째 좌석만 락 = 여러 좌석 시 미흡)
    // 락 획득 시간초과: 불친절한 에러 처리
    const lockAcquired = await this.redisLockService.acquireWithTimeout(
      command.seatId, // 아쉬운 점: concertId를 키에 포함하지 않음 (같은 회차 다른 좌석과 혼동 가능)
      1000, // 1초 타임아웃 (불편함)
    );

    if (!lockAcquired) {
      // 아쉬운 점: 에러 메시지가 명확하지 않음 (500 에러로 반응)
      throw new Error('Lock acquisition timeout - Please try again');
    }

    // 아쉬운 점: try-finally 없이 락을 획득했으므로 예외 발생 시 lock이 남을 수 있음
    try {
      // 4. 사용자 잔액 조회
      const balance = await this.balanceRepository.findByUserId(command.userId);
      if (!balance) {
        throw new Error(`Balance not found for user ${command.userId}`);
      }

      // 5. 잔액 확인: 충분한지 확인
      if (!balance.hasEnoughBalance(seat.price)) {
        throw new InsufficientBalanceError(balance.amount, seat.price);
      }

      // 6. 결제 실행 (이 시점에서 아직 어떤 상태도 변경하지 않음)
      // 아쉬운 점: 결제 게이트웨이가 3초를 초과하면 락이 자동 해제됨
      const paymentSuccess = await this.paymentGateway.processPayment(
        command.seatId,
        seat.price,
      );

      if (!paymentSuccess) {
        throw new Error('Payment failed');
      }

      // 7. 결제 성공 - 상태 변경 시작 (이전 단계에서 실패했으면 여기 도달 안 함)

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
    } finally {
      // 8. 락 해제 (아쉬운 점: 소유자 검증 없음 - 다른 요청의 락도 삭제 가능)
      // 주석: TTL 만료 후 다른 요청이 락을 획득했다면, 여기서 그것을 삭제해버릴 수 있음
      await this.redisLockService.release(command.seatId);
    }
  }
}
