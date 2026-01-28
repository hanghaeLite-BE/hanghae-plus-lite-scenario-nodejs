import { Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { Seat, SeatStatus } from '../entities/seat.entity';

@Injectable()
export class SeatRepository extends Repository<Seat> {
  constructor(private dataSource: DataSource) {
    super(Seat, dataSource.createEntityManager());
  }

  async findAvailableSeats(concertId: number): Promise<Seat[]> {
    return this.find({
      where: { concertId, status: SeatStatus.AVAILABLE },
    });
  }

  async findSeatByConcertAndNumber(
    concertId: number,
    seatNumber: string,
  ): Promise<Seat> {
    return this.findOne({
      where: { concertId, seatNumber },
    });
  }
}
