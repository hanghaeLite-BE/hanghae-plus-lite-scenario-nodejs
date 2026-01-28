/**
 * Concert Reservation Module (클린 아키텍처)
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReservationController } from './presentation/controllers/reservation.controller';
import { ReserveAndPayUseCase } from './application/usecases/reserve-and-pay.usecase';
import { SeatRepositoryAdapter } from './infrastructure/persistence/typeorm/seat.repository.adapter';
import { ReservationRepositoryAdapter } from './infrastructure/persistence/typeorm/reservation.repository.adapter';
import { BalanceRepositoryAdapter } from './infrastructure/persistence/typeorm/balance.repository.adapter';
import { PaymentGateway } from './infrastructure/payment/payment.gateway';
import { SeatTypeOrmEntity } from './infrastructure/persistence/typeorm/seat.typeorm-entity';
import { ReservationTypeOrmEntity } from './infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { BalanceTypeOrmEntity } from './infrastructure/persistence/typeorm/balance.typeorm-entity';
import { RedisLockService } from './infrastructure/lock/redis-lock.service';
import { RedisCacheService } from './infrastructure/cache/redis-cache.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SeatTypeOrmEntity,
      ReservationTypeOrmEntity,
      BalanceTypeOrmEntity,
    ]),
  ],
  controllers: [ReservationController],
  providers: [
    ReserveAndPayUseCase,
    SeatRepositoryAdapter,
    ReservationRepositoryAdapter,
    BalanceRepositoryAdapter,
    PaymentGateway,
    RedisLockService,
    RedisCacheService,
  ],
  exports: [
    SeatRepositoryAdapter,
    BalanceRepositoryAdapter,
    ReservationRepositoryAdapter,
    PaymentGateway,
    RedisLockService,
    RedisCacheService,
    TypeOrmModule,
  ],
})
export class ConcertReservationModule {}
