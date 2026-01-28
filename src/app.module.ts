import { Module } from "@nestjs/common";
import { DatabaseModule } from "./database/database.module";
import { ConcertController } from "./controllers/concert.controller";
import { ConcertService } from "./services/concert.service";
import { ReservationService } from "./services/reservation.service";
import { PointService } from "./services/point.service";
import { ConcertRepository } from "./repositories/concert.repository";
import { ReservationRepository } from "./repositories/reservation.repository";
import { UserRepository } from "./repositories/user.repository";
import { SeatRepository } from "./repositories/seat.repository";
import { PointRepository } from "./repositories/point.repository";

@Module({
  imports: [DatabaseModule],
  controllers: [ConcertController],
  providers: [
    ConcertService,
    ReservationService,
    PointService,
    ConcertRepository,
    ReservationRepository,
    UserRepository,
    SeatRepository,
    PointRepository,
  ],
})
export class AppModule {}
