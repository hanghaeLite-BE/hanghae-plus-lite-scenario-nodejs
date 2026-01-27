import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { User } from './user.entity';

export enum PointHistoryType {
  CHARGE = 'CHARGE',
  USE = 'USE',
}

@Entity('points')
export class Point {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount: number;

  @Column({ type: 'enum', enum: PointHistoryType })
  type: PointHistoryType;

  @Column({ nullable: true })
  description: string;

  @ManyToOne(() => User, (user) => user.pointHistory, { eager: true })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column('datetime', { default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;
}
