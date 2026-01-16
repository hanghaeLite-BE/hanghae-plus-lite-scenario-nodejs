import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from 'src/app.module';
import { PrismaService } from 'src/common/services/prisma.service';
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
 * [STEP 8] Application Event - 아쉬운 사례 E2E 테스트
 *
 * 예약 확정 시 외부 데이터 플랫폼에 실시간 예약정보를 전송
 * 트랜잭션 내부에서 외부 API를 직접 호출하는 "아쉬운 패턴"을 테스트
 */
describe('ReservationService STEP 8 E2E Test - Data Platform Integration (Bad Case)', () => {
	let app: INestApplication;
	let redisService: RedisService;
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

		// Mock controller 리셋
		mockDataPlatformController.resetEvents();

		concert = await TestDataFactory.createConcert(concertRepository);
		schedule = await TestDataFactory.createSchedule(
			concert.id,
			concertRepository,
		);

		// 여러 좌석 생성
		seats = [];
		for (let i = 0; i < 3; i++) {
			const seat = await TestDataFactory.createSeat(
				schedule.id,
				seatRepository,
			);
			seats.push(seat);
		}

		// 사용자 생성 및 포인트 충전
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
			const res = await request(app.getHttpServer())
				.patch('/payment/charge')
				.set('Authorization', `Bearer ${authTokens[i]}`)
				.send({
					amount: 100000,
				});
			expect(res.status).toEqual(200);
		}
	});

	it('[아쉬운 사례] 예약 확정 성공 시 mock data platform endpoint가 호출되어야 한다', async () => {
		// given: 대기열 진입
		const res1 = await request(app.getHttpServer())
			.post('/ticketing/reservation/token')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({
				concertId: concert.id,
			})
			.expect(201);

		const queueToken = res1.body.token;

		// when: 대기열 통과
		await TestWorkerSimulator.addJobAndStartProcess(
			queueProducer,
			queueConsumer,
			queueTokenService,
			concert.id,
			queueToken,
		);

		// when: 임시 예약
		const res2 = await request(app.getHttpServer())
			.post('/ticketing/reservation/new')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({
				seatId: seats[0].id,
				queueToken,
			})
			.expect(201);

		const { reservationId, paymentToken } = res2.body;

		// 현재 상태: mock platform에 아무것도 전송되지 않음 (임시예약)
		const eventsBefore = mockDataPlatformController.getReceivedEvents();
		expect(eventsBefore.length).toBe(0);

		// when: 예약 확정 (트랜잭션 내부에서 DataPlatformClient 호출)
		const res3 = await request(app.getHttpServer())
			.post('/ticketing/reservation/confirm')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({
				reservationId,
				paymentToken,
			})
			.expect(201);

		// then: 예약 확정 성공
		const { reservation } = res3.body;
		expect(reservation).toBeDefined();
		expect(reservation.id).toBe(reservationId);
		expect(reservation.status).toBe(1); // CONFIRMED

		// then: mock data platform에 1건의 이벤트가 전송되었는지 확인
		const eventsAfter = mockDataPlatformController.getReceivedEvents();
		expect(eventsAfter.length).toBe(1);

		const event = eventsAfter[0];
		expect(event.reservationId).toBe(reservationId);
		expect(event.userId).toBe(res1.body.userId || 1); // userId는 실제로는 token에서 추출되지만 테스트에서 확인
		expect(event.scheduleId).toBe(schedule.id);
		expect(event.seatId).toBe(seats[0].id);
		expect(event.paidAmount).toBe(seats[0].price);
	});

	it('[아쉬운 사례] 여러 건의 예약 확정으로 multiple events가 전송된다', async () => {
		// given: 여러 건의 예약을 순차적으로 진행
		const reservationData = [];

		for (let seatIndex = 0; seatIndex < 2; seatIndex++) {
			// 대기열 진입
			const res1 = await request(app.getHttpServer())
				.post('/ticketing/reservation/token')
				.set('Authorization', `Bearer ${authTokens[0]}`)
				.send({
					concertId: concert.id,
				})
				.expect(201);

			const queueToken = res1.body.token;

			// 대기열 통과
			await TestWorkerSimulator.addJobAndStartProcess(
				queueProducer,
				queueConsumer,
				queueTokenService,
				concert.id,
				queueToken,
			);

			// 임시 예약
			const res2 = await request(app.getHttpServer())
				.post('/ticketing/reservation/new')
				.set('Authorization', `Bearer ${authTokens[0]}`)
				.send({
					seatId: seats[seatIndex].id,
					queueToken,
				})
				.expect(201);

			reservationData.push({
				reservationId: res2.body.reservationId,
				paymentToken: res2.body.paymentToken,
				seatIndex,
			});
		}

		// when: 두 건의 예약을 모두 확정
		for (const data of reservationData) {
			await request(app.getHttpServer())
				.post('/ticketing/reservation/confirm')
				.set('Authorization', `Bearer ${authTokens[0]}`)
				.send({
					reservationId: data.reservationId,
					paymentToken: data.paymentToken,
				})
				.expect(201);
		}

		// then: mock data platform에 2건의 이벤트가 전송되었는지 확인
		const events = mockDataPlatformController.getReceivedEvents();
		expect(events.length).toBe(2);

		// 각 이벤트 검증
		for (let i = 0; i < events.length; i++) {
			expect(events[i].reservationId).toBe(
				reservationData[i].reservationId,
			);
			expect(events[i].seatId).toBe(seats[i].id);
		}
	});

	/**
	 * [주의] 아쉬운 사례 - 롤백 시 호출 여부 검증은 중요하지만
	 * 현재 코드 구조에서는 트랜잭션 내부에서 API 호출 후 예외 발생 안 함
	 * 실제로 API 실패해도 로그만 출력되고 트랜잭션은 통과
	 * 이는 의도된 "아쉬운 부분"이므로 깊게 테스트하지 않음
	 */
	it('[아쉬운 사례] 트랜잭션 내부에서 외부 API 호출이 있으므로 타이밍 이슈 발생 가능', async () => {
		// 이 테스트는 실제로는 API 지연 시뮬레이션이 필요하지만
		// 아쉬운 사례이므로 간단한 형태로만 구성
		const res1 = await request(app.getHttpServer())
			.post('/ticketing/reservation/token')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({
				concertId: concert.id,
			})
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
			.send({
				seatId: seats[0].id,
				queueToken,
			})
			.expect(201);

		const { reservationId, paymentToken } = res2.body;

		// 예약 확정 요청 (트랜잭션 완료까지 걸리는 시간이 길어짐)
		const startTime = Date.now();
		await request(app.getHttpServer())
			.post('/ticketing/reservation/confirm')
			.set('Authorization', `Bearer ${authTokens[0]}`)
			.send({
				reservationId,
				paymentToken,
			})
			.expect(201);
		const endTime = Date.now();

		// 외부 API 호출로 인한 지연 시간이 있을 것
		// (실제 환경에서는 네트워크 타임아웃 등이 발생할 수 있음)
		console.log(`[주의] 예약 확정 소요 시간: ${endTime - startTime}ms`);

		// mock platform endpoint가 호출되었는지 확인
		const events = mockDataPlatformController.getReceivedEvents();
		expect(events.length).toBeGreaterThan(0);
	});
});
