/**
 * KafkaModule
 * 
 * Kafka Producer/Consumer를 애플리케이션에 등록하는 모듈
 */

import { Module } from '@nestjs/common';
import { KafkaProducerService } from './kafka-producer.service';
import { KafkaConsumerService } from './kafka-consumer.service';
import { DataPlatformClient } from '../external/data-platform/data-platform.client';

@Module({
  providers: [
    KafkaProducerService,
    DataPlatformClient,
    KafkaConsumerService,
  ],
  exports: [KafkaProducerService, KafkaConsumerService],
})
export class KafkaModule {}
