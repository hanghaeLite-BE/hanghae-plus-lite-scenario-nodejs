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

  /**
   * 조건부로 좌석 예약 (동시 요청 시 한 명만 성공)
   * 
   * @param seatId 예약할 좌석 ID
   * @param concertId 콘서트 ID
   * @param userId 유저 ID
   * @param reservedUntil 예약 만료 시간
   * @param now 현재 시각 (테스트에서 제어 가능)
   * @returns 예약 성공 여부
   * 
   * 조건: status='AVAILABLE' 또는 (status='RESERVED' AND reservedUntil < now)
   * 결과: Update 후 affectedRows==1이면 true, 0이면 false
   */
  reserveConditionally(
    seatId: number,
    concertId: number,
    userId: number,
    reservedUntil: Date,
    now: Date,
  ): Promise<boolean>;

  /**
   * STEP5: 만료된 예약 좌석을 AVAILABLE로 복구
   * 스케줄러에서 주기적으로 호출되어 임시 배정을 정리
   * 
   * @param now 현재 시각 (시간 제어를 위해 매개변수로 받음)
   * @returns 복구된 좌석 개수
   * 
   * 조건: status='RESERVED' AND reservedUntil <= now
   * 결과: 이들 좌석을 AVAILABLE로 변경
   */
  releaseExpiredReservations(now: Date): Promise<number>;
}
