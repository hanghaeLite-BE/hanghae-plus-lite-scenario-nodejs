/**
 * ReservationCompletedEvent
 * 
 * Application Event: 예약이 완벽하게 확정되었음을 알리는 이벤트
 * 
 * - 트랜잭션이 커밋된 "이후"에만 발행됨
 * - 롤백되었다면 이 이벤트는 발행되지 않음
 * - 이벤트는 도메인 트랜잭션과 완전히 분리됨
 */

import { randomUUID } from 'crypto';

export class ReservationCompletedEvent {
  readonly eventId: string;
  readonly reservationId: number;
  readonly userId: number;
  readonly concertId: number;
  readonly seatId: number;
  readonly paidAmount: number;
  readonly occurredAt: Date;
  readonly createdAt: Date;

  constructor(
    reservationId: number,
    userId: number,
    concertId: number,
    seatId: number,
    paidAmount: number,
    occurredAt: Date,
  ) {
    this.eventId = randomUUID();
    this.reservationId = reservationId;
    this.userId = userId;
    this.concertId = concertId;
    this.seatId = seatId;
    this.paidAmount = paidAmount;
    this.occurredAt = occurredAt;
    this.createdAt = new Date();
  }
}
