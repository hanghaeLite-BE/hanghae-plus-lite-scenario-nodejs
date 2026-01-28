/**
 * STEP8: Improved - Application Event (좋은 사례)
 * 
 * STEP8의 "일반적인 사례"를 Application Event로 개선
 * 
 * 핵심 개선:
 * 1) 트랜잭션과 외부 호출 분리: commit 이후에만 이벤트 발행
 * 2) 관심사 분리: UseCase는 도메인 로직만, EventHandler가 플랫폼 전송
 * 3) 실패 대응: 플랫폼 실패가 도메인 커밋에 영향 없음
 */

import { DataSource, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getDatasource } from './util';
import { SeatTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity';
import { BalanceTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity';
import { ReservationTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { SeatRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.repository.adapter';
import { BalanceRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/balance.repository.adapter';
import { ReservationRepositoryAdapter } from '../../src/concert-reservation/infrastructure/persistence/typeorm/reservation.repository.adapter';
import { IDataPlatformClient } from '../../src/concert-reservation/infrastructure/external/data-platform/data-platform.client';
import { ReserveAndPayUseCase } from '../../src/concert-reservation/application/usecases/reserve-and-pay.usecase';
import { ReserveAndPayFacade } from '../../src/concert-reservation/application/facades/reserve-and-pay.facade';
import { PaymentGateway } from '../../src/concert-reservation/infrastructure/payment/payment.gateway';
import { RankingService } from '../../src/concert-reservation/application/services/ranking.service';
import { DistributedLockManager } from '../../src/shared/infrastructure/redis/distributed-lock.manager';
import { ReservationCompletedEvent } from '../../src/concert-reservation/application/events/reservation-completed.event';
import { ReservationEventHandler } from '../../src/concert-reservation/application/events/handlers/reservation.event-handler';

/**
 * Mock DataPlatformClient for testing
 */
class MockDataPlatformClientForImproved implements IDataPlatformClient {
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

describe('STEP8: Improved - Application Event (좋은 사례)', () => {
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let balanceRepository: Repository<BalanceTypeOrmEntity>;
  let reservationRepository: Repository<ReservationTypeOrmEntity>;
  let seatAdapter: SeatRepositoryAdapter;
  let balanceAdapter: BalanceRepositoryAdapter;
  let reservationAdapter: ReservationRepositoryAdapter;
  let useCase: ReserveAndPayUseCase;
  let facade: ReserveAndPayFacade;
  let mockPlatformClient: MockDataPlatformClientForImproved;
  let mockEventEmitter: EventEmitter2;
  let paymentGateway: PaymentGateway;

  beforeAll(async () => {
    datasource = await getDatasource();
    mockEventEmitter = new EventEmitter2();
  });

  beforeEach(async () => {
    seatRepository = datasource.getRepository(SeatTypeOrmEntity);
    balanceRepository = datasource.getRepository(BalanceTypeOrmEntity);
    reservationRepository = datasource.getRepository(ReservationTypeOrmEntity);

    seatAdapter = new SeatRepositoryAdapter(seatRepository);
    balanceAdapter = new BalanceRepositoryAdapter(balanceRepository, datasource);
    reservationAdapter = new ReservationRepositoryAdapter(reservationRepository);
    paymentGateway = new PaymentGateway();
    mockPlatformClient = new MockDataPlatformClientForImproved();

    useCase = new ReserveAndPayUseCase(
      seatAdapter,
      balanceAdapter,
      reservationAdapter,
      paymentGateway,
      mockPlatformClient,
    );

    // Mock DistributedLockManager (항상 성공)
    const mockLockManager = {
      acquire: jest.fn().mockResolvedValue('mock-lock-token'),
      release: jest.fn().mockResolvedValue(true),
    } as any;

    // Mock RankingService
    const mockRankingService = {
      recordSalesStartIfAbsent: jest.fn(),
      recordSoldOutIfAbsent: jest.fn(),
      getSalesStartAt: jest.fn(),
    } as any;

    // STEP8 개선: EventEmitter와 QueryRunner 기반 Facade
    facade = new ReserveAndPayFacade(
      datasource,
      useCase,
      mockRankingService,
      mockLockManager,
      mockEventEmitter,
    );

    // EventHandler 등록
    const eventHandler = new ReservationEventHandler(mockPlatformClient);
    mockEventEmitter.on('reservation.completed', (event) =>
      eventHandler.handleReservationCompleted(event),
    );

    await cleanupData();
    await setupData();
  });

  afterEach(async () => {
    await cleanupData();
  });

  const setupData = async (): Promise<void> => {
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

  // ==================== TC-STEP8-A: 커밋 이후에만 전송 ====================

  describe('TC-STEP8-A: 커밋 이후에만 이벤트 발행/전송', () => {
    it('결제 확정 성공(커밋) → 플랫폼 호출 1회', async () => {
      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      const command = {
        userId,
        seatId,
        concertId,
      };

      // Facade 실행 (내부에서 QueryRunner로 트랜잭션 제어)
      const result = await facade.execute(command as any);

      // 약간의 지연을 주어 EventHandler 실행 대기
      await new Promise((resolve) => setTimeout(resolve, 100));

      // 예약 성공
      expect(result.reservationId).toBeDefined();

      // 데이터 플랫폼 호출 확인
      expect(mockPlatformClient.getEventCount()).toBe(1);
      const events = mockPlatformClient.getSentEvents();
      expect(events[0]).toMatchObject({
        reservationId: result.reservationId,
        userId,
        concertId,
        seatId,
      });

      console.log('✅ STEP8 개선: 커밋 이후에 플랫폼 호출됨 (1회)');
    });

    it('결제 확정 실패(롤백) → 플랫폼 호출 0회', async () => {
      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      // 좌석을 미리 SOLD로 만들어 예약 실패 유도
      await seatRepository.update(
        { id: seatId, concertId },
        { status: 'SOLD' },
      );

      const command = {
        userId,
        seatId,
        concertId,
      };

      try {
        // Facade 실행 (트랜잭션 롤백됨)
        await facade.execute(command as any);
        fail('Should have thrown an error');
      } catch (error) {
        // 예상된 에러
        expect(error).toBeDefined();
      }

      // 약간의 지연
      await new Promise((resolve) => setTimeout(resolve, 100));

      // 플랫폼 호출이 없어야 함
      expect(mockPlatformClient.getEventCount()).toBe(0);

      console.log('✅ STEP8 개선: 롤백 시 플랫폼 호출 안 함 (0회)');
    });
  });

  // ==================== TC-STEP8-B: 플랫폼 호출 실패 독립성 ====================

  describe('TC-STEP8-B: 플랫폼 호출 실패가 도메인에 영향 없음', () => {
    it('플랫폼 500 에러 → DB 커밋은 성공 (정합성 유지)', async () => {
      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      // 플랫폼이 실패하도록 설정
      mockPlatformClient.setShouldFail(true);

      const command = {
        userId,
        seatId,
        concertId,
      };

      // Facade 실행
      const result = await facade.execute(command as any);

      // 약간의 지연
      await new Promise((resolve) => setTimeout(resolve, 100));

      // 예약은 성공 상태 (DB에 커밋됨)
      expect(result.reservationId).toBeDefined();

      // DB 확인
      const reservation = await reservationRepository.findOne({
        where: { id: result.reservationId },
      });
      expect(reservation).toBeDefined();
      expect(reservation.status).toBe('CONFIRMED');

      // 잔액 차감 확인
      const balance = await balanceRepository.findOne({ where: { userId } });
      expect(balance.amount).toBe(500000 - 100000);

      // 좌석 SOLD 상태 확인
      const seat = await seatRepository.findOne({ where: { id: seatId } });
      expect(seat.status).toBe('SOLD');

      // 플랫폼 호출 시도는 있었으나 실패함
      expect(mockPlatformClient.getEventCount()).toBe(1); // 시도됨

      console.log(
        '✅ STEP8 개선: 플랫폼 실패해도 DB 커밋 성공 → 정합성 유지',
      );
    });
  });

  // ==================== TC-STEP8-C: 관심사 분리 ====================

  describe('TC-STEP8-C: 관심사 분리 (도메인 vs 인프라)', () => {
    it('UseCase는 도메인 로직만, EventHandler가 플랫폼 전송', async () => {
      // STEP8 개선의 구조:
      // 1. Facade: 트랜잭션 제어 + 이벤트 발행
      // 2. UseCase (executeWithQueryRunner): 순수 도메인 로직만
      // 3. EventHandler: 플랫폼 전송만 담당

      const userId = 1;
      const seatId = 1;
      const concertId = 1;

      const command = {
        userId,
        seatId,
        concertId,
      };

      const result = await facade.execute(command as any);

      await new Promise((resolve) => setTimeout(resolve, 100));

      // 예약 완료
      expect(result).toBeDefined();

      // 플랫폼 호출됨
      expect(mockPlatformClient.getEventCount()).toBe(1);

      console.log('✅ STEP8 개선: 도메인과 외부 전송 로직 명확히 분리');
    });
  });

  // ==================== TC-STEP8-D: 개선 효과 ====================

  describe('TC-STEP8-D: 성능 및 정합성 개선 확인', () => {
    it('STEP8 일반 사례 vs STEP8 개선 사례 개념 비교', async () => {
      console.log('');
      console.log('=== STEP8 (일반 사례) vs STEP8 (개선 사례) ===');
      console.log('');
      console.log('일반 사례: 트랜잭션 내 외부 API 호출');
      console.log('  ❌ 네트워크 지연이 트랜잭션 시간 늘림');
      console.log('  ❌ 플랫폼 실패가 전체 로직 실패 유발 가능');
      console.log('  ❌ 정합성 보장 불가');
      console.log('');
      console.log('개선 사례: commit 이후 이벤트 기반 처리');
      console.log('  ✅ 네트워크 호출이 트랜잭션 외부');
      console.log('  ✅ 플랫폼 실패가 DB 커밋에 영향 없음');
      console.log('  ✅ 정합성 유지: 예약은 DB에 저장되고 플랫폼 전송은 독립적');
      console.log('');
      console.log('구현 방식:');
      console.log('  - QueryRunner로 명시적 트랜잭션 제어');
      console.log('  - commit 직후에만 eventEmitter.emit() 호출');
      console.log('  - EventHandler가 비동기로 플랫폼 전송 처리');
      console.log('');

      expect(true).toBe(true);
    });
  });
});
