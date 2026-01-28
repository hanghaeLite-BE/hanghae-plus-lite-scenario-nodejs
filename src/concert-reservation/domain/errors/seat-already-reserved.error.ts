/**
 * 좌석이 이미 예약되었을 때 발생하는 에러
 */
export class SeatAlreadyReservedError extends Error {
  constructor(seatId: number) {
    super(`Seat ${seatId} is already reserved or sold`);
    this.name = 'SeatAlreadyReservedError';
  }
}
