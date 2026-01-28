/**
 * 좌석 임시 배정 커맨드 DTO
 */
export class ReserveSeatCommand {
  constructor(
    readonly userId: number,
    readonly concertId: number,
    readonly seatId: number,
    readonly token: string,
  ) {}
}
