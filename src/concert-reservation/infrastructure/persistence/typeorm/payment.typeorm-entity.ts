import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
} from 'typeorm';
import { PaymentStatus } from '../../../domain/entities/payment.entity';

@Entity('payments')
@Index(['userId', 'seatId'], { unique: true })
@Index(['transactionId'], { unique: true })
export class PaymentTypeOrmEntity {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column('bigint')
  userId: number;

  @Column('bigint')
  seatId: number;

  @Column('bigint')
  concertId: number;

  @Column('decimal', { precision: 10, scale: 2 })
  amount: number;

  @Column('varchar', { length: 50, default: PaymentStatus.PENDING })
  status: PaymentStatus;

  @Column('varchar', { length: 255 })
  transactionId: string;

  @Column('datetime')
  createdAt: Date;

  @Column('datetime')
  updatedAt: Date;
}
