/**
 * KafkaConsumerService
 * 
 * "concert.reservation.completed" 토픽에서 메시지를 수신하고
 * DataPlatformClient를 통해 외부 API를 호출하는 Consumer
 * 
 * STEP9: 일반적인 사례 (개선 전)
 * - 메시지 수신 후 즉시 DataPlatformClient 호출
 * - 실패 시 재시도/DLQ 없음 (다음 단계에서 개선)
 */

import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Kafka, Consumer } from 'kafkajs';
import { KafkaConfig } from './kafka.config';
import { DataPlatformClient, ReservationEventPayload } from '../external/data-platform/data-platform.client';

@Injectable()
export class KafkaConsumerService implements OnModuleInit, OnModuleDestroy {
  private kafka: Kafka;
  private consumer: Consumer;
  private isConnected = false;
  private isSubscribed = false;

  constructor(private dataPlatformClient: DataPlatformClient) {
    this.kafka = KafkaConfig.createKafkaClient();
    this.consumer = this.kafka.consumer({
      groupId:
        process.env.KAFKA_CONSUMER_GROUP_ID ||
        'concert-reservation-consumer-group',
      allowAutoTopicCreation: true,
      sessionTimeout: 30000,
      heartbeatInterval: 10000,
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
      await this.consumer.connect();
      this.isConnected = true;
      console.log('[KafkaConsumerService] Consumer connected successfully');

      // 모듈 초기화 후 자동으로 구독 시작
      await this.subscribe();
    } catch (error) {
      console.error('[KafkaConsumerService] Failed to connect consumer:', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.isConnected) {
      if (this.isSubscribed) {
        await this.consumer.disconnect();
      }
      this.isConnected = false;
      this.isSubscribed = false;
      console.log('[KafkaConsumerService] Consumer disconnected');
    }
  }

  private async subscribe(): Promise<void> {
    if (this.isSubscribed || !this.isConnected) {
      return;
    }

    const topic =
      process.env.KAFKA_TOPIC_RESERVATION_COMPLETED ||
      'concert.reservation.completed';

    try {
      console.log(
        `[KafkaConsumerService] Subscribing to topic: ${topic}`,
      );

      await this.consumer.subscribe({
        topic,
        fromBeginning: false,
      });

      this.isSubscribed = true;

      // 메시지 수신 시작
      await this.startConsuming();
    } catch (error) {
      console.error(
        '[KafkaConsumerService] Failed to subscribe to topic:',
        error,
      );
      throw error;
    }
  }

  private async startConsuming(): Promise<void> {
    try {
      await this.consumer.run({
        eachMessage: async ({ topic, partition, message }) => {
          try {
            console.log(
              `[KafkaConsumerService] Received message: topic=${topic}, partition=${partition}, offset=${message.offset}`,
            );

            // 메시지 파싱
            const payload = JSON.parse(message.value!.toString());
            console.log(
              `[KafkaConsumerService] Parsed payload:`,
              JSON.stringify(payload),
            );

            // DataPlatformClient 호출
            const eventPayload: ReservationEventPayload = {
              reservationId: payload.reservationId,
              userId: payload.userId,
              concertId: payload.concertId,
              seatId: payload.seatId,
              paidAmount: payload.paidAmount,
              occurredAt: new Date(payload.occurredAt),
            };

            console.log(
              `[KafkaConsumerService] Calling DataPlatformClient for reservation ${payload.reservationId}`,
            );

            await this.dataPlatformClient.postReservationEvent(eventPayload);

            console.log(
              `[KafkaConsumerService] Successfully processed event for reservation ${payload.reservationId}`,
            );
          } catch (error) {
            // STEP9: 일반 사례 - 메시지 처리 실패 로그 남김
            // 메시지는 Kafka에 남아있으므로 나중에 재처리 가능
            // (개선 사례에서는 DLQ로 이동 또는 재시도 정책 적용)
            console.error(
              `[KafkaConsumerService] Error processing message from partition ${partition}:`,
              error,
            );
            // 지금은 에러를 무시하고 계속 진행 (메시지 손실 위험)
            // throw error; // 이 주석을 풀면 리밸런싱 발생
          }
        },
        partitionsConsumedConcurrently: 1,
        autoCommit: true,
      });
    } catch (error) {
      console.error('[KafkaConsumerService] Error during message consumption:', error);
      throw error;
    }
  }
}
