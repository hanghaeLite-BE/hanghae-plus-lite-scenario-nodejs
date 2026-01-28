/**
 * 임시 좌석 예약 엔티티
 * 좌석 예약 중 상태를 추적하기 위해 사용
 * 만료 시간 도과 시 다시 AVAILABLE로 돌아갈 수 있음
 */
export enum SeatReservationStatus {
  TEMPORARY = 'TEMPORARY', // 임시 배정 중
  CONFIRMED = 'CONFIRMED', // 결제 완료 (최종 예약)
  EXPIRED = 'EXPIRED', // 만료됨
  CANCELLED = 'CANCELLED', // 취소됨
}

export class SeatReservation {
  id: number;
  userId: number;
  seatId: number;
  concertId: number;
  status: SeatReservationStatus;
  reservedUntil: Date; // 만료 시간
  createdAt: Date;
  updatedAt: Date;

  constructor(
    id: number,
    userId: number,
    seatId: number,
    concertId: number,
    status: SeatReservationStatus,
    reservedUntil: Date,
    createdAt: Date,
    updatedAt: Date,
  ) {
    this.id = id;
    this.userId = userId;
    this.seatId = seatId;
    this.concertId = concertId;
    this.status = status;
    this.reservedUntil = reservedUntil;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }

  isExpired(): boolean {
    return this.status === SeatReservationStatus.TEMPORARY &&
      new Date() > this.reservedUntil;
  }

  isValid(): boolean {
    return this.status === SeatReservationStatus.TEMPORARY && !this.isExpired();
  }

  markAsConfirmed(): void {
    this.status = SeatReservationStatus.CONFIRMED;
  }
}
