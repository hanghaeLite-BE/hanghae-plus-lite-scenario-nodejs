/**
 * 예약/결제 결과 DTO
 */
export class ReserveAndPayResult {
  constructor(
    readonly reservationId: number,
    readonly userId: number,
    readonly concertId: number,
    readonly seatId: number,
    readonly paidPrice: number,
  ) {}
}
