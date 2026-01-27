/**
 * 좌석 도메인 엔티티
 * 프레임워크 의존성 없음 (순수 비즈니스 로직)
 */
export enum SeatStatus {
  AVAILABLE = 'AVAILABLE',
  RESERVED = 'RESERVED',
  SOLD = 'SOLD',
}

export class Seat {
  id: number;
  concertId: number;
  seatNumber: string;
  price: number;
  status: SeatStatus;
  reservedUntil?: Date;
  reservedByUserId?: number;
  createdAt: Date;
  updatedAt: Date;

  constructor(
    id: number,
    concertId: number,
    seatNumber: string,
    price: number,
    status: SeatStatus,
    createdAt: Date,
    updatedAt: Date,
    reservedUntil?: Date,
    reservedByUserId?: number,
  ) {
    this.id = id;
    this.concertId = concertId;
    this.seatNumber = seatNumber;
    this.price = price;
    this.status = status;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.reservedUntil = reservedUntil;
    this.reservedByUserId = reservedByUserId;
  }

  isAvailable(): boolean {
    return this.status === SeatStatus.AVAILABLE;
  }

  isReservedOrExpired(now: Date): boolean {
    if (this.status === SeatStatus.AVAILABLE) {
      return false;
    }
    if (this.status === SeatStatus.SOLD) {
      return true;
    }
    // RESERVED 상태일 때
    if (this.reservedUntil && this.reservedUntil < now) {
      return false; // 만료됨
    }
    return true; // 아직 예약 중
  }

  markAsReserved(userId: number, reservedUntil: Date): void {
    this.status = SeatStatus.RESERVED;
    this.reservedByUserId = userId;
    this.reservedUntil = reservedUntil;
  }

  markAsSold(): void {
    this.status = SeatStatus.SOLD;
    this.reservedByUserId = undefined;
    this.reservedUntil = undefined;
  }
}
