import { Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { Concert } from '../entities/concert.entity';

@Injectable()
export class ConcertRepository extends Repository<Concert> {
  constructor(private dataSource: DataSource) {
    super(Concert, dataSource.createEntityManager());
  }

  async findAllAvailable(): Promise<Concert[]> {
    return this.find({
      where: { availableSeats: 0 },
    });
  }

  async findWithSeats(id: number): Promise<Concert> {
    return this.findOne({
      where: { id },
      relations: ['seats'],
    });
  }
}
