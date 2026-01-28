/**
 * Reservation TypeORM 엔티티
 */
import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('reservations')
export class ReservationTypeOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column()
  concertId: number;

  @Column()
  seatId: number;

  @Column({ type: 'varchar', length: 50, default: 'CONFIRMED' })
  status: string;

  @Column()
  paidPrice: number;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;
}
