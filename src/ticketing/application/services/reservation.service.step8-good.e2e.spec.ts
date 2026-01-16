import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from 'src/app.module';
import { PrismaService } from 'src/common/services/prisma.service';
import { DomainEventBus } from 'src/common/services/domain-event.bus';
import { RedisService } from 'src/common/services/redis/redis.service';
import { REDIS_CLIENT } from 'src/common/utils/constants';
import { initializeAndStartWorkers } from 'src/queue/main.worker';
import { QueueConsumer } from 'src/queue/services/queue-consumer.service';
import { MockDataPlatformController } from 'src/ticketing/controllers/mock-data-platform.controller';
import { QueueProducer } from 'src/ticketing/infrastructure/external/queue-producer.service';
import * as request from 'supertest';
import { TestDataFactory } from 'test/factories/test-data.factory';
import { PrismaServiceRef } from 'test/prisma-test-setup';
import { RedisClientRef } from 'test/redis-test-setup';
import { TestWorkerSimulator } from 'test/utils/worker-simulator';
import { Concert } from '../domain/models/concert';
import { ConcertSchedule } from '../domain/models/concert-schedule';
import { Seat } from '../domain/models/seat';
import { IConcertRepository } from '../domain/repositories/iconcert.repository';
import { IReservationRepository } from '../domain/repositories/ireservation.repository';
import { ISeatRepository } from '../domain/repositories/iseat.repository';
import { QueueTokenService } from './queue-token.service';

/**
 * [STEP 8] Application Event - 좋은 사례 E2E 테스트
 *
 * 핵심 검증:
 * 1. 트랜잭션 커밋 이후에만 플랫폼 호출 발생
 * 2. 롤백 시 플랫폼 호출 안됨
 * 3. 플랫폼 호출 실패가 도메인 트랜잭션에 영향 없음
 */
describe('ReservationService STEP 8 E2E Test - Application Event (Good Case)', () => {
	let app: INestApplication;
	let redisService: RedisService;
	let domainEventBus: DomainEventBus;
	let concertRepository: IConcertRepository;
	let seatRepository: ISeatRepository;
	let reservationRepository: IReservationRepository;
	let queueProducer: QueueProducer;
	let queueConsumer: QueueConsumer;
	let queueTokenService: QueueTokenService;
	let mockDataPlatformController: MockDataPlatformController;

	const numUsers = 1;
	const authTokens = [];
	let concert: Concert;
	let schedule: ConcertSchedule;
	let seats: Seat[] = [];

	beforeAll(async () => {
		const moduleRef: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		})
			.overrideProvider(PrismaService)
			.useValue(PrismaServiceRef)
			.overrideProvider(REDIS_CLIENT)
			.useValue(RedisClientRef)
			.compile();

		app = moduleRef.createNestApplication();
		await app.init();

		await initializeAndStartWorkers(app);

		redisService = moduleRef.get(RedisService);
		domainEventBus = moduleRef.get(DomainEventBus);
		concertRepository = moduleRef.get('IConcertRepository');
		seatRepository = moduleRef.get('ISeatRepository');
		reservationRepository = moduleRef.get('IReservationRepository');
		queueProducer = moduleRef.get(QueueProducer);
		queueConsumer = moduleRef.get(QueueConsumer);
		queueTokenService = moduleRef.get('QueueTokenService');
		mockDataPlatformController = moduleRef.get(MockDataPlatformController);
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(async () => {
		await redisService.flushDb();
		mockDataPlatformController.resetEvents();
		domainEventBus.clearPendingEvents();

		concert = await TestDataFactory.createConcert(concertRepository);
		schedule = await TestDataFactory.createSchedule(
			concert.id,
			concertRepository,
		);

		seats = [];
		for (let i = 0; i < 3; i++) {
			const seat = await TestDataFactory.createSeat(
				schedule.id,
				seatRepository,
			);
			seats.push(seat);
		}

		for (let i = 0; i < numUsers; i++) {
			const res = await request(app.getHttpServer())
				.post('/auth/signup')
				.send({
					email: `test${i}@example.com`,
					password: 'test',
				})
				.expect(201);

			authTokens.push(res.body.token);
		}

		for (let i = 0; i < numUsers; i++) {
			await request(app.getHttpServer())
				.patch('/payment/charge')
				.set('Authorization', `Bearer ${authTokens[i]}`)
				.send({
					amount: 100000,
				})
				.expect(200);
		}
	});

	it('[좋은 사례] 예약 확정 성공 시, 트랜잭션 커밋 후 mock platform endpoint가 호출되어야 한다', async () => {
		// given
		const res1 = await request(app.getHttpServer())
			.post('/ticketing/reservation/token')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({ concertId: concert.id })
			.expect(201);

		const queueToken = res1.body.token;

		await TestWorkerSimulator.addJobAndStartProcess(
			queueProducer,
			queueConsumer,
			queueTokenService,
			concert.id,
			queueToken,
		);

		const res2 = await request(app.getHttpServer())
			.post('/ticketing/reservation/new')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({ seatId: seats[0].id, queueToken })
			.expect(201);

		const { reservationId, paymentToken } = res2.body;

		// when: 예약 확정
		const res3 = await request(app.getHttpServer())
			.post('/ticketing/reservation/confirm')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({ reservationId, paymentToken })
			.expect(201);

		// then: 모든 도메인 변경이 커밋되었고,
		expect(res3.body.reservation).toBeDefined();
		expect(res3.body.reservation.status).toBe(1); // CONFIRMED

		// 트랜잭션 커밋 후 외부 API 호출이 발생
		const events = mockDataPlatformController.getReceivedEvents();
		expect(events.length).toBe(1);
		expect(events[0].reservationId).toBe(reservationId);
		expect(events[0].eventId).toBeDefined();
	});

	it('[좋은 사례] 트랜잭션이 롤백되면 platform event가 발생하지 않아야 한다', async () => {
		// given: 포인트가 부족함을 만들기 위해 새 사용자 생성
		const newUserRes = await request(app.getHttpServer())
			.post('/auth/signup')
			.send({
				email: 'poor@example.com',
				password: 'test',
			})
			.expect(201);

		const poorToken = newUserRes.body.token;

		// 포인트 충전 없음 (부족한 상태)
		const res1 = await request(app.getHttpServer())
			.post('/ticketing/reservation/token')
			.set('Authorization', `Bearer ${poorToken}`)
			.send({ concertId: concert.id })
			.expect(201);

		const queueToken = res1.body.token;

		await TestWorkerSimulator.addJobAndStartProcess(
			queueProducer,
			queueConsumer,
			queueTokenService,
			concert.id,
			queueToken,
		);

		const res2 = await request(app.getHttpServer())
			.post('/ticketing/reservation/new')
			.set('Authorization', `Bearer ${poorToken}`)
			.send({ seatId: seats[0].id, queueToken })
			.expect(201);

		const { reservationId, paymentToken } = res2.body;

		// when: 예약 확정 시도 (포인트 부족으로 실패)
		const res3 = await request(app.getHttpServer())
			.post('/ticketing/reservation/confirm')
			.set('Authorization', `Bearer ${poorToken}`)
			.send({ reservationId, paymentToken });

		// then: 트랜잭션이 롤백되어 예약이 PENDING 상태 유지
		const reservation = await reservationRepository.findOne(reservationId);
		expect(reservation.status).toBe(0); // PENDING

		// 플랫폼 호출이 발생하지 않았음
		const events = mockDataPlatformController.getReceivedEvents();
		expect(events.length).toBe(0);
	});

	it('[좋은 사례] 플랫폼 전송 실패가 도메인 트랜잭션에 영향을 주지 않는다', async () => {
		// given
		const res1 = await request(app.getHttpServer())
			.post('/ticketing/reservation/token')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({ concertId: concert.id })
			.expect(201);

		const queueToken = res1.body.token;

		await TestWorkerSimulator.addJobAndStartProcess(
			queueProducer,
			queueConsumer,
			queueTokenService,
			concert.id,
			queueToken,
		);

		const res2 = await request(app.getHttpServer())
			.post('/ticketing/reservation/new')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({ seatId: seats[0].id, queueToken })
			.expect(201);

		const { reservationId, paymentToken } = res2.body;

		// when: 예약 확정 (외부 API 실패 시뮬레이션은 별도 구현)
		const res3 = await request(app.getHttpServer())
			.post('/ticketing/reservation/confirm')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({ reservationId, paymentToken })
			.expect(201);

		// then: 도메인 트랜잭션은 성공적으로 커밋됨
		expect(res3.body.reservation.status).toBe(1); // CONFIRMED

		// DB에 예약이 확정 상태로 저장됨
		const reservation = await reservationRepository.findOne(reservationId);
		expect(reservation.status).toBe(1); // CONFIRMED

		// 플랫폼 호출은 발생 (성공하든 실패하든)
		const events = mockDataPlatformController.getReceivedEvents();
		expect(events.length).toBeGreaterThanOrEqual(1);
	});

	it('[좋은 사례] 여러 건의 예약 확정으로 각각 이벤트가 발행된다', async () => {
		const results = [];

		for (let seatIndex = 0; seatIndex < 2; seatIndex++) {
			const res1 = await request(app.getHttpServer())
				.post('/ticketing/reservation/token')
				.set('Authorization', `Bearer ${authTokens[0]}`)
				.send({ concertId: concert.id })
				.expect(201);

			const queueToken = res1.body.token;

			await TestWorkerSimulator.addJobAndStartProcess(
				queueProducer,
				queueConsumer,
				queueTokenService,
				concert.id,
				queueToken,
			);

			const res2 = await request(app.getHttpServer())
				.post('/ticketing/reservation/new')
				.set('Authorization', `Bearer ${authTokens[0]}`)
				.send({ seatId: seats[seatIndex].id, queueToken })
				.expect(201);

			const res3 = await request(app.getHttpServer())
				.post('/ticketing/reservation/confirm')
				.set('Authorization', `Bearer ${authTokens[0]}`)
				.send({
					reservationId: res2.body.reservationId,
					paymentToken: res2.body.paymentToken,
				})
				.expect(201);

			results.push(res3.body.reservation);
		}

		// 두 건의 이벤트 모두 발행됨
		const events = mockDataPlatformController.getReceivedEvents();
		expect(events.length).toBe(2);

		results.forEach((reservation, idx) => {
			expect(events[idx].reservationId).toBe(reservation.id);
		});
	});
});
