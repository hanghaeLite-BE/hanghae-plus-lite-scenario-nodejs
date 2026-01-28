import { Module } from "@nestjs/common";
import { EventEmitterModule } from "@nestjs/event-emitter";
import { DatabaseModule } from "./database/database.module";
import { ConcertReservationModule } from "./concert-reservation/concert-reservation.module";
import { ConcertModule } from "./concert/concert.module";
import { UserModule } from "./user/user.module";

@Module({
  imports: [
    EventEmitterModule.forRoot(),
    DatabaseModule,
    ConcertReservationModule,
    ConcertModule,
    UserModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
