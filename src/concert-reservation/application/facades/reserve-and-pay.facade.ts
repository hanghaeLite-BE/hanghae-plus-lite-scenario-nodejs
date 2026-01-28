/**
 * Reserve-and-Pay Facade
 * 
 * 분산락을 적용한 예약/결제 파사드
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
 * 흐름:
 * 1. 좌석 락 획득
 * 2. 잔액 락 획득
 * 3. UseCase 호출 (DB 비즈니스 로직)
 * 4. 잔액 락 해제
 * 5. 좌석 락 해제
 */

import { Injectable } from '@nestjs/common';
import { ReserveAndPayCommand } from '../dtos/reserve-and-pay.command';
import { ReserveAndPayResult } from '../dtos/reserve-and-pay.result';
import { ReserveAndPayUseCase } from '../usecases/reserve-and-pay.usecase';
import { RankingService } from '../services/ranking.service';
import { DistributedLockManager } from '../../../shared/infrastructure/redis/distributed-lock.manager';

@Injectable()
export class ReserveAndPayFacade {
  private readonly LOCK_TTL_MS = 10000; // 10초

  constructor(
    private useCase: ReserveAndPayUseCase,
    private rankingService: RankingService,
    private lockManager: DistributedLockManager,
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
      // 락 획득 실패 -> 409 Conflict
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
        // 락 획득 실패 -> 409 Conflict
        throw new Error('User balance is being updated by another request');
      }

      try {
        // 3. UseCase 호출 (DB 트랜잭션 내 비즈니스 로직)
        const result = await this.useCase.execute(command);

        // 4. 예약 성공 후 랭킹 점수 증가
        // (의도적으로 간단하게 구현 - 에러 발생해도 무시)
        try {
          await this.rankingService.recordReservationSuccess(command.concertId);
        } catch (error) {
          // 랭킹 집계 실패는 무시 (일반적인 사례의 약점)
          console.warn(`Failed to record ranking for concert ${command.concertId}:`, error);
        }

        return result;
      } finally {
        // 4. 잔액 락 해제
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
      // 5. 좌석 락 해제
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
