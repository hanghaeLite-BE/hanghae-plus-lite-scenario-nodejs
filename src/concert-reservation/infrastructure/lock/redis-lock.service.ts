/**
 * Redis 분산락 서비스
 * 
 * [아쉬운 구현 포인트]
 * 1. 각 요청마다 별도의 락을 잡지만, 여러 좌석이 걸린 요청도 첫 번째 좌석만 락잠금
 * 2. TTL이 고정 3초로 설정 (너무 짧을 수 있음)
 * 3. 락 획득 시 value="lock" 상수 사용 (소유자 추적 불가)
 * 4. 락 해제 시 소유자 검증 없음 (다른 요청이 락을 가져갔어도 삭제 가능)
 * 5. TTL 만료 후 자동 삭제되므로 경합 가능
 */

import { Injectable } from '@nestjs/common';
import { createClient, RedisClientType } from 'redis';

@Injectable()
export class RedisLockService {
  private client: RedisClientType;
  
  // 고정 TTL: 3초 (아쉬운 설정)
  private readonly LOCK_TTL_MS = 3000;

  async onModuleInit() {
    this.client = createClient({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
    } as any);

    this.client.on('error', (err) => console.error('Redis Client Error', err));
    await this.client.connect();
  }

  async onModuleDestroy() {
    if (this.client) {
      await this.client.quit();
    }
  }

  /**
   * 리소스에 대해 분산락을 획득한다.
   * 
   * [불완전한 구현]
   * - 키 구성: lock:seat:{seatId} (concertId 없음 - 같은 회차의 다른 좌석과 혼동 가능)
   * - value: "lock" (소유자 정보 없음)
   * - TTL: 고정 3초
   * 
   * @param resourceId - 락 대상 리소스 ID (보통 좌석 ID)
   * @returns true면 락 획득 성공, false면 실패
   */
  async acquire(resourceId: string | number): Promise<boolean> {
    const key = `lock:seat:${resourceId}`; // 불완전: concertId 미포함
    const value = 'lock'; // 불완전: 소유자 정보 없음

    try {
      // SET NX PX: 존재하지 않을 때만 설정, PX로 TTL 설정
      const result = await this.client.set(key, value, {
        NX: true,
        PX: this.LOCK_TTL_MS, // 고정 3초
      });

      return result !== null;
    } catch (error) {
      console.error(`Failed to acquire lock for ${resourceId}:`, error);
      return false;
    }
  }

  /**
   * 획득한 분산락을 해제한다.
   * 
   * [위험한 구현]
   * - value 검증 없이 그냥 DEL로 삭제
   * - 락이 만료되고 다른 요청이 획득했다면 그것을 삭제하게 됨
   * 
   * @param resourceId - 락 대상 리소스 ID
   */
  async release(resourceId: string | number): Promise<void> {
    const key = `lock:seat:${resourceId}`;
    try {
      // 위험: 소유자 검증 없이 그냥 삭제
      await this.client.del(key);
    } catch (error) {
      // 주석: TTL 만료 후 다른 요청이 락을 획득했다면,
      // 여기서 그것을 삭제해버리는 문제가 발생할 수 있음
      console.error(`Failed to release lock for ${resourceId}:`, error);
    }
  }

  /**
   * 시간제한 트라이: 지정된 시간 동안만 락 획득 시도
   */
  async acquireWithTimeout(
    resourceId: string | number,
    timeoutMs: number = 5000,
  ): Promise<boolean> {
    const startTime = Date.now();
    const retryIntervalMs = 100;

    while (Date.now() - startTime < timeoutMs) {
      const acquired = await this.acquire(resourceId);
      if (acquired) {
        return true;
      }
      // 재시도 대기
      await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
    }

    return false;
  }
}
