import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
} from 'typeorm';
import { SeatReservationStatus } from '../../../domain/entities/seat-reservation.entity';

@Entity('seat_reservations')
@Index(['seatId'])
@Index(['userId', 'seatId'])
@Index(['status', 'reservedUntil'])
export class SeatReservationTypeOrmEntity {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column('bigint')
  userId: number;

  @Column('bigint')
  seatId: number;

  @Column('bigint')
  concertId: number;

  @Column('varchar', { length: 50, default: SeatReservationStatus.TEMPORARY })
  status: SeatReservationStatus;

  @Column('datetime')
  reservedUntil: Date;

  @Column('datetime')
  createdAt: Date;

  @Column('datetime')
  updatedAt: Date;
}
