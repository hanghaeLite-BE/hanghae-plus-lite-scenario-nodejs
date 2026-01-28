import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PointService } from './point.service';
import { UserPointTable } from '../database/userpoint.table';
import { PointHistoryTable } from '../database/pointhistory.table';
import { TransactionType, UserPoint } from './point.model';

describe('PointService', () => {
  let service: PointService;
  let userDb: UserPointTable;
  let historyDb: PointHistoryTable;

  // 테스트에서 사용할 상수 정의 (매직 넘버 방지)
  const TEST_USER_ID = 1;
  const INITIAL_POINT = 0;
  const CHARGE_AMOUNT = 1000;
  const USE_AMOUNT = 500;
  const INVALID_USER_ID = -1;
  const ZERO_AMOUNT = 0;
  const NEGATIVE_AMOUNT = -100;
  const FLOAT_AMOUNT = 100.5;
  const MAX_AMOUNT = 1_000_000;
  const OVER_MAX_AMOUNT = 1_000_001;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PointService, UserPointTable, PointHistoryTable],
    }).compile();

    service = module.get<PointService>(PointService);
    userDb = module.get<UserPointTable>(UserPointTable);
    historyDb = module.get<PointHistoryTable>(PointHistoryTable);
  });

  describe('포인트 조회 (getPoint)', () => {
    it('유저_ID가_주어졌을때_해당_유저의_포인트를_반환해야_한다', async () => {
      // Given: 유저 ID가 주어지고
      const userId = TEST_USER_ID;

      // When: 포인트를 조회하면
      const result = await service.getPoint(userId);

      // Then: 유저 포인트 정보가 반환되어야 함
      expect(result).toBeDefined();
      expect(result.id).toBe(userId);
      expect(result.point).toBe(INITIAL_POINT);
    });

    it('존재하지_않는_유저_ID로_조회시_초기_포인트_0으로_반환해야_한다', async () => {
      // Given: 존재하지 않는 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - UserPointTable의 selectById는 존재하지 않는 유저에 대해 초기값(0)을 반환하는 정책을 가지고 있음
      // - 이 동작이 Service 레이어에서도 정상적으로 전달되는지 검증 필요
      const nonExistentUserId = 999;

      // When: 포인트를 조회하면
      const result = await service.getPoint(nonExistentUserId);

      // Then: 초기 포인트 0이 반환되어야 함
      expect(result.point).toBe(INITIAL_POINT);
    });

    it('잘못된_유저_ID로_조회시_예외가_발생해야_한다', async () => {
      // Given: 음수 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - 잘못된 입력값에 대한 방어 로직 검증
      // - 비즈니스 규칙: 유저 ID는 양의 정수여야 함
      const invalidUserId = INVALID_USER_ID;

      // When & Then: 포인트 조회시 예외가 발생해야 함
      await expect(service.getPoint(invalidUserId)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.getPoint(invalidUserId)).rejects.toThrow(
        '올바르지 않은 유저 ID입니다',
      );
    });

    it('유저_ID가_0일때_예외가_발생해야_한다', async () => {
      // Given: 유저 ID가 0이고
      // 왜 이 테스트가 필요한가?
      // - 경계값 테스트: 0은 유효하지 않은 ID
      // - 양의 정수만 허용하는 비즈니스 규칙 검증
      const zeroUserId = 0;

      // When & Then: 포인트 조회시 예외가 발생해야 함
      await expect(service.getPoint(zeroUserId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('유저_ID가_정수가_아닐때_예외가_발생해야_한다', async () => {
      // Given: 유저 ID가 실수이고
      // 왜 이 테스트가 필요한가?
      // - 타입 안정성 검증: ID는 정수여야 함
      const floatUserId = 1.5;

      // When & Then: 포인트 조회시 예외가 발생해야 함
      await expect(service.getPoint(floatUserId)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('포인트 히스토리 조회 (getPointHistories)', () => {
    it('유저_ID가_주어졌을때_해당_유저의_포인트_히스토리를_반환해야_한다', async () => {
      // Given: 유저가 포인트를 충전하고
      // 왜 이 테스트가 필요한가?
      // - 히스토리 조회 기능의 기본 동작 검증
      // - 실제 트랜잭션 데이터가 올바르게 조회되는지 확인
      await service.chargePoint(TEST_USER_ID, CHARGE_AMOUNT);

      // When: 히스토리를 조회하면
      const histories = await service.getPointHistories(TEST_USER_ID);

      // Then: 충전 히스토리가 반환되어야 함
      expect(histories).toHaveLength(1);
      expect(histories[0].userId).toBe(TEST_USER_ID);
      expect(histories[0].type).toBe(TransactionType.CHARGE);
      expect(histories[0].amount).toBe(CHARGE_AMOUNT);
    });

    it('포인트_충전과_사용_내역이_모두_조회되어야_한다', async () => {
      // Given: 유저가 포인트를 충전하고 사용했을 때
      // 왜 이 테스트가 필요한가?
      // - 여러 종류의 트랜잭션이 모두 기록되는지 검증
      // - 트랜잭션 순서 보장 검증
      await service.chargePoint(TEST_USER_ID, CHARGE_AMOUNT);
      await service.usePoint(TEST_USER_ID, USE_AMOUNT);

      // When: 히스토리를 조회하면
      const histories = await service.getPointHistories(TEST_USER_ID);

      // Then: 충전과 사용 히스토리가 모두 조회되어야 함
      expect(histories).toHaveLength(2);
      expect(histories[0].type).toBe(TransactionType.CHARGE);
      expect(histories[1].type).toBe(TransactionType.USE);
    });

    it('거래_내역이_없는_유저는_빈_배열을_반환해야_한다', async () => {
      // Given: 거래 내역이 없는 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - 빈 결과에 대한 처리 검증
      // - null 대신 빈 배열을 반환하는 정책 확인
      const newUserId = 999;

      // When: 히스토리를 조회하면
      const histories = await service.getPointHistories(newUserId);

      // Then: 빈 배열이 반환되어야 함
      expect(histories).toEqual([]);
      expect(histories).toHaveLength(0);
    });

    it('잘못된_유저_ID로_조회시_예외가_발생해야_한다', async () => {
      // Given: 잘못된 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - 모든 API에서 일관된 입력 검증이 이루어지는지 확인
      const invalidUserId = INVALID_USER_ID;

      // When & Then: 히스토리 조회시 예외가 발생해야 함
      await expect(service.getPointHistories(invalidUserId)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('포인트 충전 (chargePoint)', () => {
    it('유효한_금액으로_포인트를_충전하면_포인트가_증가해야_한다', async () => {
      // Given: 유저 ID와 충전 금액이 주어지고
      // 왜 이 테스트가 필요한가?
      // - 포인트 충전의 핵심 기능 검증
      // - 충전 후 잔액이 정확히 증가하는지 확인
      const userId = TEST_USER_ID;
      const amount = CHARGE_AMOUNT;

      // When: 포인트를 충전하면
      const result = await service.chargePoint(userId, amount);

      // Then: 포인트가 충전되어야 함
      expect(result.point).toBe(amount);
      expect(result.id).toBe(userId);
    });

    it('포인트_충전시_히스토리가_기록되어야_한다', async () => {
      // Given: 유저 ID와 충전 금액이 주어지고
      // 왜 이 테스트가 필요한가?
      // - 충전 트랜잭션 추적을 위한 히스토리 기록 검증
      // - 감사(Audit) 목적의 데이터 무결성 보장
      const userId = TEST_USER_ID;
      const amount = CHARGE_AMOUNT;

      // When: 포인트를 충전하면
      await service.chargePoint(userId, amount);

      // Then: 충전 히스토리가 기록되어야 함
      const histories = await service.getPointHistories(userId);
      expect(histories).toHaveLength(1);
      expect(histories[0].type).toBe(TransactionType.CHARGE);
      expect(histories[0].amount).toBe(amount);
    });

    it('여러_번_충전시_포인트가_누적되어야_한다', async () => {
      // Given: 유저가 이미 포인트를 보유하고 있고
      // 왜 이 테스트가 필요한가?
      // - 누적 충전 시나리오 검증
      // - 기존 포인트와 신규 충전 금액이 정확히 합산되는지 확인
      const userId = TEST_USER_ID;
      const firstAmount = 1000;
      const secondAmount = 500;
      await service.chargePoint(userId, firstAmount);

      // When: 추가로 포인트를 충전하면
      const result = await service.chargePoint(userId, secondAmount);

      // Then: 포인트가 누적되어야 함
      expect(result.point).toBe(firstAmount + secondAmount);
    });

    it('0원_충전시_예외가_발생해야_한다', async () => {
      // Given: 충전 금액이 0원이고
      // 왜 이 테스트가 필요한가?
      // - 경계값 테스트: 0은 유효하지 않은 충전 금액
      // - 무의미한 트랜잭션 방지
      const userId = TEST_USER_ID;
      const amount = ZERO_AMOUNT;

      // When & Then: 포인트 충전시 예외가 발생해야 함
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        '포인트 금액은 0보다 커야 합니다',
      );
    });

    it('음수_금액_충전시_예외가_발생해야_한다', async () => {
      // Given: 충전 금액이 음수이고
      // 왜 이 테스트가 필요한가?
      // - 비정상적인 입력값 방어
      // - 비즈니스 규칙: 충전은 양수 금액만 허용
      const userId = TEST_USER_ID;
      const amount = NEGATIVE_AMOUNT;

      // When & Then: 포인트 충전시 예외가 발생해야 함
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('실수_금액_충전시_예외가_발생해야_한다', async () => {
      // Given: 충전 금액이 실수이고
      // 왜 이 테스트가 필요한가?
      // - 타입 안정성 검증: 포인트는 정수 단위만 허용
      // - 소수점 처리로 인한 정합성 문제 방지
      const userId = TEST_USER_ID;
      const amount = FLOAT_AMOUNT;

      // When & Then: 포인트 충전시 예외가 발생해야 함
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        '포인트 금액은 정수여야 합니다',
      );
    });

    it('최대_금액을_초과하는_충전시_예외가_발생해야_한다', async () => {
      // Given: 충전 금액이 최대 허용 금액을 초과하고
      // 왜 이 테스트가 필요한가?
      // - 1회 충전 한도 제한 검증
      // - 비정상적으로 큰 금액의 충전 방지
      const userId = TEST_USER_ID;
      const amount = OVER_MAX_AMOUNT;

      // When & Then: 포인트 충전시 예외가 발생해야 함
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        '1회 최대 충전/사용 가능 포인트는 1,000,000입니다',
      );
    });

    it('최대_금액_충전은_성공해야_한다', async () => {
      // Given: 충전 금액이 최대 허용 금액과 같고
      // 왜 이 테스트가 필요한가?
      // - 경계값 테스트: 최대값은 허용되어야 함
      // - 한도 검증 로직이 정확한지 확인 (초과만 막고 최대값은 허용)
      const userId = TEST_USER_ID;
      const amount = MAX_AMOUNT;

      // When: 최대 금액을 충전하면
      const result = await service.chargePoint(userId, amount);

      // Then: 충전이 성공해야 함
      expect(result.point).toBe(amount);
    });

    it('잘못된_유저_ID로_충전시_예외가_발생해야_한다', async () => {
      // Given: 잘못된 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - 입력 검증의 일관성 확인
      const userId = INVALID_USER_ID;
      const amount = CHARGE_AMOUNT;

      // When & Then: 포인트 충전시 예외가 발생해야 함
      await expect(service.chargePoint(userId, amount)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('포인트 사용 (usePoint)', () => {
    it('잔고가_충분할때_포인트를_사용하면_포인트가_감소해야_한다', async () => {
      // Given: 유저가 충분한 포인트를 보유하고 있고
      // 왜 이 테스트가 필요한가?
      // - 포인트 사용의 핵심 기능 검증
      // - 사용 후 잔액이 정확히 감소하는지 확인
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, CHARGE_AMOUNT);

      // When: 포인트를 사용하면
      const result = await service.usePoint(userId, USE_AMOUNT);

      // Then: 포인트가 차감되어야 함
      expect(result.point).toBe(CHARGE_AMOUNT - USE_AMOUNT);
    });

    it('포인트_사용시_히스토리가_기록되어야_한다', async () => {
      // Given: 유저가 충분한 포인트를 보유하고 있고
      // 왜 이 테스트가 필요한가?
      // - 사용 트랜잭션 추적을 위한 히스토리 기록 검증
      // - 감사(Audit) 목적의 데이터 무결성 보장
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, CHARGE_AMOUNT);

      // When: 포인트를 사용하면
      await service.usePoint(userId, USE_AMOUNT);

      // Then: 사용 히스토리가 기록되어야 함
      const histories = await service.getPointHistories(userId);
      const useHistory = histories.find((h) => h.type === TransactionType.USE);
      expect(useHistory).toBeDefined();
      expect(useHistory?.amount).toBe(USE_AMOUNT);
    });

    it('보유_포인트를_정확히_모두_사용할_수_있어야_한다', async () => {
      // Given: 유저가 1000 포인트를 보유하고 있고
      // 왜 이 테스트가 필요한가?
      // - 경계값 테스트: 전액 사용 시나리오
      // - 잔고와 사용액이 정확히 일치할 때의 동작 검증
      const userId = TEST_USER_ID;
      const amount = 1000;
      await service.chargePoint(userId, amount);

      // When: 보유한 포인트를 모두 사용하면
      const result = await service.usePoint(userId, amount);

      // Then: 잔액이 0이 되어야 함
      expect(result.point).toBe(0);
    });

    it('잔고가_부족할때_포인트_사용이_실패해야_한다', async () => {
      // Given: 유저가 500 포인트를 보유하고 있고
      // 왜 이 테스트가 필요한가?
      // - 핵심 비즈니스 규칙 검증: 잔고 부족시 사용 불가
      // - 마이너스 잔고 방지 (데이터 정합성 보장)
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, 500);

      // When & Then: 보유 포인트보다 많은 금액을 사용하려고 하면 예외가 발생해야 함
      await expect(service.usePoint(userId, 1000)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.usePoint(userId, 1000)).rejects.toThrow(
        '포인트가 부족합니다',
      );
    });

    it('초기_사용자가_포인트_사용시_실패해야_한다', async () => {
      // Given: 포인트를 충전하지 않은 신규 유저이고
      // 왜 이 테스트가 필요한가?
      // - 초기 상태(잔고 0)에서의 사용 시도 방어
      // - 충전 없이 사용 불가 규칙 검증
      const newUserId = 999;

      // When & Then: 포인트 사용시 예외가 발생해야 함
      await expect(service.usePoint(newUserId, USE_AMOUNT)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('0원_사용시_예외가_발생해야_한다', async () => {
      // Given: 사용 금액이 0원이고
      // 왜 이 테스트가 필요한가?
      // - 경계값 테스트: 0은 유효하지 않은 사용 금액
      // - 무의미한 트랜잭션 방지
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, CHARGE_AMOUNT);

      // When & Then: 포인트 사용시 예외가 발생해야 함
      await expect(service.usePoint(userId, ZERO_AMOUNT)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('음수_금액_사용시_예외가_발생해야_한다', async () => {
      // Given: 사용 금액이 음수이고
      // 왜 이 테스트가 필요한가?
      // - 비정상적인 입력값 방어
      // - 비즈니스 규칙: 사용은 양수 금액만 허용
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, CHARGE_AMOUNT);

      // When & Then: 포인트 사용시 예외가 발생해야 함
      await expect(service.usePoint(userId, NEGATIVE_AMOUNT)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('실수_금액_사용시_예외가_발생해야_한다', async () => {
      // Given: 사용 금액이 실수이고
      // 왜 이 테스트가 필요한가?
      // - 타입 안정성 검증: 포인트는 정수 단위만 허용
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, CHARGE_AMOUNT);

      // When & Then: 포인트 사용시 예외가 발생해야 함
      await expect(service.usePoint(userId, FLOAT_AMOUNT)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('최대_금액을_초과하는_사용시_예외가_발생해야_한다', async () => {
      // Given: 사용 금액이 최대 허용 금액을 초과하고
      // 왜 이 테스트가 필요한가?
      // - 1회 사용 한도 제한 검증
      // - 비정상적으로 큰 금액의 사용 방지
      const userId = TEST_USER_ID;
      // 충분한 잔고를 만들기 위해 여러 번 충전
      await service.chargePoint(userId, MAX_AMOUNT);
      await service.chargePoint(userId, MAX_AMOUNT);

      // When & Then: 포인트 사용시 예외가 발생해야 함
      await expect(service.usePoint(userId, OVER_MAX_AMOUNT)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('잘못된_유저_ID로_사용시_예외가_발생해야_한다', async () => {
      // Given: 잘못된 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - 입력 검증의 일관성 확인
      const userId = INVALID_USER_ID;

      // When & Then: 포인트 사용시 예외가 발생해야 함
      await expect(service.usePoint(userId, USE_AMOUNT)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('복합 시나리오', () => {
    it('충전과_사용을_여러_번_반복해도_잔액이_정확해야_한다', async () => {
      // Given: 유저가 여러 번 충전하고 사용하는 시나리오
      // 왜 이 테스트가 필요한가?
      // - 실제 사용 패턴에 가까운 복합 시나리오 검증
      // - 여러 트랜잭션에서도 정합성이 유지되는지 확인
      const userId = TEST_USER_ID;

      // When: 복잡한 거래를 수행하면
      await service.chargePoint(userId, 1000); // 잔고: 1000
      await service.usePoint(userId, 300); // 잔고: 700
      await service.chargePoint(userId, 500); // 잔고: 1200
      await service.usePoint(userId, 200); // 잔고: 1000
      const result = await service.usePoint(userId, 100); // 잔고: 900

      // Then: 최종 잔액이 정확해야 함
      expect(result.point).toBe(900);

      // And: 모든 트랜잭션이 히스토리에 기록되어야 함
      const histories = await service.getPointHistories(userId);
      expect(histories).toHaveLength(5);
    });

    it('여러_사용자가_독립적으로_포인트를_관리할_수_있어야_한다', async () => {
      // Given: 여러 유저가 존재하고
      // 왜 이 테스트가 필요한가?
      // - 멀티 유저 환경에서 데이터 격리 검증
      // - 유저별 포인트가 독립적으로 관리되는지 확인
      const user1 = 1;
      const user2 = 2;

      // When: 각 유저가 독립적으로 포인트를 관리하면
      await service.chargePoint(user1, 1000);
      await service.chargePoint(user2, 2000);
      await service.usePoint(user1, 500);

      // Then: 각 유저의 포인트가 독립적으로 유지되어야 함
      const user1Point = await service.getPoint(user1);
      const user2Point = await service.getPoint(user2);
      expect(user1Point.point).toBe(500);
      expect(user2Point.point).toBe(2000);

      // And: 각 유저의 히스토리도 독립적이어야 함
      const user1Histories = await service.getPointHistories(user1);
      const user2Histories = await service.getPointHistories(user2);
      expect(user1Histories).toHaveLength(2);
      expect(user2Histories).toHaveLength(1);
    });
  });
});
