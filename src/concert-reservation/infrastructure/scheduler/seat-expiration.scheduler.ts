/**
 * 좌석 만료 스케줄러
 * STEP5의 아쉬운 구현 (의도적)
 * 
 * 만료된 좌석을 AVAILABLE로 복원함.
 * 
 * 문제점:
 * 1. SOLD 상태인 좌석을 제외하는 조건이 없음
 *    → 만료된 SOLD 좌석까지 AVAILABLE로 복원할 수 있음
 *    → 예약이 완료된(결제된) 좌석까지 풀어버려서 데이터 정합성 깨짐
 * 2. 테스트가 부정확함 → 실수해도 걸러지지 않을 가능성
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SeatTypeOrmEntity } from '../persistence/typeorm/seat.typeorm-entity';
import { SeatStatus } from '../../domain/entities/seat.entity';

@Injectable()
export class SeatExpirationScheduler {
  constructor(
    @InjectRepository(SeatTypeOrmEntity)
    private seatRepository: Repository<SeatTypeOrmEntity>,
  ) {}

  /**
   * 만료된 예약 좌석을 AVAILABLE로 복원
   * 테스트 또는 배치에서 직접 호출
   * 
   * 조건 누락: WHERE status != 'SOLD' 제외 조건이 없음
   * 결과: SOLD 상태의 좌석도 만료되었으면 AVAILABLE로 복원 (데이터 정합성 문제)
   */
  async releaseExpiredSeats(now: Date = new Date()): Promise<number> {
    // 문제: SOLD 상태를 제외하는 조건이 없음
    // 만료된 예약(RESERVED) 좌석만 풀어야 하는데, SOLD 상태도 함께 풀어버릴 수 있음
    const result = await this.seatRepository
      .createQueryBuilder()
      .update(SeatTypeOrmEntity)
      .set({
        status: SeatStatus.AVAILABLE,
        reservedUntil: null,
        reservedByUserId: null,
        updatedAt: now,
      })
      .where('status = :status', { status: SeatStatus.RESERVED })
      .andWhere('reservedUntil < :now', { now })
      .execute();

    return result.affected || 0;
  }
}
