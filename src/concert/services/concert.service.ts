/**
 * Concert Service (레이어드)
 */
import { Injectable } from '@nestjs/common';
import { ConcertRepository } from '../repositories/concert.repository';
import { ConcertEntity } from '../entities/concert.entity';

@Injectable()
export class ConcertService {
  constructor(private readonly concertRepository: ConcertRepository) {}

  async getAllConcerts(): Promise<ConcertEntity[]> {
    return await this.concertRepository.findAll();
  }

  async getConcertById(id: number): Promise<ConcertEntity> {
    const concert = await this.concertRepository.findById(id);
    if (!concert) {
      throw new Error(`Concert with ID ${id} not found`);
    }
    return concert;
  }
}
