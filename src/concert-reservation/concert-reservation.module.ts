/**
 * Concert Reservation Module (클린 아키텍처)
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReservationController } from './presentation/controllers/reservation.controller';
import { RankingController } from './presentation/controllers/ranking.controller';
import { ReserveAndPayUseCase } from './application/usecases/reserve-and-pay.usecase';
import { ReserveAndPayFacade } from './application/facades/reserve-and-pay.facade';
import { RankingService } from './application/services/ranking.service';
import { SeatRepositoryAdapter } from './infrastructure/persistence/typeorm/seat.repository.adapter';
import { ReservationRepositoryAdapter } from './infrastructure/persistence/typeorm/reservation.repository.adapter';
import { BalanceRepositoryAdapter } from './infrastructure/persistence/typeorm/balance.repository.adapter';
import { RankingRepositoryAdapter } from './infrastructure/persistence/redis/ranking.repository.adapter';
import { PaymentGateway } from './infrastructure/payment/payment.gateway';
import { SeatTypeOrmEntity } from './infrastructure/persistence/typeorm/seat.typeorm-entity';
import { ReservationTypeOrmEntity } from './infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { BalanceTypeOrmEntity } from './infrastructure/persistence/typeorm/balance.typeorm-entity';
import { RedisModule } from '../shared/infrastructure/redis/redis.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SeatTypeOrmEntity,
      ReservationTypeOrmEntity,
      BalanceTypeOrmEntity,
    ]),
    RedisModule,
  ],
  controllers: [ReservationController, RankingController],
  providers: [
    ReserveAndPayUseCase,
    ReserveAndPayFacade,
    RankingService,
    SeatRepositoryAdapter,
    ReservationRepositoryAdapter,
    BalanceRepositoryAdapter,
    RankingRepositoryAdapter,
    PaymentGateway,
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
    TypeOrmModule,
  ],
})
export class ConcertReservationModule {}
