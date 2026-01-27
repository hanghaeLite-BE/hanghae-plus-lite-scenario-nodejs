/**
 * Balance Repository Adapter
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IBalanceRepository } from '../../../domain/ports/balance.repository';
import { Balance } from '../../../domain/entities/balance.entity';
import { BalanceTypeOrmEntity } from './balance.typeorm-entity';

@Injectable()
export class BalanceRepositoryAdapter implements IBalanceRepository {
  constructor(
    @InjectRepository(BalanceTypeOrmEntity)
    private balanceRepository: Repository<BalanceTypeOrmEntity>,
  ) {}

  async findByUserId(userId: number): Promise<Balance | null> {
    const entity = await this.balanceRepository.findOne({
      where: {
        userId,
      },
    });

    if (!entity) {
      return null;
    }

    return this.toDomain(entity);
  }

  async save(balance: Balance): Promise<Balance> {
    const entity = this.toEntity(balance);
    const saved = await this.balanceRepository.save(entity);
    return this.toDomain(saved);
  }

  private toDomain(entity: BalanceTypeOrmEntity): Balance {
    return new Balance(
      entity.id,
      entity.userId,
      entity.amount,
      entity.createdAt,
      entity.updatedAt,
    );
  }

  private toEntity(balance: Balance): BalanceTypeOrmEntity {
    const entity = new BalanceTypeOrmEntity();
    entity.id = balance.id;
    entity.userId = balance.userId;
    entity.amount = balance.amount;
    entity.createdAt = balance.createdAt;
    entity.updatedAt = balance.updatedAt;
    return entity;
  }
}
