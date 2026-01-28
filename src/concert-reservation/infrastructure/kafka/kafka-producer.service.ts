/**
 * KafkaProducerService
 * 
 * 예약 완료 이벤트를 Kafka 토픽으로 발행하는 Producer
 * 
 * STEP9: 개선된 사례
 * - Topic: concert.reservation.completed.v1 (버전 포함)
 * - Key: reservationId (파티션 정렬 목적 + 순서 보장)
 * - Payload: eventId 포함 (멱등성 추적)
 * - Headers: eventId (correlation ID)
 */

import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Kafka, Producer } from 'kafkajs';
import { KafkaConfig } from './kafka.config';

export interface ReservationEventMessage {
  eventId: string;
  reservationId: number;
  userId: number;
  concertId: number;
  seatId: number;
  paidAmount: number;
  occurredAt: Date;
}

@Injectable()
export class KafkaProducerService implements OnModuleInit, OnModuleDestroy {
  private kafka: Kafka;
  private producer: Producer;
  private isConnected = false;

  // STEP9 개선: 토픽 이름 상수화 (버전 포함)
  private readonly TOPIC_RESERVATION_COMPLETED =
    process.env.KAFKA_TOPIC_RESERVATION_COMPLETED ||
    'concert.reservation.completed.v1';

  constructor() {
    this.kafka = KafkaConfig.createKafkaClient();
    this.producer = this.kafka.producer({
      allowAutoTopicCreation: true,
      idempotent: false,
      transactionalId: undefined,
      maxInFlightRequests: 5,
    });
  }

  async onModuleInit(): Promise<void> {
    if (!this.isConnected) {
      await this.connect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.disconnect();
  }

  async connect(): Promise<void> {
    try {
      await this.producer.connect();
      this.isConnected = true;
      console.log('[KafkaProducerService] Producer connected successfully');
    } catch (error) {
      console.error('[KafkaProducerService] Failed to connect producer:', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.isConnected) {
      await this.producer.disconnect();
      this.isConnected = false;
      console.log('[KafkaProducerService] Producer disconnected');
    }
  }

  /**
   * 메시지 발행
   * 
   * STEP9 개선사항:
   * - key: reservationId로 고정 (같은 예약 ID는 같은 파티션 → 순서 보장)
   * - headers: eventId를 correlation ID로 포함 (멱등성 추적)
   * - topic: v1 버전 명시
   */
  async send(
    message: ReservationEventMessage,
  ): Promise<void> {
    if (!this.isConnected) {
      throw new Error('Producer is not connected');
    }

    try {
      console.log(
        `[KafkaProducerService] Sending message to topic: ${this.TOPIC_RESERVATION_COMPLETED}`,
      );
      console.log(
        `[KafkaProducerService] eventId: ${message.eventId}, reservationId: ${message.reservationId}`,
      );

      const result = await this.producer.send({
        topic: this.TOPIC_RESERVATION_COMPLETED,
        messages: [
          {
            // STEP9 개선: key를 reservationId로 명확화
            // → 같은 예약 ID의 메시지는 항상 같은 파티션에 배치
            // → 파티션 내에서 순서 보장 가능
            key: String(message.reservationId),
            value: JSON.stringify(message),
            headers: {
              // eventId를 correlation-id로 전달
              // Consumer에서 멱등성 검사 시 사용
              'event-id': message.eventId,
              'timestamp': Date.now().toString(),
            },
          },
        ],
      });

      console.log(
        `[KafkaProducerService] Message sent successfully to partition: ${result[0].partition}`,
      );
    } catch (error) {
      console.error(
        `[KafkaProducerService] Failed to send message to Kafka:`,
        error,
      );
      throw error;
    }
  }
}
