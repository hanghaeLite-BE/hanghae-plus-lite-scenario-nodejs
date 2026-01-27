import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
} from 'typeorm';
import { TokenStatus } from '../../../domain/entities/reservation-token.entity';

@Entity('reservation_tokens')
@Index(['token'], { unique: true })
@Index(['userId', 'concertId'])
export class ReservationTokenTypeOrmEntity {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column('bigint')
  userId: number;

  @Column('bigint')
  concertId: number;

  @Column('varchar', { length: 255 })
  token: string;

  @Column('varchar', { length: 50, default: TokenStatus.ACTIVE })
  status: TokenStatus;

  @Column('datetime')
  createdAt: Date;

  @Column('datetime')
  expiresAt: Date;

  @Column('datetime', { nullable: true })
  usedAt: Date | null;
}
