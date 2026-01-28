/**
 * 예약/결제 커맨드 DTO
 */
export class ReserveAndPayCommand {
  constructor(
    readonly userId: number,
    readonly concertId: number,
    readonly seatId: number,
  ) {}
}
