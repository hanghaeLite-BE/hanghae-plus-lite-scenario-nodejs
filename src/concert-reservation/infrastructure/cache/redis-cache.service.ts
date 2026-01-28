/**
 * Redis 캐시 서비스
 * 
 * [아쉬운 구현 포인트]
 * 1. TTL을 5분 고정값으로 설정
 * 2. 캐시 무효화(invalidation) 미구현
 * 3. 직렬화/역직렬화 오류 시 로그만 남기고 DB fallback (불안정)
 * 4. 만료 정책이 없어서 오래된 데이터가 남을 수 있음
 */

import { Injectable } from '@nestjs/common';
import { createClient, RedisClientType } from 'redis';

@Injectable()
export class RedisCacheService {
  private client: RedisClientType;
  
  // 고정 TTL: 5분 (아쉬운 설정)
  private readonly CACHE_TTL_SECONDS = 5 * 60;

  async onModuleInit() {
    this.client = createClient({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
    } as any);

    this.client.on('error', (err) => console.error('Redis Cache Error', err));
    await this.client.connect();
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit();
    }
  }

  /**
   * 캐시에서 값을 조회한다.
   * 
   * @param key - 캐시 키
   * @returns 캐시된 데이터 또는 null
   */
  async get<T>(key: string): Promise<T | null> {
    try {
      const value = await this.client.get(key);
      if (!value) {
        return null;
      }

      // 불안정한 역직렬화: 오류 시 로그만 남김
      try {
        return JSON.parse(value) as T;
      } catch (parseError) {
        console.error(`Failed to parse cache for key ${key}:`, parseError);
        // 캐시 오류 → DB fallback (불안정)
        return null;
      }
    } catch (error) {
      console.error(`Failed to get cache for key ${key}:`, error);
      return null;
    }
  }

  /**
   * 캐시에 값을 저장한다.
   * 
   * [문제점]
   * - TTL이 고정 5분 (모든 데이터에 같은 TTL)
   * - 캐시 무효화 메커니즘 없음 (변경 시 자동 갱신 안 함)
   * 
   * @param key - 캐시 키
   * @param value - 저장할 값
   * @param ttlSeconds - TTL (기본값 사용하면 고정 5분)
   */
  async set<T>(
    key: string,
    value: T,
    ttlSeconds: number = this.CACHE_TTL_SECONDS,
  ): Promise<void> {
    try {
      const serialized = JSON.stringify(value);
      await this.client.setEx(key, ttlSeconds, serialized);
    } catch (error) {
      // 캐시 쓰기 실패: 조용히 처리 (로그만 남김)
      console.error(`Failed to set cache for key ${key}:`, error);
    }
  }

  /**
   * 캐시를 삭제한다.
   * 
   * [불완전한 구현]
   * - 단순한 키 삭제만 가능
   * - 패턴 삭제나 관련 캐시 일괄 무효화 불가
   */
  async delete(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch (error) {
      console.error(`Failed to delete cache for key ${key}:`, error);
    }
  }

  /**
   * 캐시를 전체 삭제한다. (테스트용)
   */
  async clear(): Promise<void> {
    try {
      await this.client.flushDb();
    } catch (error) {
      console.error(`Failed to clear cache:`, error);
    }
  }
}
