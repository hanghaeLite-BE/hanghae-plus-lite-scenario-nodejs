/**
 * 좌석 임시 배정 유스케이스
 * 토큰 검증 후 좌석을 임시로 배정
 * 
 * [경계 흐림 포인트]
 * 이 함수에서는 포트 인터페이스를 사용하지만,
 * controller에서 직접 repository를 주입받아 쓸 수도 있게 둠
 */

import { ReserveSeatCommand } from '../dtos/reserve-seat.command';
import { ReserveSeatResult } from '../dtos/reserve-seat.result';
import { IReservationTokenRepository } from '../../domain/ports/reservation-token.repository';
import { ISeatReservationRepository } from '../../domain/ports/seat-reservation.repository';
import { ISeatRepository } from '../../domain/ports/seat.repository';
import { SeatReservation, SeatReservationStatus } from '../../domain/entities/seat-reservation.entity';

export class ReserveSeatUseCase {
  constructor(
    private tokenRepository: IReservationTokenRepository,
    private seatReservationRepository: ISeatReservationRepository,
    private seatRepository: ISeatRepository,
  ) {}

  async execute(command: ReserveSeatCommand): Promise<ReserveSeatResult> {
    // 1. 토큰 검증
    const token = await this.tokenRepository.findByToken(command.token);
    if (!token) {
      throw new Error('Invalid token');
    }

    if (!token.isActive()) {
      throw new Error('Token expired or already used');
    }

    if (token.userId !== command.userId || token.concertId !== command.concertId) {
      throw new Error('Token does not match user or concert');
    }

    // 2. 좌석 조회
    const seat = await this.seatRepository.findById(
      command.seatId,
      command.concertId,
    );
    if (!seat) {
      throw new Error(`Seat ${command.seatId} not found`);
    }

    // 3. 좌석이 이미 예약되었는지 확인
    const existingReservation = await this.seatReservationRepository.findActiveBySeatId(
      command.seatId,
    );
    if (existingReservation) {
      throw new Error(`Seat ${command.seatId} is already reserved`);
    }

    // 4. 임시 좌석 배정 생성 (5분 후 만료)
    const now = new Date();
    const reservedUntil = new Date(now.getTime() + 5 * 60 * 1000);

    const seatReservation = new SeatReservation(
      0, // 신규이므로 임시 ID
      command.userId,
      command.seatId,
      command.concertId,
      SeatReservationStatus.TEMPORARY,
      reservedUntil,
      now,
      now,
    );

    const savedReservation = await this.seatReservationRepository.save(
      seatReservation,
    );

    // 5. 토큰을 USED로 표시
    token.markAsUsed();
    await this.tokenRepository.save(token);

    return new ReserveSeatResult(
      savedReservation.id,
      savedReservation.userId,
      savedReservation.seatId,
      savedReservation.concertId,
      savedReservation.reservedUntil,
    );
  }
}
