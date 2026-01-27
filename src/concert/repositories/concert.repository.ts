/**
 * Concert Repository (레이어드)
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConcertEntity } from '../entities/concert.entity';

@Injectable()
export class ConcertRepository {
  constructor(
    @InjectRepository(ConcertEntity)
    private repository: Repository<ConcertEntity>,
  ) {}

  async findAll(): Promise<ConcertEntity[]> {
    return await this.repository.find();
  }

  async findById(id: number): Promise<ConcertEntity | null> {
    return await this.repository.findOne({
      where: { id },
    });
  }
}
