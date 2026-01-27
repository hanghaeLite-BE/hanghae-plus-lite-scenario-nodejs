/**
 * Concert Reservation Module (클린 아키텍처)
 * STEP4: 포트/어댑터 레이어 추가
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReservationController } from './presentation/controllers/reservation.controller';
import { ReserveAndPayUseCase } from './application/usecases/reserve-and-pay.usecase';
import { IssueTokenUseCase } from './application/usecases/issue-token.usecase';
import { ReserveSeatUseCase } from './application/usecases/reserve-seat.usecase';
import { SeatRepositoryAdapter } from './infrastructure/persistence/typeorm/seat.repository.adapter';
import { ReservationRepositoryAdapter } from './infrastructure/persistence/typeorm/reservation.repository.adapter';
import { BalanceRepositoryAdapter } from './infrastructure/persistence/typeorm/balance.repository.adapter';
import { ReservationTokenRepositoryAdapter } from './infrastructure/persistence/typeorm/reservation-token.repository.adapter';
import { SeatReservationRepositoryAdapter } from './infrastructure/persistence/typeorm/seat-reservation.repository.adapter';
import { PaymentRepositoryAdapter } from './infrastructure/persistence/typeorm/payment.repository.adapter';
import { PaymentGateway } from './infrastructure/payment/payment.gateway';
import { SeatTypeOrmEntity } from './infrastructure/persistence/typeorm/seat.typeorm-entity';
import { ReservationTypeOrmEntity } from './infrastructure/persistence/typeorm/reservation.typeorm-entity';
import { BalanceTypeOrmEntity } from './infrastructure/persistence/typeorm/balance.typeorm-entity';
import { ReservationTokenTypeOrmEntity } from './infrastructure/persistence/typeorm/reservation-token.typeorm-entity';
import { SeatReservationTypeOrmEntity } from './infrastructure/persistence/typeorm/seat-reservation.typeorm-entity';
import { PaymentTypeOrmEntity } from './infrastructure/persistence/typeorm/payment.typeorm-entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SeatTypeOrmEntity,
      ReservationTypeOrmEntity,
      BalanceTypeOrmEntity,
      ReservationTokenTypeOrmEntity,
      SeatReservationTypeOrmEntity,
      PaymentTypeOrmEntity,
    ]),
  ],
  controllers: [ReservationController],
  providers: [
    ReserveAndPayUseCase,
    IssueTokenUseCase,
    ReserveSeatUseCase,
    SeatRepositoryAdapter,
    ReservationRepositoryAdapter,
    BalanceRepositoryAdapter,
    ReservationTokenRepositoryAdapter,
    SeatReservationRepositoryAdapter,
    PaymentRepositoryAdapter,
    PaymentGateway,
  ],
  exports: [
    SeatRepositoryAdapter,
    BalanceRepositoryAdapter,
    ReservationRepositoryAdapter,
    ReservationTokenRepositoryAdapter,
    SeatReservationRepositoryAdapter,
    PaymentRepositoryAdapter,
    PaymentGateway,
    TypeOrmModule,
  ],
})
export class ConcertReservationModule {}
