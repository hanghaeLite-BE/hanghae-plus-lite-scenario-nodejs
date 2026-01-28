/**
 * ReservationEventHandler
 * 
 * Application Event Listener: ReservationCompletedEvent를 처리
 * 
 * - 도메인 트랜잭션과 독립적으로 동작
 * - 트랜잭션이 커밋된 후에만 호출됨
 * - 관심사 분리: 도메인 로직은 UseCase에 있고, 외부 전송은 여기서만 담당
 * - 실패해도 도메인 트랜잭션에 영향 없음
 */

import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ReservationCompletedEvent } from '../reservation-completed.event';
import { IDataPlatformClient } from '../../../infrastructure/external/data-platform/data-platform.client';
import { ReservationEventPayload } from '../../../infrastructure/external/data-platform/data-platform.client';

@Injectable()
export class ReservationEventHandler {
  constructor(private dataPlatformClient: IDataPlatformClient) {}

  /**
   * ReservationCompletedEvent 핸들러
   * 
   * 이 메서드는:
   * 1. 도메인 트랜잭션이 커밋된 "이후"에 호출됨
   * 2. 비동기로 실행 가능 (NestJS @OnEvent는 기본 동기이지만 async 지원)
   * 3. 실패해도 도메인 트랜잭션에 영향 없음
   */
  @OnEvent('reservation.completed')
  async handleReservationCompleted(
    event: ReservationCompletedEvent,
  ): Promise<void> {
    try {
      const payload: ReservationEventPayload = {
        reservationId: event.reservationId,
        userId: event.userId,
        concertId: event.concertId,
        seatId: event.seatId,
        paidAmount: event.paidAmount,
        occurredAt: event.occurredAt,
      };

      console.log(
        `[ReservationEventHandler] Processing event ${event.eventId} for reservation ${event.reservationId}`,
      );

      // 플랫폼으로 데이터 전송
      // 이 호출이 실패해도 예약은 이미 DB에 커밋되어 있음
      await this.dataPlatformClient.postReservationEvent(payload);

      console.log(
        `[ReservationEventHandler] Successfully sent event ${event.eventId} to data platform`,
      );
    } catch (error) {
      // 좋은 패턴 - 실패 로그에 eventId와 reservationId 포함
      // 이렇게 하면 운영 팀이 어떤 예약의 플랫폼 전송이 실패했는지 추적 가능
      console.error(
        `[ReservationEventHandler] Failed to send event ${event.eventId} for reservation ${event.reservationId} to data platform:`,
        error,
      );
      // 여기서 실패 로그를 기반으로 재시도 구성 가능
    }
  }
}
