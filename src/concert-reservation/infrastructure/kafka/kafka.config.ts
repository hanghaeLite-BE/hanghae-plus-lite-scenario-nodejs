/**
 * Kafka Configuration
 * 
 * KafkaJS 클라이언트 설정
 */

import { Kafka, logLevel } from 'kafkajs';

export class KafkaConfig {
  static createKafkaClient(): Kafka {
    const brokers = (
      process.env.KAFKA_BROKERS ||
      'localhost:9092,localhost:9093,localhost:9094'
    ).split(',');

    return new Kafka({
      clientId: 'concert-reservation-service',
      brokers: brokers,
      logLevel: logLevel.DEBUG,
      logCreator: (level) => ({ namespace, level, label, log }) => {
        const { message, ...extra } = log;
        console.log(
          `[Kafka ${label}] ${namespace} - ${message}`,
          extra,
        );
      },
      retry: {
        maxRetryTime: 30000,
        initialRetryTime: 300,
        multiplier: 2,
        retries: 5,
      },
      connectionTimeout: 10000,
      requestTimeout: 30000,
    });
  }
}
