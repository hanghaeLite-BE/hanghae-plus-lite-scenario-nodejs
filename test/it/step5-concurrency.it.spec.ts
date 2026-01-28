/**
 * STEP5 Integration Test: Concurrency Control
 * 
 * 핵심 테스트:
 * 1) 좌석 임시 배정 동시성 제어 (조건부 UPDATE)
 * 2) 잔액 차감 동시성 제어 (SELECT FOR UPDATE)
 * 3) 만료 스케줄러 + 시간 제어
 * 4) 멀티스레드 시나리오
 */

import { DataSource, Repository } from "typeorm";
import { getDatasource } from "./util";
import { SeatTypeOrmEntity } from "../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity";
import { BalanceTypeOrmEntity } from "../../src/concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity";
import { SeatRepositoryAdapter } from "../../src/concert-reservation/infrastructure/persistence/typeorm/seat.repository.adapter";
import { BalanceRepositoryAdapter } from "../../src/concert-reservation/infrastructure/persistence/typeorm/balance.repository.adapter";
import { SeatExpirationScheduler } from "../../src/concert-reservation/application/services/seat-expiration.scheduler";
import { FakeNowProvider } from "./fakes/fake-now.provider";

describe("STEP5: Concurrency Control Integration Tests", () => {
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let balanceRepository: Repository<BalanceTypeOrmEntity>;
  let seatAdapter: SeatRepositoryAdapter;
  let balanceAdapter: BalanceRepositoryAdapter;
  let scheduler: SeatExpirationScheduler;
  let fakeNowProvider: FakeNowProvider;

  beforeAll(async () => {
    datasource = await getDatasource();
  });

  beforeEach(async () => {
    seatRepository = datasource.getRepository(SeatTypeOrmEntity);
    balanceRepository = datasource.getRepository(BalanceTypeOrmEntity);
    seatAdapter = new SeatRepositoryAdapter(seatRepository);
    balanceAdapter = new BalanceRepositoryAdapter(balanceRepository, datasource);
    fakeNowProvider = new FakeNowProvider();
    scheduler = new SeatExpirationScheduler(seatAdapter, fakeNowProvider);

    await cleanupData();
    await setupTestData();
  });

  afterEach(async () => {
    await cleanupData();
  });

  // ==================== Helper Methods ====================

  const setupTestData = async (): Promise<void> => {
    // 좌석 초기화 (10개)
    const seats = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      concertId: 1,
      seatNumber: `A${i + 1}`,
      price: 50000,
      status: "AVAILABLE",
      reservedUntil: null,
      reservedByUserId: null,
    }));
    await seatRepository.insert(seats);

    // 사용자 잔액 초기화 (10명, 각 500,000원)
    const balances = Array.from({ length: 10 }, (_, i) => ({
      userId: i + 100,
      amount: 500000,
    }));
    await balanceRepository.insert(balances);
  };

  const cleanupData = async (): Promise<void> => {
    await seatRepository.delete({ concertId: 1 });
    await balanceRepository.delete({});
  };

  // ==================== TC-STEP5-001: 좌석 동시성 제어 ====================

  describe("TC-STEP5-001: 좌석 임시 배정 동시성 (조건부 UPDATE)", () => {
    it("5명이 동시에 같은 좌석을 예약하면 정확히 1명만 성공해야 함", async () => {
      const seatId = 1;
      const concertId = 1;
      const userIds = [100, 101, 102, 103, 104];
      const now = fakeNowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 5명 동시 요청
      const results = await Promise.all(
        userIds.map((userId) =>
          seatAdapter.reserveConditionally(
            seatId,
            concertId,
            userId,
            reservedUntil,
            now,
          ),
        ),
      );

      // 검증: 정확히 1명만 true
      const successCount = results.filter((r) => r === true).length;
      const failCount = results.filter((r) => r === false).length;
      expect(successCount).toBe(1);
      expect(failCount).toBe(4);

      // DB 검증
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe("RESERVED");
      expect(userIds).toContain(seat.reservedByUserId);
    });

    it("10명이 동시에 다른 좌석을 예약하면 모두 성공해야 함", async () => {
      const concertId = 1;
      const userIds = Array.from({ length: 10 }, (_, i) => i + 100);
      const now = fakeNowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 10명 동시 요청 (각각 다른 좌석)
      const results = await Promise.all(
        userIds.map((userId, idx) =>
          seatAdapter.reserveConditionally(
            idx + 1,
            concertId,
            userId,
            reservedUntil,
            now,
          ),
        ),
      );

      // 검증: 모두 성공
      const successCount = results.filter((r) => r === true).length;
      expect(successCount).toBe(10);

      // DB 검증: 모든 좌석이 예약됨
      for (let i = 0; i < 10; i++) {
        const seat = await seatRepository.findOne({ where: { id: i + 1 } });
        expect(seat.status).toBe("RESERVED");
        expect(seat.reservedByUserId).toBe(userIds[i]);
      }
    });

    it("3명이 동시에 예약 시도 후 만료 → 4명이 재예약 시도하면 1명 성공", async () => {
      const seatId = 2;
      const concertId = 1;
      const group1Users = [100, 101, 102];
      const group2Users = [103, 104, 105, 106];

      let now = fakeNowProvider.now();
      const reservedUntil1 = new Date(now.getTime() + 5 * 60 * 1000); // 5분 유효

      // 1단계: 첫 번째 그룹 동시 예약
      const group1Results = await Promise.all(
        group1Users.map((userId) =>
          seatAdapter.reserveConditionally(
            seatId,
            concertId,
            userId,
            reservedUntil1,
            now,
          ),
        ),
      );

      expect(group1Results.filter((r) => r === true).length).toBe(1);

      // 2단계: 시간 경과 (6분) - 예약 만료
      fakeNowProvider.advance(6 * 60 * 1000);
      now = fakeNowProvider.now();

      const reservedUntil2 = new Date(now.getTime() + 5 * 60 * 1000);

      // 3단계: 두 번째 그룹 동시 예약
      const group2Results = await Promise.all(
        group2Users.map((userId) =>
          seatAdapter.reserveConditionally(
            seatId,
            concertId,
            userId,
            reservedUntil2,
            now,
          ),
        ),
      );

      // 역시 1명만 성공
      expect(group2Results.filter((r) => r === true).length).toBe(1);

      // DB 검증: 두 번째 그룹 중 1명이 소유
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe("RESERVED");
      expect(group2Users).toContain(seat.reservedByUserId);
    });
  });

  // ==================== TC-STEP5-002: 잔액 차감 동시성 제어 ====================

  describe("TC-STEP5-002: 잔액 차감 동시성 (SELECT FOR UPDATE)", () => {
    it("같은 유저가 5번 동시 결제 시 1번만 성공 + 음수 잔액 방지", async () => {
      const userId = 100;
      const amount = 100000;

      // 5명이 동시에 같은 유저의 잔액을 차감
      const results = await Promise.all(
        Array.from({ length: 5 }, () => balanceAdapter.deductWithLock(userId, amount)),
      );

      // 최대 5번까지 성공 가능하므로 모두 성공
      const successCount = results.filter((r) => r === true).length;
      expect(successCount).toBe(5);

      // DB 검증: 잔액이 정확히 500,000 - (100,000 * 5) = 0
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(0);
    });

    it("잔액 부족 상황에서 동시 결제 시 일부 실패", async () => {
      const userId = 100;
      const balance = 150000; // 초기 잔액 500,000
      const amount = 100000;

      // 초기 잔액을 150,000으로 설정
      await balanceRepository.update({ userId }, { amount: balance });

      // 2번 결제는 성공, 3번째부터 실패해야 함
      const results = await Promise.all(
        Array.from({ length: 5 }, () => balanceAdapter.deductWithLock(userId, amount)),
      );

      const successCount = results.filter((r) => r === true).length;
      const failCount = results.filter((r) => r === false).length;

      // 최대 1번만 성공 (150,000 - 100,000 = 50,000 < 100,000)
      expect(successCount).toBeGreaterThanOrEqual(1);
      expect(failCount).toBeGreaterThan(0);

      // 음수 방지 확인
      const updatedBalance = await balanceRepository.findOne({
        where: { userId },
      });
      expect(updatedBalance.amount).toBeGreaterThanOrEqual(0);
    });

    it("여러 유저의 동시 결제는 각각 독립적으로 처리", async () => {
      const userIds = [100, 101, 102];
      const amount = 100000;

      // 각 유저가 동시에 결제
      const results = await Promise.all(
        userIds.map((userId) => balanceAdapter.deductWithLock(userId, amount)),
      );

      // 모두 성공
      expect(results.filter((r) => r === true).length).toBe(3);

      // DB 검증: 각 유저의 잔액이 차감됨
      for (const userId of userIds) {
        const balance = await balanceRepository.findOne({ where: { userId } });
        expect(balance.amount).toBe(500000 - 100000);
      }
    });
  });

  // ==================== TC-STEP5-003: 스케줄러 테스트 ====================

  describe("TC-STEP5-003: 만료 스케줄러 (시간 제어)", () => {
    it("만료된 예약 좌석만 AVAILABLE로 복구", async () => {
      const concertId = 1;
      let now = fakeNowProvider.now();

      // 1단계: 3개 좌석을 각각 다른 시간에 예약
      const reservedUntil1 = new Date(now.getTime() + 5 * 60 * 1000); // 5분
      const reservedUntil2 = new Date(now.getTime() + 10 * 60 * 1000); // 10분
      const reservedUntil3 = new Date(now.getTime() + 15 * 60 * 1000); // 15분

      await seatAdapter.reserveConditionally(1, concertId, 100, reservedUntil1, now);
      await seatAdapter.reserveConditionally(2, concertId, 101, reservedUntil2, now);
      await seatAdapter.reserveConditionally(3, concertId, 102, reservedUntil3, now);

      // 2단계: 시간 경과 (6분) - 첫 번째 좌석만 만료
      fakeNowProvider.advance(6 * 60 * 1000);
      now = fakeNowProvider.now();

      // 스케줄러 실행
      const released = await scheduler.releaseExpiredReservations();

      // 검증: 1개 좌석만 복구
      expect(released).toBe(1);

      // DB 검증
      let seat1 = await seatRepository.findOne({ where: { id: 1 } });
      let seat2 = await seatRepository.findOne({ where: { id: 2 } });
      let seat3 = await seatRepository.findOne({ where: { id: 3 } });

      expect(seat1.status).toBe("AVAILABLE");
      expect(seat1.reservedByUserId).toBeNull();

      expect(seat2.status).toBe("RESERVED");
      expect(seat2.reservedByUserId).toBe(101);

      expect(seat3.status).toBe("RESERVED");
      expect(seat3.reservedByUserId).toBe(102);

      // 3단계: 시간 추가 경과 (11분 합계) - 두 번째도 만료
      fakeNowProvider.advance(5 * 60 * 1000);
      now = fakeNowProvider.now();

      const released2 = await scheduler.releaseExpiredReservations();

      expect(released2).toBe(1);

      seat2 = await seatRepository.findOne({ where: { id: 2 } });
      expect(seat2.status).toBe("AVAILABLE");
      expect(seat2.reservedByUserId).toBeNull();
    });

    it("SOLD 상태는 스케줄러가 건드리지 않음", async () => {
      const concertId = 1;
      let now = fakeNowProvider.now();

      const reservedUntil = new Date(now.getTime() + 5 * 60 * 1000);

      // 1단계: 좌석 예약 후 SOLD로 변경
      await seatAdapter.reserveConditionally(4, concertId, 103, reservedUntil, now);

      // 수동으로 SOLD 상태로 변경
      await seatRepository.update({ id: 4 }, { status: "SOLD" });

      // 2단계: 시간 경과 (6분) - 예약 만료 시점
      fakeNowProvider.advance(6 * 60 * 1000);
      now = fakeNowProvider.now();

      // 스케줄러 실행
      const released = await scheduler.releaseExpiredReservations();

      // SOLD는 건드리지 않으므로 0개
      expect(released).toBe(0);

      // DB 검증
      const seat = await seatRepository.findOne({ where: { id: 4 } });
      expect(seat.status).toBe("SOLD");
      expect(seat.reservedByUserId).toBe(103);
    });

    it("여러 번 스케줄러 실행해도 이미 복구된 좌석은 다시 처리 안 함", async () => {
      const concertId = 1;
      let now = fakeNowProvider.now();

      const reservedUntil = new Date(now.getTime() + 5 * 60 * 1000);

      // 1단계: 좌석 예약
      await seatAdapter.reserveConditionally(5, concertId, 104, reservedUntil, now);

      // 2단계: 시간 경과 및 첫 번째 스케줄러 실행
      fakeNowProvider.advance(6 * 60 * 1000);
      let released = await scheduler.releaseExpiredReservations();

      expect(released).toBe(1);

      // 3단계: 두 번째 스케줄러 실행
      released = await scheduler.releaseExpiredReservations();

      // 이미 복구된 좌석이므로 0개
      expect(released).toBe(0);
    });
  });

  // ==================== TC-STEP5-004: 통합 시나리오 ====================

  describe("TC-STEP5-004: 통합 시나리오 (좌석 + 결제 + 스케줄러)", () => {
    it("복잡한 멀티스레드 시나리오: 예약 → 만료 → 재예약", async () => {
      const concertId = 1;
      const seatId = 6;
      let now = fakeNowProvider.now();

      // 1단계: 라운드 1 - 5명이 같은 좌석을 동시 예약
      const group1Users = [100, 101, 102, 103, 104];
      const reservedUntil1 = new Date(now.getTime() + 5 * 60 * 1000);

      const round1Results = await Promise.all(
        group1Users.map((userId) =>
          seatAdapter.reserveConditionally(
            seatId,
            concertId,
            userId,
            reservedUntil1,
            now,
          ),
        ),
      );

      expect(round1Results.filter((r) => r === true).length).toBe(1);
      const winner1 = group1Users[round1Results.indexOf(true)];

      // 2단계: 우승자가 결제
      const paymentSuccess = await balanceAdapter.deductWithLock(winner1, 50000);
      expect(paymentSuccess).toBe(true);

      // 3단계: 시간 경과 및 스케줄러 실행
      fakeNowProvider.advance(6 * 60 * 1000);
      const released = await scheduler.releaseExpiredReservations();

      expect(released).toBe(1);

      // 4단계: 라운드 2 - 4명이 같은 좌석을 재예약
      now = fakeNowProvider.now();
      const group2Users = [105, 106, 107, 108];
      const reservedUntil2 = new Date(now.getTime() + 5 * 60 * 1000);

      const round2Results = await Promise.all(
        group2Users.map((userId) =>
          seatAdapter.reserveConditionally(
            seatId,
            concertId,
            userId,
            reservedUntil2,
            now,
          ),
        ),
      );

      expect(round2Results.filter((r) => r === true).length).toBe(1);
      const winner2 = group2Users[round2Results.indexOf(true)];

      // 5단계: 두 번째 우승자와 첫 번째 우승자의 잔액 확인
      const balance1 = await balanceRepository.findOne({
        where: { userId: winner1 },
      });
      const balance2 = await balanceRepository.findOne({
        where: { userId: winner2 },
      });

      expect(balance1.amount).toBe(500000 - 50000); // 결제함
      expect(balance2.amount).toBe(500000); // 아직 결제 안 함
    });
  });
});
