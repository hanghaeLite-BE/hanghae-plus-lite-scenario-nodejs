/**
 * Concert Reservation Module (클린 아키텍처)
 * 
 * - ReservationEventHandler 등록
 * - EventEmitter2로 비동기 이벤트 처리
 * - STEP9: Kafka Producer/Consumer 통합
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReservationController } from './presentation/controllers/reservation.controller';
import { RankingController } from './presentation/controllers/ranking.controller';
import { MockDataPlatformController } from './presentation/controllers/mock-data-platform.controller';
import { ReserveAndPayUseCase } from './application/usecases/reserve-and-pay.usecase';
import { ReserveAndPayFacade } from './application/facades/reserve-and-pay.facade';
import { RankingService } from './application/services/ranking.service';
import { ReservationEventHandler } from './application/events/handlers/reservation.event-handler';
import { SeatRepositoryAdapter } from './infrastructure/persistence/typeorm/seat.repository.adapter';
import { ReservationRepositoryAdapter } from './infrastructure/persistence/typeorm/reservation.repository.adapter';
import { BalanceRepositoryAdapter } from './infrastructure/persistence/typeorm/balance.repository.adapter';
import { RankingRepositoryAdapter } from './infrastructure/persistence/redis/ranking.repository.adapter';
import { PaymentGateway } from './infrastructure/payment/payment.gateway';
import { DataPlatformClient } from './infrastructure/external/data-platform/data-platform.client';
import { SeatTypeOrmEntity } from './infrastructure/persistence/typeorm/seat.typeorm-entity';
import { ReservationTypeOrmEntity } from './infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { BalanceTypeOrmEntity } from './infrastructure/persistence/typeorm/balance.typeorm-entity';
import { RedisModule } from '../shared/infrastructure/redis/redis.module';
import { KafkaModule } from './infrastructure/kafka/kafka.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SeatTypeOrmEntity,
      ReservationTypeOrmEntity,
      BalanceTypeOrmEntity,
    ]),
    RedisModule,
    KafkaModule,
  ],
  controllers: [ReservationController, RankingController, MockDataPlatformController],
  providers: [
    ReserveAndPayUseCase,
    ReserveAndPayFacade,
    RankingService,
    ReservationEventHandler,
    SeatRepositoryAdapter,
    ReservationRepositoryAdapter,
    BalanceRepositoryAdapter,
    RankingRepositoryAdapter,
    PaymentGateway,
    DataPlatformClient,
    {
      provide: 'IRankingRepository',
      useClass: RankingRepositoryAdapter,
    },
  ],
  exports: [
    SeatRepositoryAdapter,
    BalanceRepositoryAdapter,
    ReservationRepositoryAdapter,
    PaymentGateway,
    ReserveAndPayFacade,
    DataPlatformClient,
    TypeOrmModule,
  ],
})
export class ConcertReservationModule {}
