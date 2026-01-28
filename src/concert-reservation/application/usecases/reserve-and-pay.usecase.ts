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
 * 5. 결제 성공 시 데이터 플랫폼에 예약 정보 전송 (트랜잭션 내부)
 * 
 * STEP8: "일반적인 사례" (개선 전)
 * - 문제점: 플랫폼 API 호출이 트랜잭션 내부에서 일어남
 * - 결과: 네트워크 지연이 전체 트랜잭션 시간을 늘림
 * - 결과: 플랫폼 전송 실패 시 전체 예약 로직 실패 가능성
 */

import { QueryRunner } from 'typeorm';
import { ReserveAndPayCommand } from '../dtos/reserve-and-pay.command';
import { ReserveAndPayResult } from '../dtos/reserve-and-pay.result';
import { ISeatRepository } from '../../domain/ports/seat.repository';
import { IReservationRepository } from '../../domain/ports/reservation.repository';
import { IBalanceRepository } from '../../domain/ports/balance.repository';
import { IPaymentGateway } from '../../domain/ports/payment.gateway';
import { IDataPlatformClient } from '../../infrastructure/external/data-platform/data-platform.client';
import { Reservation, ReservationStatus } from '../../domain/entities/reservation.entity';
import { SeatAlreadyReservedError } from '../../domain/errors/seat-already-reserved.error';
import { InsufficientBalanceError } from '../../domain/errors/insufficient-balance.error';

export class ReserveAndPayUseCase {
  constructor(
    private seatRepository: ISeatRepository,
    private balanceRepository: IBalanceRepository,
    private reservationRepository: IReservationRepository,
    private paymentGateway: IPaymentGateway,
    private dataPlatformClient: IDataPlatformClient,
  ) {}

  /**
   * 명시적 QueryRunner를 받아 트랜잭션 내에서 실행
   * 이 메서드는 순수하게 도메인 로직만 수행하고,
   * 이벤트 발행은 Facade에서 commit 이후에 처리함
   */
  async executeWithQueryRunner(
    command: ReserveAndPayCommand,
    queryRunner: QueryRunner,
  ): Promise<ReserveAndPayResult> {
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

    // 5. 결제 실행
    const paymentSuccess = await this.paymentGateway.processPayment(
      command.seatId,
      seat.price,
    );

    if (!paymentSuccess) {
      throw new Error('Payment failed');
    }

    // 6. 결제 성공 - 상태 변경 시작

    // 잔액 차감
    balance.deduct(seat.price);
    await this.balanceRepository.save(balance);

    // 좌석을 SOLD로 변경
    seat.markAsSold();
    await this.seatRepository.save(seat);

    // 예약 기록 생성
    const reservation = new Reservation(
      0,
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

    // 이벤트 발행은 Facade에서 commit 이후에 처리함
    // (이 메서드에서는 외부 시스템 호출 없음)

    return new ReserveAndPayResult(
      savedReservation.id,
      savedReservation.userId,
      savedReservation.concertId,
      savedReservation.seatId,
      savedReservation.paidPrice,
    );
  }

  /**
   * STEP8: 기존 execute 메서드 (호환성을 위해 유지)
   * 
   * STEP8의 "일반적인 사례"에서 사용하던 메서드
   * 이 메서드는 트랜잭션 내에서 외부 API 호출을 수행함 (문제가 있는 패턴)
   */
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

    // 7. STEP8: 데이터 플랫폼에 예약 정보 전송
    // "일반적인 사례": 트랜잭션 내부에서 외부 API 호출
    // 문제점: 네트워크 지연이 트랜잭션 시간 늘림, 실패 시 전체 로직 영향
    try {
      await this.dataPlatformClient.postReservationEvent({
        reservationId: savedReservation.id,
        userId: savedReservation.userId,
        concertId: savedReservation.concertId,
        seatId: savedReservation.seatId,
        paidAmount: savedReservation.paidPrice,
        occurredAt: savedReservation.createdAt,
      });
    } catch (error) {
      // STEP8: 애매한 실패 처리
      // - 옵션1: 예외를 다시 던짐 -> 트랜잭션 전체 롤백 (사용자 관점에서 혼란)
      // - 옵션2: 로그만 하고 계속 -> 예약은 성공하나 플랫폼 전송 실패
      // 현재: 로그만 하고 계속하는 패턴 (나쁜 패턴)
      console.error(
        `Failed to send reservation event to data platform for reservation ${savedReservation.id}:`,
        error,
      );
      // 실패해도 무시하고 예약 결과 반환
    }

    return new ReserveAndPayResult(
      savedReservation.id,
      savedReservation.userId,
      savedReservation.concertId,
      savedReservation.seatId,
      savedReservation.paidPrice,
    );
  }
}
