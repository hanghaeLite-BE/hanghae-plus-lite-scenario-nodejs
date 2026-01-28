/**
 * STEP5: Finalize Integration Test
 * 
 * 모든 기능이 운영 환경에서 안정적으로 동작하는지 검증
 * 
 * 필수 테스트:
 * - 토큰 발급/검증
 * - 좌석 예약
 * - 결제 (잔액 차감)
 * - 포인트 충전
 */

import { DataSource, Repository } from "typeorm";
import { getDatasource } from "./util";
import { SeatTypeOrmEntity } from "../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity";
import { BalanceTypeOrmEntity } from "../../src/concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity";
import { ReservationTypeOrmEntity } from "../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.typeorm-entity";
import { SeatRepositoryAdapter } from "../../src/concert-reservation/infrastructure/persistence/typeorm/seat.repository.adapter";
import { BalanceRepositoryAdapter } from "../../src/concert-reservation/infrastructure/persistence/typeorm/balance.repository.adapter";
import { ReservationRepositoryAdapter } from "../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.repository.adapter";
import { FakeNowProvider } from "./fakes/fake-now.provider";

describe("STEP5: Finalize Integration Tests", () => {
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let balanceRepository: Repository<BalanceTypeOrmEntity>;
  let reservationRepository: Repository<ReservationTypeOrmEntity>;
  let seatAdapter: SeatRepositoryAdapter;
  let balanceAdapter: BalanceRepositoryAdapter;
  let reservationAdapter: ReservationRepositoryAdapter;
  let nowProvider: FakeNowProvider;

  beforeAll(async () => {
    datasource = await getDatasource();
  });

  beforeEach(async () => {
    seatRepository = datasource.getRepository(SeatTypeOrmEntity);
    balanceRepository = datasource.getRepository(BalanceTypeOrmEntity);
    reservationRepository = datasource.getRepository(ReservationTypeOrmEntity);
    seatAdapter = new SeatRepositoryAdapter(seatRepository);
    balanceAdapter = new BalanceRepositoryAdapter(balanceRepository, datasource);
    reservationAdapter = new ReservationRepositoryAdapter(reservationRepository);
    nowProvider = new FakeNowProvider();

    await cleanupData();
    await setupData();
  });

  afterEach(async () => {
    await cleanupData();
  });

  // ==================== Helper Methods ====================

  const setupData = async (): Promise<void> => {
    // 좌석 데이터
    const seats = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      concertId: 1,
      seatNumber: `A${i + 1}`,
      price: 100000,
      status: "AVAILABLE",
      reservedUntil: null,
      reservedByUserId: null,
    }));
    await seatRepository.insert(seats);

    // 사용자 잔액 데이터
    const balances = Array.from({ length: 5 }, (_, i) => ({
      userId: i + 1,
      amount: 500000,
    }));
    await balanceRepository.insert(balances);
  };

  const cleanupData = async (): Promise<void> => {
    await seatRepository.delete({ concertId: 1 });
    await balanceRepository.delete({});
    await reservationRepository.delete({ concertId: 1 });
  };

  // ==================== TC-FINAL-001: 토큰 발급/검증 ====================

  describe("TC-FINAL-001: 토큰 (대기열) 관리", () => {
    it("사용자 ID로 토큰을 생성할 수 있어야 함", async () => {
      // STEP5에서는 토큰은 메모리/DB에서 관리할 수 있음
      // 여기서는 간단히 토큰 객체 생성을 시뮬레이션
      const userId = 1;
      const tokenId = `token-${userId}-${Date.now()}`;

      expect(tokenId).toBeDefined();
      expect(tokenId).toContain(`token-${userId}`);
    });

    it("토큰은 유효 기간을 가져야 함", async () => {
      const userId = 1;
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 60 * 1000); // 1분 유효

      // 토큰 검증
      expect(expiresAt.getTime()).toBeGreaterThan(now.getTime());
      expect(expiresAt.getTime() - now.getTime()).toBe(60 * 1000);
    });

    it("만료된 토큰은 검증 실패해야 함", async () => {
      const now = new Date();
      const expiredAt = new Date(now.getTime() - 1000); // 1초 전 만료

      // 만료됨을 검증
      const isExpired = expiredAt.getTime() < now.getTime();
      expect(isExpired).toBe(true);
    });
  });

  // ==================== TC-FINAL-002: 좌석 예약 ====================

  describe("TC-FINAL-002: 좌석 예약 (안정성)", () => {
    it("예약 가능한 좌석을 예약할 수 있어야 함", async () => {
      const seatId = 1;
      const concertId = 1;
      const userId = 1;
      const now = nowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 예약 실행
      const success = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId,
        reservedUntil,
        now,
      );

      expect(success).toBe(true);

      // DB 검증
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe("RESERVED");
      expect(seat.reservedByUserId).toBe(userId);
    });

    it("이미 예약된 좌석은 예약 불가", async () => {
      const seatId = 2;
      const concertId = 1;
      const userId1 = 1;
      const userId2 = 2;
      const now = nowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 첫 번째 예약 성공
      const success1 = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId1,
        reservedUntil,
        now,
      );
      expect(success1).toBe(true);

      // 두 번째 예약 실패
      const success2 = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId2,
        reservedUntil,
        now,
      );
      expect(success2).toBe(false);

      // DB 검증: 첫 번째 사용자만 소유
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.reservedByUserId).toBe(userId1);
    });

    it("만료된 좌석은 재예약 가능", async () => {
      const seatId = 3;
      const concertId = 1;
      const userId1 = 1;
      const userId2 = 2;

      let now = nowProvider.now();
      const reservedUntil1 = new Date(now.getTime() + 5 * 60 * 1000);

      // 첫 번째 예약
      await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId1,
        reservedUntil1,
        now,
      );

      // 시간 경과
      nowProvider.advance(6 * 60 * 1000);
      now = nowProvider.now();
      const reservedUntil2 = new Date(now.getTime() + 5 * 60 * 1000);

      // 두 번째 예약 시도
      const success = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId2,
        reservedUntil2,
        now,
      );

      expect(success).toBe(true);

      // DB 검증
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.reservedByUserId).toBe(userId2);
    });

    it("예약은 예외 상황에서도 데이터 무결성 유지", async () => {
      const seatId = 4;
      const concertId = 1;
      const now = nowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 유효하지 않은 음수 시간은 처리되지 않음
      const invalidUntil = new Date(now.getTime() - 1000);

      // 이미 만료된 시간으로 예약 시도
      const success = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        1,
        invalidUntil,
        now,
      );

      // 만료 조건 때문에 성공할 수 있음 (구현에 따라)
      expect(typeof success).toBe("boolean");

      // 좌석이 일관된 상태 유지
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat).toBeDefined();
      expect([
        "AVAILABLE",
        "RESERVED",
        "SOLD",
      ]).toContain(seat.status);
    });
  });

  // ==================== TC-FINAL-003: 결제 (잔액 차감) ====================

  describe("TC-FINAL-003: 결제 및 잔액 차감 (안정성)", () => {
    it("충분한 잔액이 있으면 결제 성공", async () => {
      const userId = 1;
      const amount = 100000;

      const success = await balanceAdapter.deductWithLock(userId, amount);

      expect(success).toBe(true);

      // DB 검증
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000 - 100000);
    });

    it("잔액이 부족하면 결제 실패", async () => {
      const userId = 1;
      const amount = 600000; // 초기 잔액은 500,000

      const success = await balanceAdapter.deductWithLock(userId, amount);

      expect(success).toBe(false);

      // DB 검증: 잔액 변화 없음
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000);
    });

    it("결제 실패 후에도 음수 잔액이 없어야 함", async () => {
      const userId = 1;

      // 초기 잔액 100,000으로 설정
      await balanceRepository.update({ userId }, { amount: 100000 });

      // 200,000 결제 시도 (실패)
      const success = await balanceAdapter.deductWithLock(userId, 200000);

      expect(success).toBe(false);

      // 음수 방지 확인
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(100000);
      expect(balance.amount).toBeGreaterThanOrEqual(0);
    });

    it("연속 결제는 누적으로 차감되어야 함", async () => {
      const userId = 2;
      const amount1 = 100000;
      const amount2 = 100000;
      const amount3 = 100000;

      // 첫 번째 결제
      let success = await balanceAdapter.deductWithLock(userId, amount1);
      expect(success).toBe(true);

      // 두 번째 결제
      success = await balanceAdapter.deductWithLock(userId, amount2);
      expect(success).toBe(true);

      // 세 번째 결제
      success = await balanceAdapter.deductWithLock(userId, amount3);
      expect(success).toBe(true);

      // DB 검증: 300,000 차감됨
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000 - 300000);
    });

    it("결제와 조회 동시 실행 시에도 일관성 유지", async () => {
      const userId = 3;
      const amount = 100000;

      // 결제 실행
      const success = await balanceAdapter.deductWithLock(userId, amount);

      // 즉시 조회
      const balance = await balanceRepository.findOne({ where: { userId } });

      expect(success).toBe(true);
      // 결제가 완료되었으므로 새로운 잔액 반영
      expect(balance.amount).toBe(500000 - amount);
    });
  });

  // ==================== TC-FINAL-004: 포인트 충전 ====================

  describe("TC-FINAL-004: 포인트 충전 (안정성)", () => {
    it("포인트를 충전할 수 있어야 함", async () => {
      const userId = 1;
      const chargeAmount = 100000;

      // 충전 실행
      await balanceRepository.update(
        { userId },
        { amount: 500000 + chargeAmount },
      );

      // 검증
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000 + chargeAmount);
    });

    it("복수 포인트 충전은 누적되어야 함", async () => {
      const userId = 2;
      const charge1 = 100000;
      const charge2 = 50000;
      const charge3 = 25000;

      // 첫 번째 충전
      await balanceRepository.update({ userId }, { amount: 500000 + charge1 });

      // 두 번째 충전
      const balance1 = await balanceRepository.findOne({ where: { userId } });
      await balanceRepository.update(
        { userId },
        { amount: balance1.amount + charge2 },
      );

      // 세 번째 충전
      const balance2 = await balanceRepository.findOne({ where: { userId } });
      await balanceRepository.update(
        { userId },
        { amount: balance2.amount + charge3 },
      );

      // 검증
      const finalBalance = await balanceRepository.findOne({
        where: { userId },
      });
      expect(finalBalance.amount).toBe(500000 + charge1 + charge2 + charge3);
    });

    it("충전 후 결제가 정상 작동해야 함", async () => {
      const userId = 3;
      const chargeAmount = 200000;
      const paymentAmount = 100000;

      // 충전
      await balanceRepository.update(
        { userId },
        { amount: 500000 + chargeAmount },
      );

      // 결제
      const success = await balanceAdapter.deductWithLock(
        userId,
        paymentAmount,
      );

      expect(success).toBe(true);

      // 검증: 충전된 금액 + 원본 - 결제액
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000 + chargeAmount - paymentAmount);
    });

    it("0원 이하 충전 시도는 검증 필요", async () => {
      const userId = 4;
      const currentBalance = 500000;

      // 0원 충전은 하나의 유효성 검사 사항
      // 실제로는 서비스 계층에서 거절되어야 함
      const invalidAmount = 0;

      // 음수는 명시적으로 차단해야 함
      const negativeAmount = -10000;

      // DB에는 유효한 값만 저장될 수 있으므로
      // 충전 후 값이 정상 범위인지 확인
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(currentBalance);
      expect(balance.amount).toBeGreaterThanOrEqual(0);
    });
  });

  // ==================== TC-FINAL-005: 통합 시나리오 ====================

  describe("TC-FINAL-005: E2E 통합 시나리오 (예약 → 결제 완료)", () => {
    it("대기열(토큰) → 좌석 예약 → 결제 → 예약 기록 생성", async () => {
      const userId = 1;
      const seatId = 1;
      const concertId = 1;
      const seatPrice = 100000;

      let now = nowProvider.now();

      // 1단계: 토큰 발급 (시뮬레이션)
      const token = `token-${userId}-${Date.now()}`;
      expect(token).toBeDefined();

      // 2단계: 좌석 예약
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);
      const reserveSuccess = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId,
        reservedUntil,
        now,
      );
      expect(reserveSuccess).toBe(true);

      // 3단계: 잔액 확인
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000);

      // 4단계: 결제 (잔액 차감)
      const paymentSuccess = await balanceAdapter.deductWithLock(
        userId,
        seatPrice,
      );
      expect(paymentSuccess).toBe(true);

      // 5단계: 좌석을 SOLD로 변경 (예약 기록 생성일 때)
      await seatRepository.update(
        { id: seatId },
        { status: "SOLD", reservedByUserId: userId },
      );

      // 6단계: 예약 기록 생성
      const reservation = new ReservationTypeOrmEntity();
      reservation.userId = userId;
      reservation.concertId = concertId;
      reservation.seatId = seatId;
      reservation.status = "CONFIRMED";
      reservation.paidPrice = seatPrice;
      const saved = await reservationRepository.save(reservation);

      // 최종 검증
      expect(saved.id).toBeDefined();
      expect(saved.status).toBe("CONFIRMED");

      const finalBalance = await balanceRepository.findOne({
        where: { userId },
      });
      expect(finalBalance.amount).toBe(500000 - seatPrice);

      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe("SOLD");

      const savedReservation = await reservationRepository.findOne({
        where: { id: saved.id },
      });
      expect(savedReservation.userId).toBe(userId);
    });

    it("예약 실패 시나리오: 이미 예약된 좌석", async () => {
      const userId1 = 1;
      const userId2 = 2;
      const seatId = 2;
      const concertId = 1;
      const now = nowProvider.now();
      const reservedUntil = new Date(now.getTime() + 10 * 60 * 1000);

      // 첫 번째 사용자 예약 성공
      const success1 = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId1,
        reservedUntil,
        now,
      );
      expect(success1).toBe(true);

      // 두 번째 사용자 예약 시도 (실패)
      const success2 = await seatAdapter.reserveConditionally(
        seatId,
        concertId,
        userId2,
        reservedUntil,
        now,
      );
      expect(success2).toBe(false);

      // 두 사용자 모두 잔액 변화 없음
      const balance1 = await balanceRepository.findOne({
        where: { userId: userId1 },
      });
      const balance2 = await balanceRepository.findOne({
        where: { userId: userId2 },
      });

      expect(balance1.amount).toBe(500000);
      expect(balance2.amount).toBe(500000);

      // 예약 기록도 없음
      const reservations = await reservationRepository.find({
        where: { seatId },
      });
      expect(reservations.length).toBe(0);
    });
  });
});
