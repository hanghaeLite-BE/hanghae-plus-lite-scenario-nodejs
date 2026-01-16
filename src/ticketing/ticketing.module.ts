import { Module, OnModuleInit } from '@nestjs/common';
import { DistributedLockInterceptor } from 'src/common/interceptors/distributed-lock.interceptor';
import { DomainEventBus } from 'src/common/services/domain-event.bus';
import { PaymentModule } from '../payment/payment.module';
import { ReservationCompletedEvent } from './application/domain/events/reservation-completed.event';
import { EventSearchService } from './application/services/event-search.service';
import { PaymentTokenService } from './application/services/payment-token.service';
import { QueueTokenService } from './application/services/queue-token.service';
import { ReservationService } from './application/services/reservation.service';
import { ReservationCompletedEventHandler } from './application/services/reservation-completed.event-handler';
import { SeatLockService } from './application/services/seat-lock.service';
import { EventSearchController } from './controllers/event-search.controller';
import { RankingController } from './controllers/ranking.controller';
import { ReservationController } from './controllers/reservation.controller';
import { MockDataPlatformController } from './controllers/mock-data-platform.controller';
import { QueueProducer } from './infrastructure/external/queue-producer.service';
import { DataPlatformClient } from './infrastructure/external/data-platform-client.service';
import { ConcertPrismaRepository } from './infrastructure/persistence/concert.prisma.repository';
import { RankingRedisRepository } from './infrastructure/persistence/ranking.redis.repository';
import { ReservationPrismaRepository } from './infrastructure/persistence/reservation.prisma.repository';
import { SeatPrismaRepository } from './infrastructure/persistence/seat.prisma.repository';

@Module({
	imports: [PaymentModule],
	providers: [
		EventSearchService,
		ReservationService,
		ReservationCompletedEventHandler,
		SeatLockService,
		DistributedLockInterceptor,
		{ provide: 'QueueTokenService', useClass: QueueTokenService },
		{ provide: 'PaymentTokenService', useClass: PaymentTokenService },
		{ provide: 'IConcertRepository', useClass: ConcertPrismaRepository },
		{ provide: 'ISeatRepository', useClass: SeatPrismaRepository },
		{
			provide: 'IReservationRepository',
			useClass: ReservationPrismaRepository,
		},
		{ provide: 'IRankingRepository', useClass: RankingRedisRepository },
		QueueProducer,
		DataPlatformClient,
	],
	controllers: [
		EventSearchController,
		ReservationController,
		RankingController,
		MockDataPlatformController,
	],
	exports: [
		SeatLockService,
		{
			provide: 'IReservationRepository',
			useClass: ReservationPrismaRepository,
		},
		{
			provide: 'ISeatRepository',
			useClass: SeatPrismaRepository,
		},
	],
})
export class TicketingModule implements OnModuleInit {
	constructor(
		private readonly domainEventBus: DomainEventBus,
		private readonly eventHandler: ReservationCompletedEventHandler,
	) {}

	onModuleInit() {
		// 이벤트 핸들러 등록
		this.domainEventBus.on(
			ReservationCompletedEvent.name,
			(event: ReservationCompletedEvent) =>
				this.eventHandler.handle(event),
		);
	}
}
