/**
 * 결제 저장소 어댑터
 * Domain Port의 구현체
 */

import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaymentTypeOrmEntity } from './payment.typeorm-entity';
import { Payment } from '../../../domain/entities/payment.entity';
import { IPaymentRepository } from '../../../domain/ports/payment.repository';

@Injectable()
export class PaymentRepositoryAdapter implements IPaymentRepository {
  constructor(
    @InjectRepository(PaymentTypeOrmEntity)
    private readonly typeormRepository: Repository<PaymentTypeOrmEntity>,
  ) {}

  async save(payment: Payment): Promise<Payment> {
    const entity = this.typeormRepository.create({
      id: payment.id === 0 ? undefined : payment.id,
      userId: payment.userId,
      seatId: payment.seatId,
      concertId: payment.concertId,
      amount: payment.amount,
      status: payment.status,
      transactionId: payment.transactionId,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    });

    const saved = await this.typeormRepository.save(entity);
    return new Payment(
      saved.id,
      saved.userId,
      saved.seatId,
      saved.concertId,
      saved.amount,
      saved.status,
      saved.transactionId,
      saved.createdAt,
      saved.updatedAt,
    );
  }

  async findById(id: number): Promise<Payment | null> {
    const entity = await this.typeormRepository.findOne({
      where: { id },
    });
    if (!entity) return null;
    return new Payment(
      entity.id,
      entity.userId,
      entity.seatId,
      entity.concertId,
      entity.amount,
      entity.status,
      entity.transactionId,
      entity.createdAt,
      entity.updatedAt,
    );
  }

  async findByUserIdAndSeatId(
    userId: number,
    seatId: number,
  ): Promise<Payment | null> {
    const entity = await this.typeormRepository.findOne({
      where: { userId, seatId },
    });
    if (!entity) return null;
    return new Payment(
      entity.id,
      entity.userId,
      entity.seatId,
      entity.concertId,
      entity.amount,
      entity.status,
      entity.transactionId,
      entity.createdAt,
      entity.updatedAt,
    );
  }
}
