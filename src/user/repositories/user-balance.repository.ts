/**
 * User Balance Repository (레이어드)
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  BalanceTypeOrmEntity,
} from '../../concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity';

@Injectable()
export class UserBalanceRepository {
  constructor(
    @InjectRepository(BalanceTypeOrmEntity)
    private balanceRepository: Repository<BalanceTypeOrmEntity>,
  ) {}

  async findByUserId(userId: number): Promise<BalanceTypeOrmEntity | null> {
    return await this.balanceRepository.findOne({
      where: { userId },
    });
  }

  async chargeBalance(
    userId: number,
    amount: number,
  ): Promise<BalanceTypeOrmEntity> {
    let balance = await this.balanceRepository.findOne({
      where: { userId },
    });

    if (!balance) {
      balance = new BalanceTypeOrmEntity();
      balance.userId = userId;
      balance.amount = 0;
    }

    balance.amount += amount;
    return await this.balanceRepository.save(balance);
  }

  async getBalance(userId: number): Promise<number> {
    const balance = await this.balanceRepository.findOne({
      where: { userId },
    });
    return balance ? balance.amount : 0;
  }
}
