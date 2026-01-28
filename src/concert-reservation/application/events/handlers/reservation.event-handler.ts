/**
 * ReservationEventHandler
 * 
 * Application Event Listener: ReservationCompletedEvent를 처리
 * 
 * - 도메인 트랜잭션과 독립적으로 동작
 * - 트랜잭션이 커밋된 후에만 호출됨
 * - 관심사 분리: 도메인 로직은 UseCase에 있고, 외부 전송은 여기서만 담당
 * - 실패해도 도메인 트랜잭션에 영향 없음
 * 
 * STEP9: Kafka를 이용한 비동기 처리
 * - 이전: ReservationEventHandler → DataPlatformClient (동기 HTTP 호출)
 * - 현재: ReservationEventHandler → KafkaProducerService (비동기 메시지 발행)
 *        → KafkaConsumerService → DataPlatformClient (별도 프로세스)
 */

import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ReservationCompletedEvent } from '../reservation-completed.event';
import { KafkaProducerService } from '../../../infrastructure/kafka/kafka-producer.service';
import { ReservationEventMessage } from '../../../infrastructure/kafka/kafka-producer.service';

@Injectable()
export class ReservationEventHandler {
  constructor(private kafkaProducerService: KafkaProducerService) {}

  /**
   * ReservationCompletedEvent 핸들러
   * 
   * 이 메서드는:
   * 1. 도메인 트랜잭션이 커밋된 "이후"에 호출됨
   * 2. 메시지를 Kafka 토픽으로 발행 (빠름, 즉시 반환)
   * 3. 실제 외부 API 호출은 Consumer가 별도로 처리
   * 4. 실패해도 도메인 트랜잭션에 영향 없음
   */
  @OnEvent('reservation.completed')
  async handleReservationCompleted(
    event: ReservationCompletedEvent,
  ): Promise<void> {
    try {
      const message: ReservationEventMessage = {
        eventId: event.eventId,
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

      // STEP9: Kafka로 메시지 발행 (즉시 반환)
      await this.kafkaProducerService.send(message);

      console.log(
        `[ReservationEventHandler] Successfully sent event ${event.eventId} to kafka`,
      );
    } catch (error) {
      // 에러 로깅 - 메시지 발행 실패
      // STEP9: 일반 사례에서는 여기서 예외를 던짐
      // (개선 사례에서는 Outbox에 저장하거나 재시도 정책 추가)
      console.error(
        `[ReservationEventHandler] Failed to send event ${event.eventId} for reservation ${event.reservationId} to kafka:`,
        error,
      );
      // 메시지 발행 실패는 로그만 남기고 예약은 이미 DB에 커밋되어 있음
    }
  }
}
