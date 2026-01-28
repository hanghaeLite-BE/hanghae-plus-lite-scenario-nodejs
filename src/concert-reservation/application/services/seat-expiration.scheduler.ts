/**
 * STEP5: 예약 만료 스케줄러 서비스
 * 
 * 목적: 주기적으로 만료된 임시 예약(RESERVED)을 정리하여 좌석을 AVAILABLE로 복구
 * 
 * 특징:
 * - INowProvider를 주입받아 시간 제어 가능 (테스트용)
 * - SOLD 상태는 절대 건드리지 않음 (결제 완료 상태)
 * - 시간 조정 없이 현재 시간으로 실행하면 실제 환경에서도 동작
 */
import { Injectable } from "@nestjs/common";
import { ISeatRepository } from "../../domain/ports/seat.repository";
import { INowProvider } from "../../domain/ports/now.provider";

@Injectable()
export class SeatExpirationScheduler {
  constructor(
    private seatRepository: ISeatRepository,
    private nowProvider: INowProvider,
  ) {}

  /**
   * 만료된 예약 좌석 정리
   * 실제 환경에서는 Cron으로 5분마다 실행
   * 테스트에서는 수동으로 호출 가능
   */
  async releaseExpiredReservations(): Promise<number> {
    const now = this.nowProvider.now();
    const released = await this.seatRepository.releaseExpiredReservations(now);
    return released;
  }
}
