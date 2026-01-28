/**
 * KafkaProducerService
 * 
 * 예약 완료 이벤트를 Kafka 토픽으로 발행하는 Producer
 * 
 * STEP9: 일반적인 사례 (개선 전)
 * - 메시지 발행만 수행
 * - 멱등성/트랜잭션 처리 없음 (다음 단계에서 개선)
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

  constructor() {
    this.kafka = KafkaConfig.createKafkaClient();
    this.producer = this.kafka.producer({
      allowAutoTopicCreation: true,
      idempotent: false, // STEP9: 일반 사례이므로 멱등성 비활성화
      transactionalId: undefined, // STEP9: 트랜잭션 미사용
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

  async send(
    message: ReservationEventMessage,
  ): Promise<void> {
    if (!this.isConnected) {
      throw new Error('Producer is not connected');
    }

    const topic =
      process.env.KAFKA_TOPIC_RESERVATION_COMPLETED ||
      'concert.reservation.completed';

    try {
      console.log(
        `[KafkaProducerService] Sending message to topic: ${topic}`,
      );
      console.log(
        `[KafkaProducerService] Message content: ${JSON.stringify(message)}`,
      );

      const result = await this.producer.send({
        topic,
        messages: [
          {
            key: String(message.reservationId), // 같은 reservationId → 같은 파티션 (순서 보장)
            value: JSON.stringify(message),
            headers: {
              'correlation-id': message.eventId,
              'timestamp': Date.now().toString(),
            },
          },
        ],
      });

      console.log(
        `[KafkaProducerService] Message sent successfully to partition:`,
        result[0],
      );
    } catch (error) {
      console.error(
        `[KafkaProducerService] Failed to send message to Kafka:`,
        error,
      );
      // STEP9: 일반 사례 - 발행 실패 시 예외 던짐
      // (개선 사례에서는 여기서 Outbox에 저장하거나 재시도 로직 추가)
      throw error;
    }
  }
}
