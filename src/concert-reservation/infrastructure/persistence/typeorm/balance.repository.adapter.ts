/**
 * Balance Repository Adapter
 * STEP5: SELECT FOR UPDATE를 이용한 동시성 제어 추가
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { IBalanceRepository } from '../../../domain/ports/balance.repository';
import { Balance } from '../../../domain/entities/balance.entity';
import { BalanceTypeOrmEntity } from './balance.typeorm-entity';

@Injectable()
export class BalanceRepositoryAdapter implements IBalanceRepository {
  constructor(
    @InjectRepository(BalanceTypeOrmEntity)
    private balanceRepository: Repository<BalanceTypeOrmEntity>,
    private dataSource: DataSource,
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

  /**
   * SELECT FOR UPDATE를 이용한 동시성 제어 잔액 차감
   * 
   * 동시성 이슈 해결:
   * - 트랜잭션 시작 → FOR UPDATE로 행 잠금 → 잔액 확인 → 차감 → 저장 → 커밋
   * - 동시에 같은 사용자의 행을 수정하려는 다른 트랜잭션은 대기
   * 
   * @param userId - 사용자 ID
   * @param amount - 차감 금액
   * @returns true이면 차감 성공, false이면 잔액 부족
   */
  async deductWithLock(userId: number, amount: number): Promise<boolean> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // SELECT FOR UPDATE: balance 행을 잠금
      const balance = await queryRunner.manager
        .createQueryBuilder(BalanceTypeOrmEntity, 'balance')
        .setLock('pessimistic_write')
        .where('balance.userId = :userId', { userId })
        .getOne();

      if (!balance) {
        await queryRunner.rollbackTransaction();
        return false;
      }

      // 잔액 확인
      if (balance.amount < amount) {
        await queryRunner.rollbackTransaction();
        return false;
      }

      // 잔액 차감
      balance.amount -= amount;
      balance.updatedAt = new Date();

      // 저장
      await queryRunner.manager.save(balance);

      await queryRunner.commitTransaction();
      return true;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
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
