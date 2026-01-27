/**
 * Seat Repository Adapter (포트 구현)
 * TypeORM을 사용하여 ISeatRepository 인터페이스 구현
 * 
 * 조건부 UPDATE 패턴:
 * - 다중 유저가 동시에 같은 좌석을 예약할 때, DB 수준에서 승리자를 결정
 * - affectedRows==1이면 성공, 0이면 실패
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

  /**
   * 좌석 조회
   */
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

  /**
   * 좌석 저장 (일반적인 save)
   */
  async save(seat: Seat): Promise<Seat> {
    const entity = this.toEntity(seat);
    const saved = await this.seatRepository.save(entity);
    return this.toDomain(saved);
  }

  /**
   * 조건부로 좌석 예약 (동시 요청 시 한 명만 성공)
   * 
   * @param seatId 예약할 좌석 ID
   * @param concertId 콘서트 ID
   * @param userId 유저 ID
   * @param reservedUntil 예약 만료 시간
   * @param now 현재 시각 (테스트에서 제어 가능)
   * @returns 예약 성공 여부
   * 
   * 조건: status='AVAILABLE' 또는 (status='RESERVED' AND reservedUntil < now)
   * 결과: Update 후 affectedRows==1이면 성공, 0이면 다른 사용자가 이미 예약함
   */
  async reserveConditionally(
    seatId: number,
    concertId: number,
    userId: number,
    reservedUntil: Date,
    now: Date,
  ): Promise<boolean> {
    const result = await this.seatRepository
      .createQueryBuilder()
      .update(SeatTypeOrmEntity)
      .set({
        status: SeatStatus.RESERVED,
        reservedByUserId: userId,
        reservedUntil: reservedUntil,
        updatedAt: new Date(),
      })
      .where('id = :seatId', { seatId })
      .andWhere('concertId = :concertId', { concertId })
      .andWhere(
        '(status = :available OR (status = :reserved AND reservedUntil < :now))',
        {
          available: SeatStatus.AVAILABLE,
          reserved: SeatStatus.RESERVED,
          now,
        },
      )
      .execute();

    return result.affected === 1;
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
      entity.reservedUntil,
      entity.reservedByUserId,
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
    entity.reservedUntil = seat.reservedUntil || null;
    entity.reservedByUserId = seat.reservedByUserId || null;
    return entity;
  }
}
