/**
 * 좌석 임시 예약 저장소 어댑터
 * Domain Port의 구현체
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SeatReservationTypeOrmEntity } from './seat-reservation.typeorm-entity';
import { SeatReservation, SeatReservationStatus } from '../../../domain/entities/seat-reservation.entity';
import { ISeatReservationRepository } from '../../../domain/ports/seat-reservation.repository';

@Injectable()
export class SeatReservationRepositoryAdapter
  implements ISeatReservationRepository {
  constructor(
    @InjectRepository(SeatReservationTypeOrmEntity)
    private readonly typeormRepository: Repository<SeatReservationTypeOrmEntity>,
  ) {}

  async save(seatReservation: SeatReservation): Promise<SeatReservation> {
    const entity = this.typeormRepository.create({
      id: seatReservation.id === 0 ? undefined : seatReservation.id,
      userId: seatReservation.userId,
      seatId: seatReservation.seatId,
      concertId: seatReservation.concertId,
      status: seatReservation.status,
      reservedUntil: seatReservation.reservedUntil,
      createdAt: seatReservation.createdAt,
      updatedAt: seatReservation.updatedAt,
    });

    const saved = await this.typeormRepository.save(entity);
    return new SeatReservation(
      saved.id,
      saved.userId,
      saved.seatId,
      saved.concertId,
      saved.status,
      saved.reservedUntil,
      saved.createdAt,
      saved.updatedAt,
    );
  }

  async findById(id: number): Promise<SeatReservation | null> {
    const entity = await this.typeormRepository.findOne({
      where: { id },
    });
    if (!entity) return null;
    return new SeatReservation(
      entity.id,
      entity.userId,
      entity.seatId,
      entity.concertId,
      entity.status,
      entity.reservedUntil,
      entity.createdAt,
      entity.updatedAt,
    );
  }

  async findActiveBySeatId(seatId: number): Promise<SeatReservation | null> {
    const now = new Date();
    const entity = await this.typeormRepository.findOne({
      where: [
        {
          seatId,
          status: SeatReservationStatus.TEMPORARY,
        },
        {
          seatId,
          status: SeatReservationStatus.CONFIRMED,
        },
      ],
      order: { createdAt: 'DESC' },
    });

    if (!entity) return null;

    // TEMPORARY 상태는 만료 여부 체크
    if (
      entity.status === SeatReservationStatus.TEMPORARY &&
      entity.reservedUntil < now
    ) {
      return null;
    }

    return new SeatReservation(
      entity.id,
      entity.userId,
      entity.seatId,
      entity.concertId,
      entity.status,
      entity.reservedUntil,
      entity.createdAt,
      entity.updatedAt,
    );
  }

  async findByUserIdAndSeatId(
    userId: number,
    seatId: number,
  ): Promise<SeatReservation | null> {
    const entity = await this.typeormRepository.findOne({
      where: { userId, seatId },
      order: { createdAt: 'DESC' },
    });
    if (!entity) return null;
    return new SeatReservation(
      entity.id,
      entity.userId,
      entity.seatId,
      entity.concertId,
      entity.status,
      entity.reservedUntil,
      entity.createdAt,
      entity.updatedAt,
    );
  }
}
