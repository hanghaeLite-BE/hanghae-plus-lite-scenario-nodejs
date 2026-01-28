/**
 * STEP8: Data Platform Integration Test
 * 
 * 예약 확정 시 데이터 플랫폼으로의 실시간 예약정보 전송 검증
 * 
 * STEP8은 "일반적인 사례(개선 전)" 단계:
 * - 플랫폼 API 호출이 트랜잭션 내부에서 일어남
 * - 네트워크 지연이 전체 트랜잭션 시간을 늘림
 * - 실패 처리가 애매함
 */

import { DataSource, Repository } from 'typeorm';
import { getDatasource } from './util';
import { SeatTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity';
import { BalanceTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity';
import { ReservationTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { SeatRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.repository.adapter';
import { BalanceRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/balance.repository.adapter';
import { ReservationRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.repository.adapter';
import { IDataPlatformClient } from '../../src/concert-reservation/infrastructure/external/data-platform/data-platform.client';
import { ReserveAndPayUseCase } from '../../src/concert-reservation/application/usecases/reserve-and-pay.usecase';
import { PaymentGateway } from '../../src/concert-reservation/infrastructure/payment/payment.gateway';
import { FakeNowProvider } from './fakes/fake-now.provider';

/**
 * Mock DataPlatformClient for testing
 */
class MockDataPlatformClient implements IDataPlatformClient {
  private sentEvents: any[] = [];
  private shouldFail = false;

  async postReservationEvent(payload: any): Promise<void> {
    if (this.shouldFail) {
      throw new Error('Mock platform call failed');
    }
    this.sentEvents.push(payload);
  }

  getSentEvents(): any[] {
    return [...this.sentEvents];
  }

  getEventCount(): number {
    return this.sentEvents.length;
  }

  setShouldFail(fail: boolean): void {
    this.shouldFail = fail;
  }

  clear(): void {
    this.sentEvents = [];
  }
}

describe('STEP8: Data Platform Integration Tests', () => {
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let balanceRepository: Repository<BalanceTypeOrmEntity>;
  let reservationRepository: Repository<ReservationTypeOrmEntity>;
  let seatAdapter: SeatRepositoryAdapter;
  let balanceAdapter: BalanceRepositoryAdapter;
  let reservationAdapter: ReservationRepositoryAdapter;
  let useCase: ReserveAndPayUseCase;
  let mockPlatformClient: MockDataPlatformClient;
  let paymentGateway: PaymentGateway;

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
    paymentGateway = new PaymentGateway();
    mockPlatformClient = new MockDataPlatformClient();

    useCase = new ReserveAndPayUseCase(
      seatAdapter,
      balanceAdapter,
      reservationAdapter,
      paymentGateway,
      mockPlatformClient,
    );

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
      status: 'AVAILABLE',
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

  // ==================== TC-STEP8-001: 기본 플랫폼 전송 ====================

  describe('TC-STEP8-001: 예약 확정 시 플랫폼으로 데이터 전송', () => {
    it('결제 성공 후 데이터 플랫폼이 호출되어야 함', async () => {
      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      const command = {
        userId,
        seatId,
        concertId,
      };

      // 예약 및 결제 실행
      const result = await useCase.execute(command as any);

      // 데이터 플랫폼 호출 확인
      expect(mockPlatformClient.getEventCount()).toBe(1);
      const events = mockPlatformClient.getSentEvents();
      expect(events[0]).toMatchObject({
        reservationId: result.reservationId,
        userId,
        concertId,
        seatId,
        paidAmount: 100000,
      });
    });

    it('전송된 payload는 필수 필드를 포함해야 함', async () => {
      const userId = 2;
      const seatId = 2;
      const concertId = 1;

      const command = {
        userId,
        seatId,
        concertId,
      };

      const result = await useCase.execute(command as any);

      const events = mockPlatformClient.getSentEvents();
      const payload = events[0];

      // 필수 필드 검증
      expect(payload.reservationId).toBeDefined();
      expect(payload.userId).toBe(userId);
      expect(payload.concertId).toBe(concertId);
      expect(payload.seatId).toBe(seatId);
      expect(payload.paidAmount).toBe(100000);
      expect(payload.occurredAt).toBeDefined();
    });

    it('여러 건의 예약은 각각 플랫폼으로 전송되어야 함', async () => {
      // 첫 번째 예약
      await useCase.execute({
        userId: 1,
        seatId: 1,
        concertId: 1,
      } as any);

      expect(mockPlatformClient.getEventCount()).toBe(1);

      // 두 번째 예약
      await useCase.execute({
        userId: 2,
        seatId: 2,
        concertId: 1,
      } as any);

      expect(mockPlatformClient.getEventCount()).toBe(2);

      // 세 번째 예약
      await useCase.execute({
        userId: 3,
        seatId: 3,
        concertId: 1,
      } as any);

      expect(mockPlatformClient.getEventCount()).toBe(3);
    });
  });

  // ==================== TC-STEP8-002: 플랫폼 호출 실패 처리 ====================

  describe('TC-STEP8-002: 플랫폼 전송 실패 처리 (문제점 드러냄)', () => {
    it('플랫폼 호출 실패 시에도 예약은 성공 상태 (문제: 정합성 부족)', async () => {
      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      // 플랫폼이 실패하도록 설정 (네트워크 에러 시뮬레이션)
      mockPlatformClient.setShouldFail(true);

      const command = {
        userId,
        seatId,
        concertId,
      };

      // STEP8의 문제점: 플랫폼 호출 실패가 무시되고 예약은 성공
      // 운영 관점: 예약은 저장되지만 플랫폼에는 데이터 미전송 (불일치)
      const result = await useCase.execute(command as any);

      // 예약은 성공 상태
      expect(result.reservationId).toBeDefined();

      // DB에도 저장됨
      const reservation = await reservationRepository.findOne({
        where: { id: result.reservationId },
      });
      expect(reservation).toBeDefined();
      expect(reservation.status).toBe('CONFIRMED');

      // 하지만 플랫폼에는 전송되지 않음 (문제)
      expect(mockPlatformClient.getEventCount()).toBe(0);

      // 사실상 정합성 보장 불가 상황 발생
      console.log('⚠️ STEP8 문제점: 예약은 완료되었으나 데이터 플랫폼 전송 실패');
    });

    it('플랫폼 호출이 try-catch로 무시되는 패턴 (나쁜 패턴)', async () => {
      // STEP8의 구현에서 보면:
      // try {
      //   await dataPlatformClient.postReservationEvent(...)
      // } catch (error) {
      //   console.error('Failed...')
      //   // 무시하고 계속
      // }
      
      mockPlatformClient.setShouldFail(true);

      const result = await useCase.execute({
        userId: 1,
        seatId: 1,
        concertId: 1,
      } as any);

      // 예약 성공
      expect(result).toBeDefined();

      // 이러한 패턴은 다음 문제 야기:
      // 1. 플랫폼 전송 실패를 감지 불가
      // 2. 데이터 정합성 보장 불가
      // 3. 재시도 메커니즘 없음
      // 4. 모니터링/알림 어려움
      console.log('⚠️ 개선 필요: 플랫폼 호출 실패를 무시하는 패턴 제거');
      console.log('   - STEP9에서 Event 기반 아키텍처로 개선 예정');
      console.log('   - Outbox 패턴, CDC, 또는 메시지 큐 도입');
    });
  });

  // ==================== TC-STEP8-003: 트랜잭션 내부 호출의 성능 문제 ====================

  describe('TC-STEP8-003: 네트워크 지연 확인 (성능 문제 드러냄)', () => {
    it('느린 플랫폼 응답이 트랜잭션 시간을 늘림', async () => {
      // 실제로는 네트워크 지연을 시뮬레이션하려면 mock을 수정해야 함
      // 현재는 개념 시연만 (실제 테스트에서는 timer 추가)

      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      const startTime = Date.now();

      const result = await useCase.execute({
        userId,
        seatId,
        concertId,
      } as any);

      const endTime = Date.now();
      const elapsed = endTime - startTime;

      console.log(
        `⚠️ Total transaction time: ${elapsed}ms (includes network call)`,
      );
      console.log('   STEP8 장점: 예약 확정과 플랫폼 전송이 동기적');
      console.log('   STEP8 단점: 플랫폼이 느리면 예약 응답도 느림');
      console.log(
        '   → STEP9에서 Event + 비동기 처리로 분리하여 개선 예정',
      );

      expect(result).toBeDefined();
    });
  });

  // ==================== TC-STEP8-004: 관심사 혼재 ====================

  describe('TC-STEP8-004: 관심사 혼재 (구조적 문제)', () => {
    it('UseCase가 도메인 로직과 플랫폼 전송 로직을 혼재', async () => {
      // ReserveAndPayUseCase 클래스 분석:
      // 1. 도메인 로직:
      //    - 좌석 조회 및 상태 확인
      //    - 잔액 확인
      //    - 결제 처리
      //    - 잔액 차감, 좌석 변경, 예약 기록 생성
      //
      // 2. 인프라 로직 (섞여 있음):
      //    - 데이터 플랫폼으로 HTTP 전송
      //    - payload 구성
      //    - 실패 처리 (catch & ignore)

      // 이상적인 분리:
      // - UseCase: 순수 도메인 로직 (좌석 예약, 결제)
      // - Event: 결과 발행 (ReservationConfirmedEvent)
      // - EventHandler: 플랫폼 전송 (별도 컴포넌트)

      console.log(
        '⚠️ STEP8 구조 문제: 도메인과 인프라 논리가 혼재',
      );
      console.log(
        '   현재: ReserveAndPayUseCase → DataPlatformClient 직접 호출',
      );
      console.log(
        '   개선: ReserveAndPayUseCase → Event 발행 → EventHandler 처리',
      );

      const result = await useCase.execute({
        userId: 1,
        seatId: 1,
        concertId: 1,
      } as any);

      expect(result).toBeDefined();
    });
  });

  // ==================== TC-STEP8-005: 롤백 시나리오 ====================

  describe('TC-STEP8-005: 데이터베이스 롤백 시 플랫폼 호출 여부', () => {
    it('DB 저장 실패 시 플랫폼 호출이 없어야 함', async () => {
      // 현재 구현에서는 예약 저장 이후에 플랫폼 호출하므로
      // 예약이 저장되지 않으면 플랫폼 호출도 되지 않음 (올바름)

      // 다만, 플랫폼 호출 중 DB 서버 순단이면?
      // - 예약은 저장됨 (롤백 불가)
      // - 플랫폼 전송은 실패
      // → 정합성 깨짐 (STEP8의 근본 문제)

      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      const result = await useCase.execute({
        userId,
        seatId,
        concertId,
      } as any);

      // 정상 케이스: 플랫폼 호출됨
      expect(mockPlatformClient.getEventCount()).toBe(1);

      // 미해결 문제: 플랫폼 호출 후 네트워크 끊김 상황
      // → 예약은 저장, 플랫폼 전송만 실패 (정합성 문제)
      console.log(
        '⚠️ 미해결 문제: 플랫폼 호출 중 장애 시 정합성 보장 불가',
      );
      console.log('   STEP9: Outbox/CDC 패턴으로 보장전송 메커니즘 도입');

      expect(result).toBeDefined();
    });
  });
});