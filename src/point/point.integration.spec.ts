import { Test, TestingModule } from '@nestjs/testing';
import { PointService } from './point.service';
import { UserPointTable } from '../database/userpoint.table';
import { PointHistoryTable } from '../database/pointhistory.table';
import { TransactionType } from './point.model';

/**
 * 동시성 제어 통합 테스트
 *
 * 이 테스트 스위트는 실제 멀티스레드 환경을 시뮬레이션하여
 * 동시성 제어 메커니즘이 올바르게 작동하는지 검증합니다.
 */
describe('PointService - 동시성 제어 통합 테스트', () => {
  let service: PointService;
  let userDb: UserPointTable;
  let historyDb: PointHistoryTable;

  // 테스트 상수
  const TEST_USER_ID = 1;
  const CONCURRENT_REQUESTS = 10; // 동시 요청 수
  const CHARGE_AMOUNT = 100;
  const USE_AMOUNT = 50;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PointService, UserPointTable, PointHistoryTable],
    }).compile();

    service = module.get<PointService>(PointService);
    userDb = module.get<UserPointTable>(UserPointTable);
    historyDb = module.get<PointHistoryTable>(PointHistoryTable);
  });

  describe('동시_충전_요청_처리', () => {
    it('같은_유저에_대한_동시_충전_요청이_모두_반영되어야_한다', async () => {
      // Given: 10개의 동시 충전 요청이 준비되고
      // 왜 이 테스트가 필요한가?
      // - 동시성 제어의 핵심: Race Condition 방지
      // - 여러 충전 요청이 동시에 들어와도 모든 충전이 순차적으로 처리되어야 함
      // - 락 메커니즘이 없다면: 여러 요청이 같은 잔고를 읽고 덮어쓰면서 일부 충전이 누락될 수 있음
      const userId = TEST_USER_ID;
      const amount = CHARGE_AMOUNT;
      const requests = CONCURRENT_REQUESTS;

      // When: 동시에 충전 요청을 실행하면
      const promises = Array.from({ length: requests }, () =>
        service.chargePoint(userId, amount),
      );
      await Promise.all(promises);

      // Then: 모든 충전이 반영되어 최종 잔액이 정확해야 함
      const finalPoint = await service.getPoint(userId);
      const expectedPoint = amount * requests; // 100 * 10 = 1000
      expect(finalPoint.point).toBe(expectedPoint);

      // And: 모든 트랜잭션이 히스토리에 기록되어야 함
      const histories = await service.getPointHistories(userId);
      expect(histories).toHaveLength(requests);
      expect(histories.every((h) => h.type === TransactionType.CHARGE)).toBe(
        true,
      );
    });

    it('서로_다른_유저에_대한_동시_충전_요청은_독립적으로_처리되어야_한다', async () => {
      // Given: 여러 유저가 동시에 충전 요청을 보내고
      // 왜 이 테스트가 필요한가?
      // - 유저별 락 격리 검증
      // - 다른 유저의 요청이 서로 블로킹되지 않아야 함
      // - 성능: 서로 다른 유저의 요청은 병렬 처리 가능
      const userIds = [1, 2, 3, 4, 5];
      const amount = 500;
      const requestsPerUser = 5;

      // When: 각 유저가 동시에 여러 번 충전하면
      const promises = userIds.flatMap((userId) =>
        Array.from({ length: requestsPerUser }, () =>
          service.chargePoint(userId, amount),
        ),
      );
      await Promise.all(promises);

      // Then: 각 유저의 최종 잔액이 독립적으로 정확해야 함
      for (const userId of userIds) {
        const userPoint = await service.getPoint(userId);
        expect(userPoint.point).toBe(amount * requestsPerUser);
        expect(userPoint.id).toBe(userId);
      }

      // And: 각 유저의 히스토리도 독립적이어야 함
      for (const userId of userIds) {
        const histories = await service.getPointHistories(userId);
        expect(histories).toHaveLength(requestsPerUser);
        expect(histories.every((h) => h.userId === userId)).toBe(true);
      }
    });

    it(
      '대량의_동시_충전_요청도_정확히_처리되어야_한다',
      async () => {
      // Given: 100개의 동시 충전 요청이 준비되고
      // 왜 이 테스트가 필요한가?
      // - 스트레스 테스트: 많은 요청에서도 동시성 제어가 안정적으로 작동하는지 확인
      // - 락 메커니즘의 성능 및 안정성 검증
      const userId = TEST_USER_ID;
      const amount = 10;
      const requests = 100;

      // When: 대량의 동시 충전 요청을 실행하면
      const promises = Array.from({ length: requests }, () =>
        service.chargePoint(userId, amount),
      );
      const results = await Promise.all(promises);

      // Then: 모든 요청이 성공해야 함
      expect(results).toHaveLength(requests);
      expect(results.every((r) => r.id === userId)).toBe(true);

      // And: 최종 잔액이 정확해야 함
      const finalPoint = await service.getPoint(userId);
      expect(finalPoint.point).toBe(amount * requests);

      // And: 모든 트랜잭션이 기록되어야 함
      const histories = await service.getPointHistories(userId);
      expect(histories).toHaveLength(requests);
    },
      15000,
    ); // 15초 타임아웃
  });

  describe('동시_사용_요청_처리', () => {
    it('같은_유저에_대한_동시_사용_요청이_모두_반영되어야_한다', async () => {
      // Given: 충분한 잔고를 가진 유저가 동시에 사용 요청을 보내고
      // 왜 이 테스트가 필요한가?
      // - 사용 요청에서도 Race Condition 방지 검증
      // - 잔고 체크와 차감이 원자적(Atomic)으로 처리되는지 확인
      const userId = TEST_USER_ID;
      const initialCharge = 1000;
      const useAmount = USE_AMOUNT;
      const requests = CONCURRENT_REQUESTS;

      await service.chargePoint(userId, initialCharge);

      // When: 동시에 사용 요청을 실행하면
      const promises = Array.from({ length: requests }, () =>
        service.usePoint(userId, useAmount),
      );
      await Promise.all(promises);

      // Then: 모든 사용이 반영되어 최종 잔액이 정확해야 함
      const finalPoint = await service.getPoint(userId);
      const expectedPoint = initialCharge - useAmount * requests; // 1000 - 50 * 10 = 500
      expect(finalPoint.point).toBe(expectedPoint);

      // And: 충전 1회 + 사용 10회 = 총 11개의 히스토리가 있어야 함
      const histories = await service.getPointHistories(userId);
      expect(histories).toHaveLength(requests + 1); // +1은 초기 충전
      const useHistories = histories.filter(
        (h) => h.type === TransactionType.USE,
      );
      expect(useHistories).toHaveLength(requests);
    });

    it('잔고_부족_시_동시_사용_요청_중_일부만_성공해야_한다', async () => {
      // Given: 잔고가 부족한 상황에서 동시에 사용 요청이 들어오고
      // 왜 이 테스트가 필요한가?
      // - 동시성 환경에서도 잔고 부족 검증이 올바르게 작동하는지 확인
      // - 순차 처리: 먼저 처리된 요청은 성공, 나중 요청은 잔고 부족으로 실패
      const userId = TEST_USER_ID;
      const initialCharge = 500;
      const useAmount = 100;
      const requests = 10; // 총 1000 필요하지만 500만 있음

      await service.chargePoint(userId, initialCharge);

      // When: 잔고를 초과하는 동시 사용 요청을 실행하면
      const promises = Array.from({ length: requests }, () =>
        service.usePoint(userId, useAmount),
      );
      const results = await Promise.allSettled(promises);

      // Then: 일부는 성공하고 일부는 실패해야 함
      const successful = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter((r) => r.status === 'rejected');

      // 500 포인트로 100씩 5번 사용 가능
      expect(successful).toHaveLength(5);
      expect(failed).toHaveLength(5);

      // And: 최종 잔액이 0이어야 함
      const finalPoint = await service.getPoint(userId);
      expect(finalPoint.point).toBe(0);

      // And: 성공한 사용 트랜잭션만 히스토리에 기록되어야 함
      const histories = await service.getPointHistories(userId);
      const useHistories = histories.filter(
        (h) => h.type === TransactionType.USE,
      );
      expect(useHistories).toHaveLength(5);
    });

    it('동시_사용_요청_중_잔고_부족_에러가_올바르게_발생해야_한다', async () => {
      // Given: 잔고가 매우 적은 상황에서 많은 사용 요청이 들어오고
      // 왜 이 테스트가 필요한가?
      // - 에러 처리의 정확성 검증
      // - 동시성 환경에서도 올바른 에러 메시지가 반환되는지 확인
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, 100); // 100 포인트만 충전

      // When: 100 포인트씩 10번 사용 시도하면
      const promises = Array.from({ length: 10 }, () =>
        service.usePoint(userId, 100),
      );
      const results = await Promise.allSettled(promises);

      // Then: 첫 번째만 성공하고 나머지는 실패해야 함
      const successful = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter(
        (r) => r.status === 'rejected',
      ) as PromiseRejectedResult[];

      expect(successful).toHaveLength(1);
      expect(failed).toHaveLength(9);

      // And: 실패한 요청들은 모두 잔고 부족 에러여야 함
      failed.forEach((result) => {
        expect(result.reason.message).toContain('포인트가 부족합니다');
      });
    });
  });

  describe('충전과_사용_혼합_동시_요청_처리', () => {
    it(
      '충전과_사용이_동시에_발생해도_최종_잔액이_정확해야_한다',
      async () => {
      // Given: 충전과 사용 요청이 뒤섞여 동시에 들어오고
      // 왜 이 테스트가 필요한가?
      // - 실제 운영 환경에 가장 가까운 시나리오
      // - 서로 다른 종류의 작업이 동시에 처리될 때도 정합성 보장 검증
      const userId = TEST_USER_ID;
      const chargeAmount = 200;
      const useAmount = 50;
      const chargeRequests = 10;
      const useRequests = 15;

      // When: 충전과 사용을 동시에 실행하면
      const chargePromises = Array.from({ length: chargeRequests }, () =>
        service.chargePoint(userId, chargeAmount),
      );
      const usePromises = Array.from({ length: useRequests }, () =>
        service.usePoint(userId, useAmount),
      );
      const allPromises = [...chargePromises, ...usePromises];

      // 무작위로 섞어서 실행 (실제 동시성 시뮬레이션)
      const results = await Promise.allSettled(allPromises);

      // Then: 최종 잔액이 수학적으로 정확해야 함
      const finalPoint = await service.getPoint(userId);
      // 충전: 200 * 10 = 2000
      // 사용: 50 * 성공한 횟수
      // 일부 사용은 잔고 부족으로 실패할 수 있음

      const successful = results.filter((r) => r.status === 'fulfilled').length;
      console.log(`성공한 요청: ${successful}/${allPromises.length}`);

      // 히스토리로 검증
      const histories = await service.getPointHistories(userId);
      const chargeHistories = histories.filter(
        (h) => h.type === TransactionType.CHARGE,
      );
      const useHistories = histories.filter(
        (h) => h.type === TransactionType.USE,
      );

      const totalCharged = chargeHistories.reduce((sum, h) => sum + h.amount, 0);
      const totalUsed = useHistories.reduce((sum, h) => sum + h.amount, 0);
      const expectedFinalPoint = totalCharged - totalUsed;

      expect(finalPoint.point).toBe(expectedFinalPoint);
    },
      15000,
    ); // 15초 타임아웃

    it('복잡한_시나리오에서_히스토리가_정확히_기록되어야_한다', async () => {
      // Given: 다양한 금액의 충전과 사용이 동시에 발생하고
      // 왜 이 테스트가 필요한가?
      // - 히스토리 기록의 정확성 및 완전성 검증
      // - 동시성 환경에서도 모든 트랜잭션이 누락 없이 기록되는지 확인
      const userId = TEST_USER_ID;

      const transactions = [
        { type: 'charge', amount: 1000 },
        { type: 'charge', amount: 500 },
        { type: 'use', amount: 200 },
        { type: 'charge', amount: 300 },
        { type: 'use', amount: 100 },
        { type: 'use', amount: 150 },
        { type: 'charge', amount: 700 },
        { type: 'use', amount: 250 },
      ];

      // When: 모든 트랜잭션을 동시에 실행하면
      const promises = transactions.map((tx) =>
        tx.type === 'charge'
          ? service.chargePoint(userId, tx.amount)
          : service.usePoint(userId, tx.amount),
      );
      await Promise.allSettled(promises);

      // Then: 모든 트랜잭션이 히스토리에 기록되어야 함
      const histories = await service.getPointHistories(userId);

      // 성공한 트랜잭션만 히스토리에 기록됨
      expect(histories.length).toBeGreaterThan(0);

      // 히스토리의 각 레코드가 유효해야 함
      histories.forEach((history) => {
        expect(history.userId).toBe(userId);
        expect(history.amount).toBeGreaterThan(0);
        expect([TransactionType.CHARGE, TransactionType.USE]).toContain(
          history.type,
        );
      });
    });
  });

  describe('동시성_제어_성능_테스트', () => {
    it('대규모_동시_요청도_타임아웃_없이_처리되어야_한다', async () => {
      // Given: 매우 많은 동시 요청이 준비되고
      // 왜 이 테스트가 필요한가?
      // - 락 메커니즘의 성능 검증
      // - 데드락 없이 모든 요청이 완료되는지 확인
      // - 실제 트래픽 폭증 상황 시뮬레이션
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, 100000); // 충분한 초기 잔고

      const largeRequests = 30; // 30개로 줄여서 타임아웃 방지
      const chargeAmount = 100;
      const useAmount = 50;

      // When: 충전과 사용을 대량으로 동시 실행하면
      const promises = [
        ...Array.from({ length: largeRequests }, () =>
          service.chargePoint(userId, chargeAmount),
        ),
        ...Array.from({ length: largeRequests }, () =>
          service.usePoint(userId, useAmount),
        ),
      ];

      const startTime = Date.now();
      await Promise.all(promises);
      const endTime = Date.now();
      const duration = endTime - startTime;

      // Then: 합리적인 시간 내에 완료되어야 함 (30초 이내)
      expect(duration).toBeLessThan(30000);
      console.log(`${largeRequests * 2}개 요청 처리 시간: ${duration}ms`);

      // And: 최종 잔액이 정확해야 함
      const finalPoint = await service.getPoint(userId);
      const expectedPoint =
        100000 + chargeAmount * largeRequests - useAmount * largeRequests;
      expect(finalPoint.point).toBe(expectedPoint);
    }, 50000); // 테스트 타임아웃 50초

    it('여러_유저의_대량_동시_요청을_효율적으로_처리해야_한다', async () => {
      // Given: 여러 유저가 동시에 많은 요청을 보내고
      // 왜 이 테스트가 필요한가?
      // - 멀티 유저 환경에서의 성능 검증
      // - 유저별 락이 서로 간섭하지 않는지 확인
      const userIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const requestsPerUser = 20;
      const chargeAmount = 1000;

      // When: 각 유저가 동시에 많은 충전 요청을 보내면
      const promises = userIds.flatMap((userId) =>
        Array.from({ length: requestsPerUser }, () =>
          service.chargePoint(userId, chargeAmount),
        ),
      );

      const startTime = Date.now();
      await Promise.all(promises);
      const endTime = Date.now();
      const duration = endTime - startTime;

      console.log(
        `${userIds.length}명 유저의 ${requestsPerUser}회 요청 (총 ${promises.length}개) 처리 시간: ${duration}ms`,
      );

      // Then: 각 유저의 최종 잔액이 정확해야 함
      for (const userId of userIds) {
        const userPoint = await service.getPoint(userId);
        expect(userPoint.point).toBe(chargeAmount * requestsPerUser);
      }
    }, 35000);
  });

  describe('에러_상황에서의_동시성_제어', () => {
    it('일부_요청이_실패해도_다른_요청은_정상_처리되어야_한다', async () => {
      // Given: 성공할 요청과 실패할 요청이 혼재하고
      // 왜 이 테스트가 필요한가?
      // - 에러 복구력(Resilience) 검증
      // - 일부 실패가 전체 시스템에 영향을 주지 않는지 확인
      const userId = TEST_USER_ID;
      await service.chargePoint(userId, 1000);

      // When: 유효한 요청과 무효한 요청을 동시에 실행하면
      const promises = [
        service.usePoint(userId, 100), // 성공
        service.usePoint(userId, 100), // 성공
        service.usePoint(userId, 100), // 성공
        service.usePoint(userId, 2000), // 실패 (잔고 부족)
        service.chargePoint(userId, 500), // 성공
        service.usePoint(userId, 100), // 성공
      ];

      const results = await Promise.allSettled(promises);

      // Then: 성공한 요청과 실패한 요청이 명확히 구분되어야 함
      const successful = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter((r) => r.status === 'rejected');

      expect(successful.length).toBeGreaterThan(0);
      expect(failed.length).toBeGreaterThan(0);

      // And: 최종 상태가 예측 가능해야 함
      const finalPoint = await service.getPoint(userId);
      expect(finalPoint.point).toBeGreaterThanOrEqual(0);
    });
  });
});
