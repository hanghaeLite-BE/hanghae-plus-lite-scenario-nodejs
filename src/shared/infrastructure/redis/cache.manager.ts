import Redis from 'ioredis';
import { Injectable } from '@nestjs/common';

/**
 * Redis 기반 캐시 매니저
 * 
 * Cache-Aside 패턴:
 * 1. 캐시에서 조회
 * 2. 미스면 DB에서 조회
 * 3. DB 결과를 캐시에 저장
 * 
 * TTL은 설정 가능하고, 패턴 기반 무효화 지원
 */
@Injectable()
export class CacheManager {
  constructor(private redis: Redis) {}

  /**
   * 캐시에서 조회
   */
  async get<T>(key: string): Promise<T | null> {
    const cached = await this.redis.get(key);
    if (!cached) {
      return null;
    }
    try {
      return JSON.parse(cached) as T;
    } catch {
      return null;
    }
  }

  /**
   * 캐시에 저장
   * @param key 캐시 키
   * @param value 저장할 값
   * @param ttlSeconds TTL (초 단위)
   */
  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.redis.setex(key, ttlSeconds, JSON.stringify(value));
  }

  /**
   * 캐시 삭제
   */
  async delete(key: string): Promise<void> {
    await this.redis.del(key);
  }

  /**
   * 패턴 기반 캐시 삭제 (예: "concert:*")
   */
  async deleteByPattern(pattern: string): Promise<void> {
    const keys = await this.redis.keys(pattern);
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
  }

  /**
   * 캐시 존재 여부
   */
  async exists(key: string): Promise<boolean> {
    const result = await this.redis.exists(key);
    return result === 1;
  }
}
