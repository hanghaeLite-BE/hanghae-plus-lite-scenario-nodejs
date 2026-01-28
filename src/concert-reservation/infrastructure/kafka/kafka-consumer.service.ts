/**
 * KafkaConsumerService
 * 
 * "concert.reservation.completed.v1" 토픽에서 메시지를 수신하고
 * DataPlatformClient를 통해 외부 API를 호출하는 Consumer
 * 
 * STEP9: 개선된 사례
 * - 멱등성: eventId 기반 중복 감지 (in-memory Set)
 * - 실패 처리: DLQ 토픽으로 전달 + eventId/reservationId 로그
 * - Topic: concert.reservation.completed.v1
 * - DLQ Topic: concert.reservation.completed.dlq.v1
 */

import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Kafka, Consumer, Producer } from 'kafkajs';
import { KafkaConfig } from './kafka.config';
import { DataPlatformClient, ReservationEventPayload } from '../external/data-platform/data-platform.client';

interface KafkaMessage {
  eventId: string;
  reservationId: number;
  userId: number;
  concertId: number;
  seatId: number;
  paidAmount: number;
  occurredAt: string;
}

@Injectable()
export class KafkaConsumerService implements OnModuleInit, OnModuleDestroy {
  private kafka: Kafka;
  private consumer: Consumer;
  private producer: Producer;  // DLQ 메시지 전송용
  private isConnected = false;
  private isSubscribed = false;

  // 토픽 상수화 (버전 포함)
  private readonly TOPIC_RESERVATION_COMPLETED =
    process.env.KAFKA_TOPIC_RESERVATION_COMPLETED ||
    'concert.reservation.completed.v1';
  private readonly TOPIC_DLQ =
    'concert.reservation.completed.dlq.v1';

  // 멱등성을 위한 처리된 eventId 저장
  // 주의: 애플리케이션 재시작 시 메모리 초기화됨
  // 프로덕션: 별도 DB 테이블 (processed_events) 사용 권장
  private readonly processedEventIds = new Set<string>();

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
    this.producer = this.kafka.producer({
      allowAutoTopicCreation: true,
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
      await this.producer.connect();  // DLQ Producer 연결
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
      await this.producer.disconnect();
      this.isConnected = false;
      this.isSubscribed = false;
      console.log('[KafkaConsumerService] Consumer disconnected');
    }
  }

  private async subscribe(): Promise<void> {
    if (this.isSubscribed || !this.isConnected) {
      return;
    }

    try {
      console.log(
        `[KafkaConsumerService] Subscribing to topic: ${this.TOPIC_RESERVATION_COMPLETED}`,
      );

      await this.consumer.subscribe({
        topic: this.TOPIC_RESERVATION_COMPLETED,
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
          const payload = JSON.parse(message.value!.toString()) as KafkaMessage;
          const eventId = payload.eventId;
          const reservationId = payload.reservationId;

          try {
            console.log(
              `[KafkaConsumerService] Received message: eventId=${eventId}, reservationId=${reservationId}, partition=${partition}, offset=${message.offset}`,
            );

            // STEP9 개선: 멱등성 검사
            if (this.processedEventIds.has(eventId)) {
              console.log(
                `[KafkaConsumerService] Event ${eventId} already processed, skipping`,
              );
              return;  // 중복이므로 스킵
            }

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
              `[KafkaConsumerService] Calling DataPlatformClient for reservation ${reservationId}`,
            );

            await this.dataPlatformClient.postReservationEvent(eventPayload);

            // 성공 시 처리된 eventId 기록
            this.processedEventIds.add(eventId);

            console.log(
              `[KafkaConsumerService] Successfully processed event ${eventId} for reservation ${reservationId}`,
            );
          } catch (error) {
            // STEP9 개선: 실패 처리 + DLQ
            console.error(
              `[KafkaConsumerService] Error processing event ${eventId} for reservation ${reservationId}:`,
              error,
            );

            // DLQ로 메시지 전달
            try {
              await this.handleFailedMessage(payload);
            } catch (dlqError) {
              console.error(
                `[KafkaConsumerService] Failed to send message to DLQ:`,
                dlqError,
              );
            }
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

  /**
   * STEP9 개선: 실패한 메시지를 DLQ로 전달
   */
  private async handleFailedMessage(payload: KafkaMessage): Promise<void> {
    const dlqMessage = {
      ...payload,
      failedAt: new Date().toISOString(),
      originalTopic: this.TOPIC_RESERVATION_COMPLETED,
    };

    console.log(
      `[KafkaConsumerService] Sending failed message to DLQ: ${this.TOPIC_DLQ}`,
    );

    await this.producer.send({
      topic: this.TOPIC_DLQ,
      messages: [
        {
          key: String(payload.reservationId),
          value: JSON.stringify(dlqMessage),
          headers: {
            'event-id': payload.eventId,
            'failed-timestamp': Date.now().toString(),
          },
        },
      ],
    });

    console.log(
      `[KafkaConsumerService] Message sent to DLQ for eventId: ${payload.eventId}`,
    );
  }
}
