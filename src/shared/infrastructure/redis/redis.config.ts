import Redis from 'ioredis';
import { Injectable } from '@nestjs/common';

/**
 * Redis 클라이언트 팩토리
 */
@Injectable()
export class RedisProvider {
  private client: Redis;

  constructor() {
    this.client = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD,
      db: parseInt(process.env.REDIS_DB || '0', 10),
      enableReadyCheck: false,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 50, 2000),
    });
  }

  getClient(): Redis {
    return this.client;
  }

  async connect(): Promise<void> {
    try {
      await this.client.ping();
    } catch (error) {
      // Redis is not connected, try to connect
      await this.client.connect();
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.client.quit();
    } catch (error) {
      // Already disconnected or error
    }
  }

  async flushDb(): Promise<void> {
    await this.client.flushdb();
  }
}
