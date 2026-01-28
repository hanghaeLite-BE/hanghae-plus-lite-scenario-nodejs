/**
 * STEP6: Distributed Lock Integration Tests
 * 
 * TC-DLOCK-001: 같은 좌석에 대해 동시 예약 시도 -> 정확히 1명만 성공
 * TC-DLOCK-002: 같은 사용자로 동시 결제 시도 -> 잔액 일관성 유지 (음수/이중 차감 방지)
 */

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../../src/app.module';
import { RedisProvider } from '../../src/shared/infrastructure/redis/redis.config';
import { DistributedLockManager } from '../../src/shared/infrastructure/redis/distributed-lock.manager';
import { getDatasource } from './util';

describe('Step6: Distributed Lock (e2e)', () => {
  let app: INestApplication;
  let redisProvider: RedisProvider;
  let lockManager: DistributedLockManager;
  let datasource = null;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    redisProvider = moduleFixture.get<RedisProvider>(RedisProvider);
    lockManager = moduleFixture.get<DistributedLockManager>(DistributedLockManager);
    datasource = await getDatasource();

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    // 각 테스트 후 Redis 락 정리
    await lockManager.deleteByPattern('lock:*');
  });

  describe('TC-DLOCK-001: 같은 좌석에 대해 동시 예약 시도', () => {
    it('정확히 1명만 성공해야 하고, 나머지는 409 Conflict를 받아야 함', async () => {
      const concertId = 1;
      const seatId = 1;
      const userId1 = 1;
      const userId2 = 2;
      const userId3 = 3;
      const userId4 = 4;
      const userId5 = 5;

      // 충분한 잔액 설정 (테스트 데이터가 이미 있다고 가정)
      const userIds = [userId1, userId2, userId3, userId4, userId5];

      // 동시 요청을 위한 Promise 배열
      const concurrentRequests = userIds.map((userId) =>
        request(app.getHttpServer())
          .post(`/concerts/${concertId}/seats/${seatId}/reserve-pay`)
          .send({ userId })
          .then((res) => ({
            status: res.status,
            success: res.body.success,
            userId,
          }))
          .catch((error) => ({
            status: error.status,
            success: false,
            userId,
            error: error.message,
          })),
      );

      // 모든 요청을 동시에 실행
      const results = await Promise.all(concurrentRequests);

      // 성공한 요청 개수 확인
      const successfulRequests = results.filter((r) => r.status === 200 && r.success);
      expect(successfulRequests.length).toBe(1);

      // 실패한 요청은 409 Conflict여야 함
      const failedRequests = results.filter((r) => r.status !== 200);
      expect(failedRequests.length).toBe(4);
      failedRequests.forEach((r) => {
        expect(r.status).toBe(409);
      });

      // DB에서 좌석 상태 확인: SOLD 상태이어야 함
      const seatResult = await datasource.query(
        `SELECT status FROM seats WHERE id = ? AND concert_id = ?`,
        [seatId, concertId],
      );
      expect(seatResult[0].status).toBe('SOLD');

      // DB에서 예약 개수 확인: 정확히 1개만 있어야 함
      const reservationResult = await datasource.query(
        `SELECT COUNT(*) as count FROM reservations WHERE seat_id = ? AND concert_id = ?`,
        [seatId, concertId],
      );
      expect(reservationResult[0].count).toBe(1);
    });
  });

  describe('TC-DLOCK-002: 같은 사용자로 동시 결제 시도', () => {
    it('잔액 일관성을 유지해야 함 (음수 방지 또는 정확한 차감)', async () => {
      const concertId = 1;
      const seatId1 = 2;
      const seatId2 = 3;
      const userId = 1; // 같은 사용자

      // 사용자 초기 잔액 조회
      const initialBalance = await datasource.query(
        `SELECT amount FROM balances WHERE user_id = ?`,
        [userId],
      );
      const startingAmount = initialBalance[0].amount;

      // 두 개의 다른 좌석을 동시에 예약하려고 시도 (같은 사용자)
      const concurrentRequests = [
        request(app.getHttpServer())
          .post(`/concerts/${concertId}/seats/${seatId1}/reserve-pay`)
          .send({ userId }),
        request(app.getHttpServer())
          .post(`/concerts/${concertId}/seats/${seatId2}/reserve-pay`)
          .send({ userId }),
      ];

      const results = await Promise.allSettled(concurrentRequests);

      // 결과 분석
      const responses = results.map((result) => {
        if (result.status === 'fulfilled') {
          return {
            status: result.value.status,
            success: result.value.body.success,
          };
        } else {
          return {
            status: result.reason.status,
            success: false,
          };
        }
      });

      // 최소 1개는 성공하고 최대 2개가 성공할 수 있음
      const successCount = responses.filter((r) => r.status === 200).length;
      expect(successCount).toBeGreaterThanOrEqual(1);
      expect(successCount).toBeLessThanOrEqual(2);

      // 최종 잔액 확인
      const finalBalance = await datasource.query(
        `SELECT amount FROM balances WHERE user_id = ?`,
        [userId],
      );
      const finalAmount = finalBalance[0].amount;

      // 잔액이 음수가 아니어야 함
      expect(finalAmount).toBeGreaterThanOrEqual(0);

      // 잔액 감소량이 예상 범위 내여야 함
      const deducted = startingAmount - finalAmount;
      const expectedSeatPrice = 100; // 예상 좌석 가격 (테스트 데이터 기준)
      expect(deducted).toBeGreaterThanOrEqual(expectedSeatPrice * successCount - 50); // 약간의 오차 허용
      expect(deducted).toBeLessThanOrEqual(expectedSeatPrice * successCount + 50);

      console.log(`
        TC-DLOCK-002 결과:
        - 초기 잔액: ${startingAmount}
        - 최종 잔액: ${finalAmount}
        - 차감액: ${deducted}
        - 성공 예약 수: ${successCount}
      `);
    });
  });

  describe('DistributedLockManager 기본 동작 테스트', () => {
    it('락을 획득하고 해제할 수 있어야 함', async () => {
      const key = 'test:lock:basic';
      const ttl = 5000;

      // 1. 락 획득
      const token = await lockManager.acquire(key, ttl);
      expect(token).toBeDefined();
      expect(typeof token).toBe('string');

      // 2. 락이 존재하는지 확인
      const exists = await lockManager.exists(key);
      expect(exists).toBe(true);

      // 3. 락 해제
      const released = await lockManager.release(key, token);
      expect(released).toBe(true);

      // 4. 락이 삭제됐는지 확인
      const existsAfter = await lockManager.exists(key);
      expect(existsAfter).toBe(false);
    });

    it('같은 키에 대해 이미 획득된 락은 실패해야 함', async () => {
      const key = 'test:lock:conflict';
      const ttl = 5000;

      // 1. 첫 번째 락 획득
      const token1 = await lockManager.acquire(key, ttl);
      expect(token1).toBeDefined();

      // 2. 두 번째 락 획득 시도 (실패해야 함)
      const token2 = await lockManager.acquire(key, ttl);
      expect(token2).toBeNull();

      // 3. 첫 번째 토큰으로 해제
      const released = await lockManager.release(key, token1);
      expect(released).toBe(true);

      // 4. 이제 새로운 락 획득 가능
      const token3 = await lockManager.acquire(key, ttl);
      expect(token3).toBeDefined();

      await lockManager.release(key, token3);
    });

    it('잘못된 토큰으로 락 해제 시도 시 실패해야 함', async () => {
      const key = 'test:lock:wrong-token';
      const ttl = 5000;

      // 1. 락 획득
      const token = await lockManager.acquire(key, ttl);
      expect(token).toBeDefined();

      // 2. 잘못된 토큰으로 해제 시도
      const wrongToken = 'wrong-token-value';
      const released = await lockManager.release(key, wrongToken);
      expect(released).toBe(false);

      // 3. 올바른 토큰으로는 해제 가능
      const releasedCorrect = await lockManager.release(key, token);
      expect(releasedCorrect).toBe(true);
    });
  });
});
