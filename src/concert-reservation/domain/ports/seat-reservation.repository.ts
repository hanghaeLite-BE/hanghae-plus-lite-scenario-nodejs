/**
 * 좌석 임시 예약 저장소 포트 (인터페이스)
 * 인프라 계층에서 구현
 */
import { SeatReservation } from '../entities/seat-reservation.entity';

export interface ISeatReservationRepository {
  /**
   * 좌석 예약 저장 (임시 배정)
   */
  save(seatReservation: SeatReservation): Promise<SeatReservation>;

  /**
   * 좌석 예약 조회
   */
  findById(id: number): Promise<SeatReservation | null>;

  /**
   * 좌석 ID로 활성 임시 예약 조회
   */
  findActiveBySeatId(seatId: number): Promise<SeatReservation | null>;

  /**
   * 사용자 ID와 좌석 ID로 임시 예약 조회
   */
  findByUserIdAndSeatId(userId: number, seatId: number): Promise<SeatReservation | null>;
}
