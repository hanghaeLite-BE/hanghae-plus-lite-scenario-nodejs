/**
 * Seat Repository Adapter (포트 구현)
 * TypeORM을 사용하여 ISeatRepository 인터페이스 구현
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ISeatRepository } from '../../../domain/ports/seat.repository';
import { Seat, SeatStatus } from '../../../domain/entities/seat.entity';
import { SeatTypeOrmEntity } from './seat.typeorm-entity';

@Injectable()
export class SeatRepositoryAdapter implements ISeatRepository {
  constructor(
    @InjectRepository(SeatTypeOrmEntity)
    private seatRepository: Repository<SeatTypeOrmEntity>,
  ) {}

  async findById(seatId: number, concertId: number): Promise<Seat | null> {
    const entity = await this.seatRepository.findOne({
      where: {
        id: seatId,
        concertId,
      },
    });

    if (!entity) {
      return null;
    }

    return this.toDomain(entity);
  }

  async save(seat: Seat): Promise<Seat> {
    const entity = this.toEntity(seat);
    const saved = await this.seatRepository.save(entity);
    return this.toDomain(saved);
  }

  private toDomain(entity: SeatTypeOrmEntity): Seat {
    return new Seat(
      entity.id,
      entity.concertId,
      entity.seatNumber,
      entity.price,
      entity.status as SeatStatus,
      entity.createdAt,
      entity.updatedAt,
    );
  }

  private toEntity(seat: Seat): SeatTypeOrmEntity {
    const entity = new SeatTypeOrmEntity();
    entity.id = seat.id;
    entity.concertId = seat.concertId;
    entity.seatNumber = seat.seatNumber;
    entity.price = seat.price;
    entity.status = seat.status;
    entity.createdAt = seat.createdAt;
    entity.updatedAt = seat.updatedAt;
    return entity;
  }
}
