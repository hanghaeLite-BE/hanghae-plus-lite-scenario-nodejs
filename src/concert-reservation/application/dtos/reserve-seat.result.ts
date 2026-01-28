/**
 * 좌석 임시 배정 결과 DTO
 */
export class ReserveSeatResult {
  constructor(
    readonly seatReservationId: number,
    readonly userId: number,
    readonly seatId: number,
    readonly concertId: number,
    readonly reservedUntil: Date,
  ) {}
}
