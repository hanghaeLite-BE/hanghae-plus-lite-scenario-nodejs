/**
 * 예약 저장소 포트 (인터페이스)
 */
import { Reservation } from '../entities/reservation.entity';

export interface IReservationRepository {
  /**
   * 예약 저장
   */
  save(reservation: Reservation): Promise<Reservation>;
}
