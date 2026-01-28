/**
 * 좌석 도메인 엔티티
 * 프레임워크 의존성 없음 (순수 비즈니스 로직)
 */
export enum SeatStatus {
  AVAILABLE = 'AVAILABLE',
  SOLD = 'SOLD',
}

export class Seat {
  id: number;
  concertId: number;
  seatNumber: string;
  price: number;
  status: SeatStatus;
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
  ) {
    this.id = id;
    this.concertId = concertId;
    this.seatNumber = seatNumber;
    this.price = price;
    this.status = status;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }

  isAvailable(): boolean {
    return this.status === SeatStatus.AVAILABLE;
  }

  markAsSold(): void {
    this.status = SeatStatus.SOLD;
  }
}
