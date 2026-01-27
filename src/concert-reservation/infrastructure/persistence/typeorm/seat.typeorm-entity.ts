/**
 * Seat TypeORM 엔티티
 * 데이터베이스 스키마 정의
 * 
 * 임시 좌석 배정: RESERVED 상태에 reservedUntil 시간이 지나면 다시 AVAILABLE이 될 수 있음
 */
import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity('seats')
@Index(['concertId', 'status'])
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

  @Column({
    type: 'datetime',
    nullable: true,
    comment: '좌석 예약 만료 시간 (RESERVED 상태일 때만 의미)',
  })
  reservedUntil: Date | null;

  @Column({ type: 'int', nullable: true, comment: '예약자 ID' })
  reservedByUserId: number | null;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;
}
