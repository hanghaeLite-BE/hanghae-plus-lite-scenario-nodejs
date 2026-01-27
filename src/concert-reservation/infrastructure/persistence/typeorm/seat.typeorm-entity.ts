/**
 * Seat TypeORM 엔티티
 * 데이터베이스 스키마 정의
 */
import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('seats')
export class SeatTypeOrmEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  concertId: number;

  @Column()
  seatNumber: string;

  @Column()
  price: number;

  @Column({ type: 'varchar', length: 50, default: 'AVAILABLE' })
  status: string;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;
}
