/**
 * Balance Repository Adapter
 * 낙관적 락 사용 - 하지만 충돌 예외 처리가 미흡함 (500으로 터짐)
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

  /**
   * 낙관적 락을 사용한 저장
   * 예외 처리가 미흡하므로 OptimisticLockVersionMismatchError 발생 시 500 에러로 터짐
   * (실제로는 RetryPolicy나 graceful한 에러 응답이 필요)
   */
  async save(balance: Balance): Promise<Balance> {
    const entity = this.toEntity(balance);
    // version 을 증가 (낙관적 락)
    try {
      const saved = await this.balanceRepository.save(entity);
      return this.toDomain(saved);
    } catch (error) {
      // OptimisticLockVersionMismatchError를 catch하지 않음
      // 그냥 500으로 던짐
      throw error;
    }
  }

  /**
   * 조건부 UPDATE로 잔액 차감
   * 
   * @param userId 사용자 ID
   * @param amount 차감할 금액
   * @returns 성공 여부
   * 
   * 문제점: version 체크는 있지만, 실제로는 좋은 동시성 제어가 아님
   * 왜냐하면 balance를 먼저 SELECT한 후 앱 레이어에서 체크하고
   * UPDATE할 때만 version 체크를 하기 때문
   */
  async deductConditionally(
    userId: number,
    amount: number,
    currentVersion: number,
  ): Promise<boolean> {
    const result = await this.balanceRepository
      .createQueryBuilder()
      .update(BalanceTypeOrmEntity)
      .set({
        amount: () => `amount - ${amount}`,
        version: () => `version + 1`,
        updatedAt: new Date(),
      })
      .where('userId = :userId', { userId })
      .andWhere('amount >= :amount', { amount })
      .andWhere('version = :version', { version: currentVersion })
      .execute();

    return result.affected === 1;
  }

  private toDomain(entity: BalanceTypeOrmEntity): Balance {
    return new Balance(
      entity.id,
      entity.userId,
      entity.amount,
      entity.createdAt,
      entity.updatedAt,
      entity.version,
    );
  }

  private toEntity(balance: Balance): BalanceTypeOrmEntity {
    const entity = new BalanceTypeOrmEntity();
    entity.id = balance.id;
    entity.userId = balance.userId;
    entity.amount = balance.amount;
    entity.createdAt = balance.createdAt;
    entity.updatedAt = balance.updatedAt;
    entity.version = balance.version;
    return entity;
  }
}
