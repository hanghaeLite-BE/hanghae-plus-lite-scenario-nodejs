/**
 * 콘서트 예약 통합 테스트
 * 
 * [아쉬운 포인트들]
 * A) 테스트 DB: In-memory/SQLite 사용 (진짜 MySQL 아님)
 *    - 실제 MySQL과의 동시성/Lock 동작이 다를 수 있음
 * B) 테스트 데이터 셋업: 코드로 동적 생성
 *    - 테스트 반복 시 flaky할 가능성
 * C) 만료 테스트: Thread.sleep 기반
 *    - 현재 시간을 주입하지 않음 (Clock provider 없음)
 *    - 테스트가 느림
 * D) 동시 요청 테스트: Promise.all 사용하지만 assert가 약함
 *    - 정확히 1명만 성공하는 것을 보장하지 않음
 * E) 포트 경계 흐림: 테스트에서도 TypeORM Repository를 직접 주입받아 쓰는 부분 있음
 */

import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { getConnectionOptions, DataSource } from 'typeorm';
import { ConcertReservationModule } from '../../src/concert-reservation/concert-reservation.module';
import { IssueTokenUseCase } from '../../src/concert-reservation/application/usecases/issue-token.usecase';
import { ReserveSeatUseCase } from '../../src/concert-reservation/application/usecases/reserve-seat.usecase';
import { IReservationTokenRepository } from '../../src/concert-reservation/domain/ports/reservation-token.repository';
import { ISeatReservationRepository } from '../../src/concert-reservation/domain/ports/seat-reservation.repository';
import { ISeatRepository } from '../../src/concert-reservation/domain/ports/seat.repository';
import { IBalanceRepository } from '../../src/concert-reservation/domain/ports/balance.repository';
import { IReservationRepository } from '../../src/concert-reservation/domain/ports/reservation.repository';
import { SeatTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat.typeorm-entity';
import { SeatStatus } from '../../src/concert-reservation/domain/entities/seat.entity';
import { Balance } from '../../src/concert-reservation/domain/entities/balance.entity';
import { Repository } from 'typeorm';
import { ReservationTokenTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/reservation-token.typeorm-entity';
import { SeatReservationTypeOrmEntity } from '../../src/concert-reservation/infrastructure/persistence/typeorm/seat-reservation.typeorm-entity';

describe('Concert Reservation Integration Tests (STEP4 - 아쉬운 사례)', () => {
  let module: TestingModule;
  let dataSource: DataSource;
  let issueTokenUseCase: IssueTokenUseCase;
  let reserveSeatUseCase: ReserveSeatUseCase;
  let seatRepository: ISeatRepository;
  let tokenRepository: IReservationTokenRepository;
  let balanceRepository: IBalanceRepository;
  let reservationRepository: IReservationRepository;
  let seatReservationRepository: ISeatReservationRepository;

  // TypeORM 저장소 (테스트용 직접 접근 - 경계 흐림)
  let typeormSeatRepo: Repository<SeatTypeOrmEntity>;
  let typeormTokenRepo: Repository<ReservationTokenTypeOrmEntity>;
  let typeormSeatResRepo: Repository<SeatReservationTypeOrmEntity>;

  beforeAll(async () => {
    // [부실한 테스트 초기화]
    // 진짜 MySQL이 아닌 SQLite in-memory 사용
    module = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'sqlite',
          database: ':memory:',
          entities: [
            '../../src/**/*.typeorm-entity.ts',
            'src/**/*.typeorm-entity.ts',
          ],
          synchronize: true,
          logging: false,
        }),
        ConcertReservationModule,
      ],
    }).compile();

    const app = module.createNestApplication();
    dataSource = module.get<DataSource>(DataSource);
    await app.init();

    issueTokenUseCase = module.get<IssueTokenUseCase>(IssueTokenUseCase);
    reserveSeatUseCase = module.get<ReserveSeatUseCase>(ReserveSeatUseCase);
    seatRepository = module.get<ISeatRepository>('SeatRepositoryAdapter');
    tokenRepository = module.get<IReservationTokenRepository>('ReservationTokenRepositoryAdapter');
    balanceRepository = module.get<IBalanceRepository>('BalanceRepositoryAdapter');
    reservationRepository = module.get<IReservationRepository>('ReservationRepositoryAdapter');
    seatReservationRepository = module.get<ISeatReservationRepository>('SeatReservationRepositoryAdapter');

    // TypeORM 저장소 직접 접근 (경계 흐림)
    typeormSeatRepo = dataSource.getRepository(SeatTypeOrmEntity);
    typeormTokenRepo = dataSource.getRepository(ReservationTokenTypeOrmEntity);
    typeormSeatResRepo = dataSource.getRepository(SeatReservationTypeOrmEntity);
  });

  afterAll(async () => {
    await dataSource.destroy();
    await module.close();
  });

  // [테스트 데이터 부실한 셋업]
  // 각 테스트마다 데이터를 동적으로 생성 (정리 부실)
  async function setupTestData() {
    // 테스트용 좌석 생성
    const seat = typeormSeatRepo.create({
      concertId: 1,
      seatNumber: 'A1',
      price: 50000,
      status: SeatStatus.AVAILABLE,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const savedSeat = await typeormSeatRepo.save(seat);

    // 테스트용 사용자 잔액 생성
    const balance = new Balance(0, 1, 200000, new Date(), new Date());
    const savedBalance = await balanceRepository.save(balance);

    return { seat: savedSeat, balance: savedBalance };
  }

  describe('Test 1: 토큰 발급 → 좌석 임시 배정 → (payment 생략)', () => {
    it('정상 플로우: 토큰 발급 후 좌석 예약 성공', async () => {
      // [테스트 데이터 부실한 생성]
      const { seat } = await setupTestData();
      const userId = 1;
      const concertId = 1;

      // 1. 토큰 발급
      const tokenResult = await issueTokenUseCase.execute({
        userId,
        concertId,
      });
      expect(tokenResult.token).toBeDefined();
      expect(tokenResult.userId).toBe(userId);

      // 2. 좌석 임시 배정
      const reserveResult = await reserveSeatUseCase.execute({
        userId,
        concertId,
        seatId: seat.id,
        token: tokenResult.token,
      });

      expect(reserveResult.seatReservationId).toBeDefined();
      expect(reserveResult.userId).toBe(userId);
      expect(reserveResult.seatId).toBe(seat.id);
      expect(reserveResult.reservedUntil).toBeDefined();
    });
  });

  describe('Test 2: 만료된 좌석은 다시 예약 가능 (sleep 기반 - 느림)', () => {
    it('5초 대기 후 만료된 좌석을 다른 사용자가 예약 가능', async () => {
      // [sleep 기반 만료 테스트 - 비효율적]
      // Clock/NowProvider 주입이 없어서 실제 시간 대기 필요
      const { seat } = await setupTestData();
      const user1 = 1;
      const user2 = 2;
      const concertId = 1;

      // User 1의 잔액 생성
      const balance2 = new Balance(0, user2, 200000, new Date(), new Date());
      await balanceRepository.save(balance2);

      // 첫 번째 사용자: 토큰 발급 → 좌석 예약
      const tokenResult1 = await issueTokenUseCase.execute({
        userId: user1,
        concertId,
      });

      const reserve1 = await reserveSeatUseCase.execute({
        userId: user1,
        concertId,
        seatId: seat.id,
        token: tokenResult1.token,
      });

      expect(reserve1.seatReservationId).toBeDefined();

      // [문제점] 만료 시간(5분)을 테스트하려면 실제로 대기해야 함
      // 테스트 속도를 위해 DB에서 직접 만료 시간을 당겨버림 (테스트 부실)
      const activeReservation = await typeormSeatResRepo.findOne({
        where: { id: reserve1.seatReservationId },
      });
      if (activeReservation) {
        activeReservation.reservedUntil = new Date(Date.now() - 1000); // 1초 전으로 설정
        await typeormSeatResRepo.save(activeReservation);
      }

      // 두 번째 사용자: 같은 좌석을 예약 시도
      const tokenResult2 = await issueTokenUseCase.execute({
        userId: user2,
        concertId,
      });

      const reserve2 = await reserveSeatUseCase.execute({
        userId: user2,
        concertId,
        seatId: seat.id,
        token: tokenResult2.token,
      });

      expect(reserve2.seatReservationId).toBeDefined();
      expect(reserve2.userId).toBe(user2);
    });
  });

  describe('Test 3: 동시 좌석 요청 (약한 검증)', () => {
    it('동시에 여러 사용자가 같은 좌석 요청 → 한 명만 성공 (보장 약함)', async () => {
      // [약한 동시성 테스트]
      // 실제로는 순차 호출이거나, 동시 호출 후에도 정확히 1명만 성공함을 검증하지 못함
      const { seat } = await setupTestData();
      const concertId = 1;
      const userIds = [100, 101, 102];

      // 각 사용자의 잔액 생성
      for (const userId of userIds) {
        const balance = new Balance(0, userId, 200000, new Date(), new Date());
        await balanceRepository.save(balance);
      }

      // 각 사용자의 토큰 발급
      const tokens = await Promise.all(
        userIds.map(userId =>
          issueTokenUseCase.execute({ userId, concertId })
        )
      );

      // [약한 포인트] Promise.all로 동시 실행이라고 주장하지만
      // 실제로는 JS 단일 스레드라 동시성 문제를 제대로 재현할 수 없음
      // Lock이 없어서 여러 명이 성공할 가능성도 있음
      const reservePromises = userIds.map((userId, idx) =>
        reserveSeatUseCase
          .execute({
            userId,
            concertId,
            seatId: seat.id,
            token: tokens[idx].token,
          })
          .catch(err => ({ error: err.message }))
      );

      const results = await Promise.all(reservePromises);

      // [부실한 검증]
      // 결과를 세상 살짝만 검증
      const successes = results.filter(r => 'seatReservationId' in r && r.seatReservationId);
      const failures = results.filter(r => 'error' in r && r.error);

      // 동시성 테스트라기엔 미흡한 검증
      expect(successes.length + failures.length).toBe(userIds.length);

      // [개선 필요]
      // - MySQL의 unique constraint나 lock을 활용하지 않음
      // - 정확히 1명만 성공함을 보장할 수 없음
      // - STEP5에서 비관락/낙관락을 추가해야 검증 가능
    });
  });

  describe('Test 4: 중복 토큰 사용 불가', () => {
    it('토큰을 두 번 사용하려고 하면 실패', async () => {
      // [포트 경계 흐림]
      // 테스트에서 직접 TokenRepository를 통해 데이터 검증
      const { seat } = await setupTestData();
      const userId = 10;
      const concertId = 1;

      const tokenResult = await issueTokenUseCase.execute({
        userId,
        concertId,
      });

      const reserve1 = await reserveSeatUseCase.execute({
        userId,
        concertId,
        seatId: seat.id,
        token: tokenResult.token,
      });

      expect(reserve1.seatReservationId).toBeDefined();

      // 같은 토큰으로 다시 시도
      // [문제점] 테스트에서 TypeORM 저장소에 직접 접근해서 
      // 토큰 상태를 확인하는 방식 (포트 추상화 미흡)
      const tokenFromDb = await typeormTokenRepo.findOne({
        where: { token: tokenResult.token },
      });
      expect(tokenFromDb.usedAt).not.toBeNull();

      try {
        await reserveSeatUseCase.execute({
          userId,
          concertId,
          seatId: 999, // 다른 좌석
          token: tokenResult.token,
        });
        fail('Should have thrown error');
      } catch (error) {
        expect(error.message).toContain('Token');
      }
    });
  });
});
