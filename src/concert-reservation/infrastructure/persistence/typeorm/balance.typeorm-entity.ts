/**
 * Balance TypeORM 엔티티
 * 낙관적 락을 위한 version 컬럼 추가
 */
import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('balances')
export class BalanceTypeOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ type: 'bigint', default: 0 })
  amount: number;

  @Column({ type: 'int', default: 0 })
  version: number;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;
}
