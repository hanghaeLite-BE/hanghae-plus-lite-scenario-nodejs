/**
 * 좌석 저장소 포트 (인터페이스)
 * 인프라 계층에서 구현
 */
import { Seat } from '../entities/seat.entity';

export interface ISeatRepository {
  /**
   * 좌석 ID와 콘서트 ID로 좌석 조회
   */
  findById(seatId: number, concertId: number): Promise<Seat | null>;

  /**
   * 좌석 저장 (상태 변경 등)
   */
  save(seat: Seat): Promise<Seat>;
}
