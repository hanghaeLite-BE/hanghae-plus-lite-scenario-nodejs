/**
 * 예약 도메인 엔티티
 */
export enum ReservationStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  CANCELLED = 'CANCELLED',
}

export class Reservation {
  id: number;
  userId: number;
  concertId: number;
  seatId: number;
  status: ReservationStatus;
  paidPrice: number;
  createdAt: Date;
  updatedAt: Date;

  constructor(
    id: number,
    userId: number,
    concertId: number,
    seatId: number,
    status: ReservationStatus,
    paidPrice: number,
    createdAt: Date,
    updatedAt: Date,
  ) {
    this.id = id;
    this.userId = userId;
    this.concertId = concertId;
    this.seatId = seatId;
    this.status = status;
    this.paidPrice = paidPrice;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }
}
