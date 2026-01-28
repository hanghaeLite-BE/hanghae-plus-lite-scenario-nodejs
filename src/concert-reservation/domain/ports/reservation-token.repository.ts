/**
 * 예약 토큰 저장소 포트 (인터페이스)
 * 인프라 계층에서 구현
 */
import { ReservationToken } from '../entities/reservation-token.entity';

export interface IReservationTokenRepository {
  /**
   * 토큰 저장 (신규 발급)
   */
  save(token: ReservationToken): Promise<ReservationToken>;

  /**
   * 토큰 문자열로 조회
   */
  findByToken(token: string): Promise<ReservationToken | null>;

  /**
   * 토큰 ID로 조회
   */
  findById(id: number): Promise<ReservationToken | null>;

  /**
   * 사용자/콘서트 조합으로 활성 토큰 조회
   */
  findActiveByUserIdAndConcertId(userId: number, concertId: number): Promise<ReservationToken | null>;
}
