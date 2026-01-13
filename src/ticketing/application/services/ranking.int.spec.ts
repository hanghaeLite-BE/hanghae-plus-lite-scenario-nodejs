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

describe('Ranking Integration Test (Bad Case)', () => {
	let reservationService: ReservationService;
	let userRepository: IUserRepository;
	let concertRepository: IConcertRepository;
	let seatRepository: ISeatRepository;
	let queueTokenService: QueueTokenService;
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
		redisService = module.get<RedisService>(RedisService);
	});

	beforeEach(async () => {
		await redisService.delete('concert:ranking');
	});

	it('[아쉬운 사례] 예약 성공 시 랭킹 점수가 단순 증가해야 한다', async () => {
		// given
		const user = await TestDataFactory.createUser(userRepository);
		const concert = await TestDataFactory.createConcert(concertRepository);
		const schedule = await TestDataFactory.createSchedule(
			concert.id,
			concertRepository,
		);
		const seat1 = await TestDataFactory.createSeat(schedule.id, seatRepository);
		const seat2 = await TestDataFactory.createSeat(schedule.id, seatRepository);

		const { token } = await queueTokenService.createToken({
			userId: user.id,
			concertId: concert.id,
		});

		// when
		await reservationService.temporaryReserve(user.id, seat1.id, token);
		await reservationService.temporaryReserve(user.id, seat2.id, token);

		// then
		const ranking = await redisService.zrevrangeWithScores(
			'concert:ranking',
			0,
			10,
		);
		// rawRanking: [member1, score1, member2, score2, ...]
		const scoreIndex = ranking.indexOf(String(schedule.id)) + 1;
		const score = Number.parseFloat(ranking[scoreIndex]);

		expect(score).toBe(2);
	});
});
