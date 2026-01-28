/**
 * Reservation Repository Adapter
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IReservationRepository } from '../../../domain/ports/reservation.repository';
import {
  Reservation,
  ReservationStatus,
} from '../../../domain/entities/reservation.entity';
import { ReservationTypeOrmEntity } from './reservation.typeorm-entity';

@Injectable()
export class ReservationRepositoryAdapter implements IReservationRepository {
  constructor(
    @InjectRepository(ReservationTypeOrmEntity)
    private reservationRepository: Repository<ReservationTypeOrmEntity>,
  ) {}

  async save(reservation: Reservation): Promise<Reservation> {
    const entity = this.toEntity(reservation);
    const saved = await this.reservationRepository.save(entity);
    return this.toDomain(saved);
  }

  private toDomain(entity: ReservationTypeOrmEntity): Reservation {
    return new Reservation(
      entity.id,
      entity.userId,
      entity.concertId,
      entity.seatId,
      entity.status as ReservationStatus,
      entity.paidPrice,
      entity.createdAt,
      entity.updatedAt,
    );
  }

  private toEntity(reservation: Reservation): ReservationTypeOrmEntity {
    const entity = new ReservationTypeOrmEntity();
    entity.id = reservation.id;
    entity.userId = reservation.userId;
    entity.concertId = reservation.concertId;
    entity.seatId = reservation.seatId;
    entity.status = reservation.status;
    entity.paidPrice = reservation.paidPrice;
    entity.createdAt = reservation.createdAt;
    entity.updatedAt = reservation.updatedAt;
    return entity;
  }
}
