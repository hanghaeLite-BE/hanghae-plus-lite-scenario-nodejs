/**
 * Reserve-and-Pay Facade
 * 
 * 분산락 + 명시적 트랜잭션 제어 + Application Event 발행
 * 
 * 락 전략:
 * 1. 좌석 락: lock:seat:{concertId}:{seatId}
 * 2. 잔액 락: lock:balance:{userId}
 * 
 * 획득 순서 (교착 위험 완화):
 * - 항상 좌석 락 먼저 획득
 * - 그 다음 잔액 락
 * 
 * TTL: 10초 (결제 게이트웨이 호출 포함)
 * 
 * 트랜잭션 제어 (핵심 개선):
 * 1. 좌석 락 획득
 * 2. 잔액 락 획득
 * 3. QueryRunner로 트랜잭션 시작
 * 4. UseCase 호출 (DB 비즈니스 로직만, 이벤트는 없음)
 * 5. 트랜잭션 커밋 성공
 * 6. 커밋 이후에만 ReservationCompletedEvent 발행 ✅ (라디오가 요청한 핵심)
 * 7. 잔액 락 해제
 * 8. 좌석 락 해제
 */

import { Injectable } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ReserveAndPayCommand } from '../dtos/reserve-and-pay.command';
import { ReserveAndPayResult } from '../dtos/reserve-and-pay.result';
import { ReserveAndPayUseCase } from '../usecases/reserve-and-pay.usecase';
import { RankingService } from '../services/ranking.service';
import { DistributedLockManager } from '../../../shared/infrastructure/redis/distributed-lock.manager';
import { ReservationCompletedEvent } from '../events/reservation-completed.event';

@Injectable()
export class ReserveAndPayFacade {
  private readonly LOCK_TTL_MS = 10000; // 10초

  constructor(
    private dataSource: DataSource,
    private useCase: ReserveAndPayUseCase,
    private rankingService: RankingService,
    private lockManager: DistributedLockManager,
    private eventEmitter: EventEmitter2,
  ) {}

  async execute(command: ReserveAndPayCommand): Promise<ReserveAndPayResult> {
    // 락 키 생성
    const seatLockKey = `lock:seat:${command.concertId}:${command.seatId}`;
    const balanceLockKey = `lock:balance:${command.userId}`;

    // 1. 좌석 락 획득 (시간초과 없음, 즉시 성공 또는 실패)
    const seatLockToken = await this.lockManager.acquire(
      seatLockKey,
      this.LOCK_TTL_MS,
    );
    if (!seatLockToken) {
      throw new Error('Seat is being reserved by another user');
    }

    let balanceLockToken: string | null = null;
    try {
      // 2. 잔액 락 획득
      balanceLockToken = await this.lockManager.acquire(
        balanceLockKey,
        this.LOCK_TTL_MS,
      );
      if (!balanceLockToken) {
        throw new Error('User balance is being updated by another request');
      }

      try {
        // 3. 명시적 QueryRunner 기반 트랜잭션 제어
        // 핵심: commit 이후에만 eventEmitter.emit() 실행
        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction();

        let result: ReserveAndPayResult;
        let completedEvent: ReservationCompletedEvent | null = null;

        try {
          // 4. UseCase 호출 (QueryRunner로 트랜잭션 내에서 DB 작업만)
          result = await this.useCase.executeWithQueryRunner(
            command,
            queryRunner,
          );

          // 5. 트랜잭션 커밋
          await queryRunner.commitTransaction();

          // 6. 커밋 이후에만 이벤트 생성 및 발행 ✅
          // 롤백되었다면 이 코드는 실행되지 않음
          completedEvent = new ReservationCompletedEvent(
            result.reservationId,
            result.userId,
            result.concertId,
            result.seatId,
            result.paidPrice,
            new Date(),
          );

          console.log(
            `[ReserveAndPayFacade] Transaction committed. Emitting event ${completedEvent.eventId} for reservation ${result.reservationId}`,
          );

          // 이벤트 발행 (비동기 EventHandler가 처리)
          this.eventEmitter.emit('reservation.completed', completedEvent);
        } catch (error) {
          // 예외 발생 시 rollback
          await queryRunner.rollbackTransaction();
          console.error(
            `[ReserveAndPayFacade] Transaction rolled back for command:`,
            command,
            error,
          );
          throw error;
        } finally {
          // QueryRunner 정리
          await queryRunner.release();
        }

        // 7. 결제 성공 후 랭킹 시스템 업데이트
        try {
          const now = new Date();

          // 7-1. 판매 시작 시각 기록
          await this.rankingService.recordSalesStartIfAbsent(
            command.concertId,
            now,
          );

          // 7-2. 매진 여부 확인 (TODO: 실제 구현 필요)
          const isSoldOut = false;
          if (isSoldOut) {
            const salesStartAt = await this.rankingService.getSalesStartAt(
              command.concertId,
            );
            if (salesStartAt) {
              await this.rankingService.recordSoldOutIfAbsent(
                command.concertId,
                now,
                salesStartAt,
              );
            }
          }
        } catch (error) {
          // 랭킹 기록 실패는 무시
          console.warn(
            `Failed to record ranking for concert ${command.concertId}:`,
            error,
          );
        }

        return result;
      } finally {
        // 8. 잔액 락 해제
        if (balanceLockToken) {
          const released = await this.lockManager.release(
            balanceLockKey,
            balanceLockToken,
          );
          if (!released) {
            console.warn(`Failed to release balance lock for user ${command.userId}`);
          }
        }
      }
    } finally {
      // 9. 좌석 락 해제
      if (seatLockToken) {
        const released = await this.lockManager.release(
          seatLockKey,
          seatLockToken,
        );
        if (!released) {
          console.warn(
            `Failed to release seat lock for seat ${command.seatId}`,
          );
        }
      }
    }
  }
}
