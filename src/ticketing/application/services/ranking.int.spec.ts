import { Test, TestingModule } from '@nestjs/testing';
import { IUserRepository } from 'src/auth/application/domain/repositories/iuser.repository';
import { AuthModule } from 'src/auth/auth.module';
import { CommonModule } from 'src/common/common.module';
import { PrismaService } from 'src/common/services/prisma.service';
import { RedisService } from 'src/common/services/redis/redis.service';
import { REDIS_CLIENT } from 'src/common/utils/constants';
import { PaymentModule } from 'src/payment/payment.module';
import { QueueModule } from 'src/queue/queue.module';
import { QueueProducer } from 'src/ticketing/infrastructure/external/queue-producer.service';
import { ConcertPrismaRepository } from 'src/ticketing/infrastructure/persistence/concert.prisma.repository';
import { ReservationPrismaRepository } from 'src/ticketing/infrastructure/persistence/reservation.prisma.repository';
import { SeatPrismaRepository } from 'src/ticketing/infrastructure/persistence/seat.prisma.repository';
import { TestDataFactory } from 'test/factories/test-data.factory';
import { PrismaServiceRef } from 'test/prisma-test-setup';
import { RedisClientRef } from 'test/redis-test-setup';
import { IConcertRepository } from '../domain/repositories/iconcert.repository';
import { ISeatRepository } from '../domain/repositories/iseat.repository';
import { PaymentTokenService } from './payment-token.service';
import { QueueTokenService } from './queue-token.service';
import { ReservationService } from './reservation.service';
import { SeatLockService } from './seat-lock.service';

import { PaymentService } from 'src/payment/application/services/payment.service';
import { RankingRedisRepository } from '../../infrastructure/persistence/ranking.redis.repository';

describe('Ranking Integration Test (Good Case)', () => {
	let reservationService: ReservationService;
	let userRepository: IUserRepository;
	let concertRepository: IConcertRepository;
	let seatRepository: ISeatRepository;
	let queueTokenService: QueueTokenService;
	let paymentService: PaymentService;
	let redisService: RedisService;

	beforeAll(async () => {
		const module: TestingModule = await Test.createTestingModule({
			imports: [CommonModule, AuthModule, PaymentModule, QueueModule],
			providers: [
				ReservationService,
				{
					provide: 'IConcertRepository',
					useClass: ConcertPrismaRepository,
				},
				{
					provide: 'ISeatRepository',
					useClass: SeatPrismaRepository,
				},
				{
					provide: 'IReservationRepository',
					useClass: ReservationPrismaRepository,
				},
				{
					provide: 'IRankingRepository',
					useClass: RankingRedisRepository,
				},
				{
					provide: 'QueueTokenService',
					useClass: QueueTokenService,
				},
				{
					provide: 'PaymentTokenService',
					useClass: PaymentTokenService,
				},
				QueueProducer,
				SeatLockService,
			],
		})
			.overrideProvider(PrismaService)
			.useValue(PrismaServiceRef)
			.overrideProvider(REDIS_CLIENT)
			.useValue(RedisClientRef)
			.compile();

		reservationService = module.get<ReservationService>(ReservationService);
		userRepository = module.get<IUserRepository>('IUserRepository');
		concertRepository = module.get<IConcertRepository>('IConcertRepository');
		seatRepository = module.get<ISeatRepository>('ISeatRepository');
		queueTokenService = module.get<QueueTokenService>('QueueTokenService');
		paymentService = module.get<PaymentService>(PaymentService);
		redisService = module.get<RedisService>(RedisService);
	});

	beforeEach(async () => {
		await redisService.flushDb();
	});

	it('[좋은 사례] 매진 시점에만 랭킹에 반영되며, 동시 요청에도 1번만 기록되어야 한다', async () => {
		const concert = await TestDataFactory.createConcert(concertRepository);
		const schedule = await TestDataFactory.createSchedule(
			concert.id,
			concertRepository,
		);
		// 좌석 2개 생성 (빠른 매진 테스트를 위해 최소 수량)
		const seat1 = await TestDataFactory.createSeat(schedule.id, seatRepository);
		const seat2 = await TestDataFactory.createSeat(schedule.id, seatRepository);

		const processPayment = async () => {
			const user = await TestDataFactory.createUser(userRepository);
			const { token: qToken } = await queueTokenService.createToken({
				userId: user.id,
				concertId: concert.id,
			});
			await paymentService.charge(user.id, 100000);

			// 예약 및 결제
			const seat =
				(await seatRepository.findOne(seat1.id)).status === 0 ? seat1 : seat2;
			const { reservationId, paymentToken } =
				await reservationService.temporaryReserve(user.id, seat.id, qToken);
			await reservationService.confirmReservation(
				user.id,
				reservationId,
				paymentToken,
			);
		};

		// 두 명의 유저가 동시에 결제 확정 시도 (매진 상황 유도)
		await Promise.all([processPayment(), processPayment()]);

		// then
		const salesKey = `concert:${concert.id}:sales`;
		const soldCount = await redisService.hget(salesKey, 'soldCount');
		expect(soldCount).toBe('2');

		const soldOutAt = await redisService.get(`${salesKey}:soldOutAt`);
		expect(soldOutAt).toBeDefined();

		const ranking = await redisService.zrevrangeWithScores(
			'ranking:soldout_speed',
			0,
			10,
		);
		// concertId가 1개 존재해야 함
		const concertOccurrences = ranking.filter((m) => m === String(concert.id));
		expect(concertOccurrences.length).toBe(1);
	});
});
