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
import { SeatExpirationScheduler } from './infrastructure/scheduler/seat-expiration.scheduler';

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
    SeatExpirationScheduler,
  ],
  exports: [
    SeatRepositoryAdapter,
    BalanceRepositoryAdapter,
    ReservationRepositoryAdapter,
    PaymentGateway,
    SeatExpirationScheduler,
    TypeOrmModule,
  ],
})
export class ConcertReservationModule {}
