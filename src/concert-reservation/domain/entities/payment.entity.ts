/**
 * 결제 도메인 엔티티
 */
export enum PaymentStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
}

export class Payment {
  id: number;
  userId: number;
  seatId: number;
  concertId: number;
  amount: number;
  status: PaymentStatus;
  transactionId: string;
  createdAt: Date;
  updatedAt: Date;

  constructor(
    id: number,
    userId: number,
    seatId: number,
    concertId: number,
    amount: number,
    status: PaymentStatus,
    transactionId: string,
    createdAt: Date,
    updatedAt: Date,
  ) {
    this.id = id;
    this.userId = userId;
    this.seatId = seatId;
    this.concertId = concertId;
    this.amount = amount;
    this.status = status;
    this.transactionId = transactionId;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }

  markAsSuccess(): void {
    this.status = PaymentStatus.SUCCESS;
  }

  markAsFailed(): void {
    this.status = PaymentStatus.FAILED;
  }
}
