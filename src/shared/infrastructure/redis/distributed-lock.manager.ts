import Redis from 'ioredis';
import { v4 as uuidv4 } from 'uuid';
import { Injectable } from '@nestjs/common';

/**
 * Redis 기반 분산락 매니저
 * 
 * 설계 원칙:
 * 1. 소유자 토큰(UUID)을 사용해 안전한 락 해제
 * 2. WATCH/MULTI 기반 낙관적 트랜잭션으로 해제
 * 3. Lua 스크립트 없음 (코드로 읽히고 유지보수 친화적)
 * 4. TTL은 적절하게(최소 3초 이상, 작업 시간 고려)
 */
@Injectable()
export class DistributedLockManager {
  constructor(private redis: Redis) {}

  /**
   * 락 획득
   * @param key 락 키
   * @param ttlMs TTL (밀리초)
   * @returns 락 소유자 토큰, 또는 null(실패)
   * 
   * 방식: SET key value NX PX ttlMs
   * - NX: key가 없을 때만 set
   * - PX: 밀리초 단위 TTL
   * - value: UUID (소유자 증명 토큰)
   */
  async acquire(key: string, ttlMs: number): Promise<string | null> {
    const ownerToken = uuidv4();
    const result = await (this.redis as any).set(
      key,
      ownerToken,
      'PX',
      ttlMs,
      'NX',
    );
    
    if (result === 'OK') {
      return ownerToken;
    }
    return null;
  }

  /**
   * 락 해제 (WATCH/MULTI 기반 안전 해제)
   * @param key 락 키
   * @param ownerToken 락 소유자 토큰
   * @returns 성공 여부
   * 
   * 흐름:
   * 1. WATCH key - key 감시 시작
   * 2. GET key === ownerToken 확인
   * 3. 맞으면 MULTI -> DEL key -> EXEC
   * 4. 틀리면 UNWATCH하고 실패 반환
   * 5. EXEC 실패(key 변경됨) 시 재시도
   */
  async release(key: string, ownerToken: string): Promise<boolean> {
    const maxRetries = 3;
    let retries = 0;

    while (retries < maxRetries) {
      try {
        // 1. 락 감시 시작
        await this.redis.watch(key);

        // 2. 현재 값 확인
        const currentOwner = await this.redis.get(key);

        // 내가 소유한 락이 아니면 해제 불가
        if (currentOwner !== ownerToken) {
          await this.redis.unwatch();
          return false;
        }

        // 3. 트랜잭션 시작 및 실행
        const result = await this.redis
          .multi()
          .del(key)
          .exec();

        // exec()가 null이면 WATCH 중인 key가 변경됨 (재시도)
        if (result === null) {
          retries++;
          continue;
        }

        // 성공
        return true;
      } catch (error) {
        await this.redis.unwatch();
        throw error;
      }
    }

    // 최대 재시도 초과
    return false;
  }

  /**
   * 지정된 패턴의 모든 키 삭제 (캐시나 테스트 초기화용)
   * @param pattern 키 패턴 (예: "lock:*")
   */
  async deleteByPattern(pattern: string): Promise<void> {
    const keys = await this.redis.keys(pattern);
    if (keys.length > 0) {
      await this.redis.del(...keys);
    }
  }

  /**
   * 특정 키 존재 여부 확인
   */
  async exists(key: string): Promise<boolean> {
    const result = await this.redis.exists(key);
    return result === 1;
  }

  /**
   * 특정 키의 값 조회 (테스트용)
   */
  async get(key: string): Promise<string | null> {
    return await this.redis.get(key);
  }
}
