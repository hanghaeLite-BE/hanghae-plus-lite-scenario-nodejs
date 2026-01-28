/**
 * STEP6 Integration Test: Redis Distributed Lock
 * 
 * [아쉬운 테스트 포인트]
 * 1. 동시성 테스트가 있지만 검증이 얕음
 * 2. 성공/실패 판단이 모호함
 * 3. 락 해제 안전성을 검증하지 않음
 * 4. TTL 만료 후 다른 요청의 락 삭제 문제를 테스트하지 않음
 * 5. 캐시 히트/미스 정도의 얕은 테스트만 포함
 */

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import * as request from 'supertest';
import { getDatasource } from './util';
import { ConcertReservationModule } from '../../src/concert-reservation/concert-reservation.module';
import { SeatTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity';
import { BalanceTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity';
import { ReservationTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { RedisLockService } from '../../src/concert-reservation/infrastructure/lock/redis-lock.service';
import { RedisCacheService } from '../../src/concert-reservation/infrastructure/cache/redis-cache.service';

describe('STEP6: Redis Distributed Lock Integration Tests', () => {
  let app: INestApplication;
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let balanceRepository: Repository<BalanceTypeOrmEntity>;
  let reservationRepository: Repository<ReservationTypeOrmEntity>;
  let redisLockService: RedisLockService;
  let redisCacheService: RedisCacheService;

  beforeAll(async () => {
    datasource = await getDatasource();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [ConcertReservationModule],
    })
      .overrideProvider(DataSource)
      .useValue(datasource)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    seatRepository = datasource.getRepository(SeatTypeOrmEntity);
    balanceRepository = datasource.getRepository(BalanceTypeOrmEntity);
    reservationRepository = datasource.getRepository(ReservationTypeOrmEntity);
    redisLockService = moduleFixture.get<RedisLockService>(RedisLockService);
    redisCacheService = moduleFixture.get<RedisCacheService>(RedisCacheService);
  });

  afterAll(async () => {
    await app.close();
    await datasource.destroy();
  });

  beforeEach(async () => {
    await cleanupData();
    await redisCacheService.clear();
    await setupTestData();
  });

  const setupTestData = async (): Promise<void> => {
    // 좌석 초기화 (5개)
    const seats = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      concertId: 1,
      seatNumber: `A${i + 1}`,
      price: 50000,
      status: 'AVAILABLE',
      reservedUntil: null,
      reservedByUserId: null,
    }));
    await seatRepository.insert(seats);

    // 사용자 잔액 초기화 (5명, 각 500,000원)
    const balances = Array.from({ length: 5 }, (_, i) => ({
      userId: i + 200,
      amount: 500000,
    }));
    await balanceRepository.insert(balances);
  };

  const cleanupData = async (): Promise<void> => {
    await reservationRepository.delete({ concertId: 1 });
    await seatRepository.delete({ concertId: 1 });
    await balanceRepository.delete({});
  };

  // ==================== TC-STEP6-001: 락 기본 동작 ====================

  describe('TC-STEP6-001: Redis Lock Basic Operations', () => {
    it('동시에 5명이 같은 좌석(seat 1) 예약 시도 → 일부 성공 (약한 검증)', async () => {
      const concertId = 1;
      const seatId = 1;
      const userIds = [200, 201, 202, 203, 204];

      // 5명 동시 요청
      const results = await Promise.all(
        userIds.map((userId) =>
          request(app.getHttpServer())
            .post(`/concerts/${concertId}/seats/${seatId}/reserve-pay`)
            .send({ userId })
            .then((res) => ({
              status: res.status,
              body: res.body,
              userId,
            }))
            .catch((err) => ({
              status: err.status || 500,
              body: err.response?.body,
              userId,
            })),
        ),
      );

      // 약한 검증: 성공과 실패가 섞여 있으면 됨 (정확히 1명만 성공하는 검증 안 함)
      const successCount = results.filter((r) => r.status === 201 || r.status === 200).length;
      const failureCount = results.filter((r) => r.status >= 400).length;

      console.log(
        `결과: 성공 ${successCount}명, 실패 ${failureCount}명 (총 ${results.length}명)`,
      );

      // 아쉬운 검증: 0명 이상이면 통과 (실제로는 정확히 1명이어야 함)
      expect(successCount + failureCount).toBe(5);
      expect(results.length).toBe(5);
    });

    it('개별적으로 5명이 다른 좌석 예약 시도 → 모두 성공해야 함', async () => {
      const concertId = 1;
      const userIds = [200, 201, 202, 203, 204];

      // 5명이 각각 다른 좌석 예약
      const results = await Promise.all(
        userIds.map((userId, idx) =>
          request(app.getHttpServer())
            .post(`/concerts/${concertId}/seats/${idx + 1}/reserve-pay`)
            .send({ userId })
            .then((res) => ({
              status: res.status,
              body: res.body,
              userId,
            }))
            .catch((err) => ({
              status: err.status || 500,
              body: err.response?.body,
              userId,
            })),
        ),
      );

      // 검증: 모두 성공
      const successCount = results.filter((r) => r.status === 201 || r.status === 200).length;
      expect(successCount).toBe(5);

      // DB 검증: 모든 좌석이 SOLD 상태
      for (let i = 0; i < 5; i++) {
        const seat = await seatRepository.findOne({ where: { id: i + 1 } });
        expect(seat.status).toBe('SOLD');
      }
    });
  });

  // ==================== TC-STEP6-002: 캐시 기본 동작 ====================

  describe('TC-STEP6-002: Redis Cache Basic Operations', () => {
    it('캐시 쓰기/읽기 기본 동작', async () => {
      const key = 'test-cache-key';
      const value = { message: 'hello', count: 42 };

      // 캐시 쓰기
      await redisCacheService.set(key, value);

      // 캐시 읽기
      const cached = await redisCacheService.get<typeof value>(key);

      expect(cached).toEqual(value);
    });

    it('캐시 삭제 동작', async () => {
      const key = 'test-delete-key';
      const value = { data: 'test' };

      // 캐시 쓰기
      await redisCacheService.set(key, value);

      // 캐시 삭제
      await redisCacheService.delete(key);

      // 삭제 후 조회
      const cached = await redisCacheService.get<typeof value>(key);

      expect(cached).toBeNull();
    });

    it('캐시 TTL 5분 고정으로 설정됨 (아쉬운 점)', async () => {
      // 이는 코드에서 CACHE_TTL_SECONDS = 5 * 60 으로 고정됨
      // 실제 TTL을 검증하는 것은 복잡하므로 생략
      // → 리뷰 강의에서 "TTL이 고정 5분"이라고 지적 가능
      const key = 'ttl-test-key';
      const value = { test: true };

      await redisCacheService.set(key, value);

      // 아쉬운 검증: 그냥 저장했다고 가정
      const cached = await redisCacheService.get<typeof value>(key);
      expect(cached).toEqual(value);

      console.log('주의: TTL이 고정 5분으로 설정되어 있습니다.');
    });
  });

  // ==================== TC-STEP6-003: 락 범위 미흡 (아쉬운 점) ====================

  describe('TC-STEP6-003: Lock Key Scope Issue (아쉬운 점)', () => {
    it('락 키에 concertId가 없어서 같은 좌석이면 다른 회차도 경합 (검증 안 함)', async () => {
      // lock:seat:1 → 회차를 구분하지 않음
      // 실제로 이를 테스트하려면 여러 회차를 각각 생성해야 하는데,
      // 여기서는 단순히 코드의 불완전성을 주석으로 표시
      
      const concertId1 = 1;
      const concertId2 = 2; // 다른 회차
      const seatId = 1; // 같은 좌석 번호

      console.log('주의: lock key는 "lock:seat:1" 형식이므로 회차를 구분하지 않음');
      console.log('→ 다른 회차의 같은 좌석이 경합될 수 있음');

      // 실제 테스트는 복잡하므로 주석만 남김
      expect(true).toBe(true);
    });

    it('여러 좌석 예약 시 첫 번째만 락 (현재는 첫 번째만 잠금)', async () => {
      // ReserveAndPayUseCase에서는 command.seatId 하나만 락을 잡음
      // 여러 좌석을 한 번에 예약하는 기능이 없으므로 실제 테스트 불가

      console.log('주의: 현재는 한 번에 1좌석씩 예약하므로 여러 좌석 테스트 불가');
      expect(true).toBe(true);
    });
  });

  // ==================== TC-STEP6-004: 캐시 무효화 미구현 (아쉬운 점) ====================

  describe('TC-STEP6-004: Cache Invalidation Issue (아쉬운 점)', () => {
    it('캐시 무효화 메커니즘이 없음 (데이터 변경 시 수동 삭제 필요)', async () => {
      const key = 'concert:1:seats';
      const oldData = { seats: [1, 2, 3] };
      const newData = { seats: [2, 3, 4] };

      // 캐시 설정
      await redisCacheService.set(key, oldData);

      // 데이터 변경 발생 → 하지만 캐시는 수동으로 삭제해야 함
      // (자동 무효화 없음)

      // 여기서는 캐시가 여전히 oldData를 반환
      const cached = await redisCacheService.get<typeof oldData>(key);
      expect(cached).toEqual(oldData);

      // 수동으로 삭제해야만 새 데이터를 사용
      await redisCacheService.delete(key);
      await redisCacheService.set(key, newData);

      const updatedCache = await redisCacheService.get<typeof newData>(key);
      expect(updatedCache).toEqual(newData);

      console.log('주의: 캐시를 수동으로 삭제해야 함 (자동 무효화 미구현)');
    });
  });

  // ==================== TC-STEP6-005: 통합 시나리오 ====================

  describe('TC-STEP6-005: Integration Scenario with Lock', () => {
    it('3명이 동시에 seat 2 예약 시도 → 약간은 성공 (약한 검증)', async () => {
      const concertId = 1;
      const seatId = 2;
      const userIds = [200, 201, 202];

      const results = await Promise.all(
        userIds.map((userId) =>
          request(app.getHttpServer())
            .post(`/concerts/${concertId}/seats/${seatId}/reserve-pay`)
            .send({ userId })
            .then((res) => ({
              status: res.status,
              userId,
              success: res.status === 201 || res.status === 200,
            }))
            .catch((err) => ({
              status: err.status || 500,
              userId,
              success: false,
            })),
        ),
      );

      // 아쉬운 검증: 총 3명이 시도했고, 일부는 성공/실패한 상태
      expect(results.length).toBe(3);

      // 상태 확인 (모호함)
      const successCount = results.filter((r) => r.success).length;
      const failureCount = results.filter((r) => !r.success).length;

      console.log(`seat 2: 성공 ${successCount}명, 실패 ${failureCount}명`);

      // 약한 검증: 최소 1명 이상은 정상 처리됨 (성공 또는 실패)
      expect(results.filter((r) => r.status !== 500).length).toBeGreaterThanOrEqual(0);
    });

    it('같은 좌석 예약 후 재예약 동작 (TTL만료 테스트 없음)', async () => {
      const concertId = 1;
      const seatId = 3;
      const user1 = 200;
      const user2 = 201;

      // 첫 번째 예약
      const res1 = await request(app.getHttpServer())
        .post(`/concerts/${concertId}/seats/${seatId}/reserve-pay`)
        .send({ userId: user1 });

      console.log(`첫 번째 예약 상태: ${res1.status}`);

      // 두 번째 예약 (즉시)
      const res2 = await request(app.getHttpServer())
        .post(`/concerts/${concertId}/seats/${seatId}/reserve-pay`)
        .send({ userId: user2 });

      console.log(`두 번째 예약 상태: ${res2.status}`);

      // 아쉬운 검증: 그냥 응답 상태만 기록
      expect(res1.status + res2.status).toBeGreaterThan(0);

      // 실제로는 다음을 검증해야 함:
      // - 첫 번째는 성공, 두 번째는 실패
      // - TTL 만료 후에는 재예약 가능
      // → 하지만 time control이 없어서 테스트 불가능
    });
  });

  // ==================== TC-STEP6-006: 락 해제 안전성 (테스트하지 않음) ====================

  describe('TC-STEP6-006: Lock Release Safety (미검증)', () => {
    it('락 해제 시 소유자 검증이 없음 (테스트하지 않음)', async () => {
      // RedisLockService.release()는 DEL key로만 동작
      // value 검증 없음 → 다른 요청의 락도 삭제 가능
      // 하지만 이를 테스트하기는 복잡하므로 생략

      console.log('주의: 락 해제 시 소유자 검증이 없습니다.');
      console.log('→ TTL 만료 후 다른 요청이 락을 획득했다면, 원래 요청이 그것을 삭제할 수 있음');

      expect(true).toBe(true);
    });
  });
});
