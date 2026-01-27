/**
 * 예약 토큰 저장소 어댑터
 * Domain Port의 구현체
 * 
 * [경계 흐림 포인트]
 * - Repository가 너무 단순해서 사실상 TypeORM 레포지토리의 얇은 래퍼만 됨
 * - Mapper 역할이 미미함 (domain entity ↔ typeorm entity 변환 부실)
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReservationTokenTypeOrmEntity } from './reservation-token.typeorm-entity';
import { ReservationToken, TokenStatus } from '../../../domain/entities/reservation-token.entity';
import { IReservationTokenRepository } from '../../../domain/ports/reservation-token.repository';

@Injectable()
export class ReservationTokenRepositoryAdapter
  implements IReservationTokenRepository {
  constructor(
    @InjectRepository(ReservationTokenTypeOrmEntity)
    private readonly typeormRepository: Repository<ReservationTokenTypeOrmEntity>,
  ) {}

  async save(token: ReservationToken): Promise<ReservationToken> {
    const entity = this.typeormRepository.create({
      id: token.id === 0 ? undefined : token.id,
      userId: token.userId,
      concertId: token.concertId,
      token: token.token,
      status: token.status,
      createdAt: token.createdAt,
      expiresAt: token.expiresAt,
      usedAt: token.usedAt,
    });

    const saved = await this.typeormRepository.save(entity);
    return new ReservationToken(
      saved.id,
      saved.userId,
      saved.concertId,
      saved.token,
      saved.status,
      saved.createdAt,
      saved.expiresAt,
      saved.usedAt,
    );
  }

  async findByToken(tokenString: string): Promise<ReservationToken | null> {
    const entity = await this.typeormRepository.findOne({
      where: { token: tokenString },
    });
    if (!entity) return null;
    return new ReservationToken(
      entity.id,
      entity.userId,
      entity.concertId,
      entity.token,
      entity.status,
      entity.createdAt,
      entity.expiresAt,
      entity.usedAt,
    );
  }

  async findById(id: number): Promise<ReservationToken | null> {
    const entity = await this.typeormRepository.findOne({
      where: { id },
    });
    if (!entity) return null;
    return new ReservationToken(
      entity.id,
      entity.userId,
      entity.concertId,
      entity.token,
      entity.status,
      entity.createdAt,
      entity.expiresAt,
      entity.usedAt,
    );
  }

  async findActiveByUserIdAndConcertId(
    userId: number,
    concertId: number,
  ): Promise<ReservationToken | null> {
    const now = new Date();
    const entity = await this.typeormRepository.findOne({
      where: {
        userId,
        concertId,
        status: TokenStatus.ACTIVE,
      },
      order: { createdAt: 'DESC' },
    });

    if (!entity || entity.expiresAt < now) return null;

    return new ReservationToken(
      entity.id,
      entity.userId,
      entity.concertId,
      entity.token,
      entity.status,
      entity.createdAt,
      entity.expiresAt,
      entity.usedAt,
    );
  }
}
