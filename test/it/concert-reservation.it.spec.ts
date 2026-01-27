/**
 * STEP4 Integration Test: Concert Reservation
 * 
 * 필수 테스트 케이스:
 * TC-INT-001: 토큰 발급 → 좌석 임시배정 → 결제 완료
 * TC-INT-002: 만료 후 좌석 재예약 가능
 * TC-INT-003: 동시 좌석 요청 시 정확히 1명만 성공
 */

import { DataSource, Repository } from 'typeorm';
import { getDatasource } from './util';
import { SeatTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity';
import { SeatRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.repository.adapter';
import { FakeNowProvider } from './fakes/fake-now.provider';

describe('Concert Reservation Integration Tests', () => {
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let seatAdapter: SeatRepositoryAdapter;
  let fakeNowProvider: FakeNowProvider;

  beforeAll(async () => {
    datasource = await getDatasource();
  });

  beforeEach(async () => {
    seatRepository = datasource.getRepository(SeatTypeOrmEntity);
    seatAdapter = new SeatRepositoryAdapter(seatRepository);
    fakeNowProvider = new FakeNowProvider();

    // 테스트 데이터 초기화
    await cleanupSeats();
    await setupTestSeats();
  });

  afterEach(async () => {
    await cleanupSeats();
  });

  // ==================== Helper Methods ====================

  const setupTestSeats = async (): Promise<void> => {
    const seats = [
      { id: 1, concertId: 1, seatNumber: 'A1', price: 50000, status: 'AVAILABLE', reservedUntil: null, reservedByUserId: null },
      { id: 2, concertId: 1, seatNumber: 'A2', price: 50000, status: 'AVAILABLE', reservedUntil: null, reservedByUserId: null },
      { id: 3, concertId: 1, seatNumber: 'A3', price: 50000, status: 'AVAILABLE', reservedUntil: null, reservedByUserId: null },
      { id: 4, concertId: 1, seatNumber: 'A4', price: 50000, status: 'AVAILABLE', reservedUntil: null, reservedByUserId: null },
      { id: 5, concertId: 1, seatNumber: 'A5', price: 50000, status: 'AVAILABLE', reservedUntil: null, reservedByUserId: null },
    ];

    for (const seat of seats) {
      await seatRepository.insert(seat);
    }
  };

  const cleanupSeats = async (): Promise<void> => {
    await seatRepository.delete({ concertId: 1 });
  };

  /**
   * TC-INT-001: 조건부 UPDATE로 좌석 예약 성공
   */
  describe('TC-INT-001: 좌석 조건부 UPDATE (단일 유저)', () => {
    it('AVAILABLE 상태의 좌석을 RESERVED로 변경해야 함', async () => {
      const seatId = 1;
      const concertId = 1;
      const userId = 100;
      const now = fakeNowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000); // 10분 후

      // Act: 좌석 예약
      const reserved = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId,
        reservedUntil,
        now,
      );

      // Assert
      expect(reserved).toBe(true);

      // DB 검증
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe('RESERVED');
      expect(seat.reservedByUserId).toBe(userId);
      // MySQL DATETIME은 밀리초를 저장하지 않으므로 초 단위로 비교
      expect(Math.abs(seat.reservedUntil.getTime() - reservedUntil.getTime())).toBeLessThan(1000);
    });
  });

  /**
   * TC-INT-002: 만료 후 좌석 재예약 가능
   */
  describe('TC-INT-002: 예약 만료 후 좌석 재예약', () => {
    it('만료된 RESERVED 좌석을 다른 유저가 예약 가능해야 함', async () => {
      const seatId = 2;
      const concertId = 1;
      const userId1 = 200;
      const userId2 = 201;

      let now = fakeNowProvider.now();

      // 1단계: 첫 번째 유저가 좌석 예약 (10분 유효)
      const reservedUntil1 = new Date(now.getTime() + 10 * 60 * 1000);
      const reserved1 = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId1,
        reservedUntil1,
        now,
      );
      expect(reserved1).toBe(true);

      // DB 검증: 첫 번째 유저가 예약함
      let seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.reservedByUserId).toBe(userId1);

      // 2단계: 시간 경과 (11분) - 예약 만료
      fakeNowProvider.advance(11 * 60 * 1000);
      now = fakeNowProvider.now();

      // 3단계: 두 번째 유저가 같은 좌석 예약 (5분 유효)
      const reservedUntil2 = new Date(now.getTime() + 5 * 60 * 1000);
      const reserved2 = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId2,
        reservedUntil2,
        now,
      );

      // Assert: 두 번째 유저 예약 성공
      expect(reserved2).toBe(true);

      // DB 검증: 두 번째 유저로 변경됨
      seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.reservedByUserId).toBe(userId2);
      // MySQL DATETIME은 밀리초를 저장하지 않으므로 초 단위로 비교
      expect(Math.abs(seat.reservedUntil.getTime() - reservedUntil2.getTime())).toBeLessThan(1000);
    });
  });

  /**
   * TC-INT-003: 동시 좌석 요청 시 한 명만 성공
   */
  describe('TC-INT-003: 동시 좌석 요청 (한 명만 성공)', () => {
    it('2명이 동시에 같은 좌석을 예약하면 1명만 성공해야 함', async () => {
      const seatId = 3;
      const concertId = 1;
      const userId1 = 300;
      const userId2 = 301;

      const now = fakeNowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 동시 요청 시뮬레이션: Promise.all로 병렬 실행
      const results = await Promise.all([
        seatAdapter.reserveConditionally(seatId, concertId, userId1, reservedUntil, now),
        seatAdapter.reserveConditionally(seatId, concertId, userId2, reservedUntil, now),
      ]);

      // 하나는 true, 하나는 false
      const successCount = results.filter((r) => r === true).length;
      const failCount = results.filter((r) => r === false).length;

      expect(successCount).toBe(1);
      expect(failCount).toBe(1);

      // DB 검증: 정확히 1명만 예약됨
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe('RESERVED');
      expect(seat.reservedByUserId).toBeDefined();
      expect([userId1, userId2]).toContain(seat.reservedByUserId);
    });

    it('3명이 동시에 같은 좌석을 예약하면 1명만 성공해야 함', async () => {
      const seatId = 4;
      const concertId = 1;
      const userIds = [400, 401, 402];

      const now = fakeNowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 3명 동시 요청
      const results = await Promise.all(
        userIds.map((userId) =>
          seatAdapter.reserveConditionally(seatId, concertId, userId, reservedUntil, now),
        ),
      );

      // 정확히 1명만 성공
      const successCount = results.filter((r) => r === true).length;
      expect(successCount).toBe(1);

      // DB 검증
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe('RESERVED');
      expect(userIds).toContain(seat.reservedByUserId);
    });
  });

  /**
   * TC-INT-004: 동시 유저 중 일부는 만료 후 재예약 가능 (심화)
   */
  describe('TC-INT-004: 동시 요청 후 만료 시나리오', () => {
    it('첫 번째 그룹 중 1명만 성공, 만료 후 두 번째 그룹에서 1명 재성공', async () => {
      const seatId = 5;
      const concertId = 1;
      const group1Users = [500, 501];
      const group2Users = [502, 503];

      let now = fakeNowProvider.now();
      const reservedUntil1 = new Date(now.getTime() + 5 * 60 * 1000); // 5분 유효

      // 1단계: 첫 번째 그룹 동시 요청
      const group1Results = await Promise.all(
        group1Users.map((userId) =>
          seatAdapter.reserveConditionally(seatId, concertId, userId, reservedUntil1, now),
        ),
      );

      // 1명만 성공
      expect(group1Results.filter((r) => r === true).length).toBe(1);

      // 2단계: 시간 경과 (6분) - 예약 만료
      fakeNowProvider.advance(6 * 60 * 1000);
      now = fakeNowProvider.now();

      const reservedUntil2 = new Date(now.getTime() + 5 * 60 * 1000);

      // 3단계: 두 번째 그룹 동시 요청
      const group2Results = await Promise.all(
        group2Users.map((userId) =>
          seatAdapter.reserveConditionally(seatId, concertId, userId, reservedUntil2, now),
        ),
      );

      // 역시 1명만 성공
      expect(group2Results.filter((r) => r === true).length).toBe(1);

      // DB 검증: 두 번째 그룹 중 1명이 소유
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe('RESERVED');
      expect(group2Users).toContain(seat.reservedByUserId);
    });
  });
});
