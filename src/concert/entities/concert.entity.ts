/**
 * Concert TypeORM 엔티티 (레이어드 아키텍처)
 */
import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('concerts')
export class ConcertEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column()
  artist: string;

  @Column()
  venue: string;

  @Column()
  date: Date;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @Column({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt: Date;
}
