import Redis from 'ioredis';
import { IRankingRepository } from '../../../domain/ports/ranking.repository';
import { Ranking } from '../../../domain/entities/ranking.entity';

/**
 * Redis 기반 랭킹 리포지토리 구현 (개선 사례)
 * 
 * 설계:
 * - Ranking Sorted Set: "ranking:soldout_speed:{YYYYMMDD}"
 *   - member: concertId
 *   - score: soldOutDurationMs (짧을수록 상위)
 *   - TTL: 30일
 * 
 * - 시간 기록 (SETNX로 1회만):
 *   - "concert:{concertId}:salesStartAt" (timestamp string)
 *   - "concert:{concertId}:soldOutAt" (timestamp string)
 *   - TTL: 30일
 * 
 * 장점:
 * - Lua 스크립트 불필요 (Redis 기본 명령만 사용)
 * - SETNX로 1회성 보장
 * - DB를 truth로 사용
 */
export class RankingRepositoryAdapter implements IRankingRepository {
  private readonly TTL_SECONDS = 30 * 24 * 60 * 60; // 30일

  constructor(private redisClient: Redis) {}

  /**
   * 판매 시작 시각 기록 (SETNX: 1회만)
   */
  async recordSalesStartAt(
    concertId: number,
    timestamp: Date,
  ): Promise<boolean> {
    const key = this.getSalesStartAtKey(concertId);
    const timestampStr = timestamp.toISOString();

    // SETNX: key가 없으면 값 설정, 있으면 무시
    const result = await this.redisClient.setnx(key, timestampStr);
    
    if (result === 1) {
      // 첫 설정 성공 -> TTL 설정
      await this.redisClient.expire(key, this.TTL_SECONDS);
      return true;
    }

    // 이미 존재 -> 기록 안 함
    return false;
  }

  /**
   * 매진 시각 기록 + 랭킹 추가 (SETNX: 1회만)
   * 
   * 호출자는 이미 DB에서 confirmedCount === totalCount를 확인했음을 보장한다.
   */
  async recordSoldOutAndRanking(
    concertId: number,
    soldOutAt: Date,
    salesStartAt: Date,
  ): Promise<boolean> {
    const soldOutKey = this.getSoldOutAtKey(concertId);
    const soldOutAtStr = soldOutAt.toISOString();

    // SETNX: soldOutAt은 정확히 1회만 기록되어야 함
    const result = await this.redisClient.setnx(soldOutKey, soldOutAtStr);

    if (result === 1) {
      // 첫 기록 성공
      await this.redisClient.expire(soldOutKey, this.TTL_SECONDS);

      // duration 계산
      const durationMs = soldOutAt.getTime() - salesStartAt.getTime();

      // 랭킹 추가 (Sorted Set)
      const today = this.getTodayString();
      const rankingKey = `ranking:soldout_speed:${today}`;

      await this.redisClient.zadd(
        rankingKey,
        durationMs,
        String(concertId),
      );
      await this.redisClient.expire(rankingKey, this.TTL_SECONDS);

      return true;
    }

    // 이미 기록됨 -> 랭킹도 이미 반영됨
    return false;
  }

  /**
   * 상위 N개 랭킹조회 (오늘 기준)
   * 짧은 duration이 상위 -> ZRANGE (오름차순)
   */
  async getTopRankings(limit: number): Promise<Ranking[]> {
    const today = this.getTodayString();
    const rankingKey = `ranking:soldout_speed:${today}`;

    // ZRANGE: 낮은 score 순서대로 조회 (짧은 시간부터)
    const results = await this.redisClient.zrange(
      rankingKey,
      0,
      limit - 1,
      'WITHSCORES',
    );

    // 결과는 [member1, score1, member2, score2, ...] 형태
    const rankings: Ranking[] = [];
    for (let i = 0; i < results.length; i += 2) {
      const concertId = parseInt(results[i], 10);
      const durationMs = parseInt(results[i + 1], 10);
      rankings.push(
        new Ranking(concertId, durationMs),
      );
    }

    return rankings;
  }

  /**
   * 콘서트의 매진 시각 조회
   */
  async getSoldOutAt(concertId: number): Promise<Date | null> {
    const key = this.getSoldOutAtKey(concertId);
    const value = await this.redisClient.get(key);
    return value ? new Date(value) : null;
  }

  /**
   * 콘서트의 판매 시작 시각 조회
   */
  async getSalesStartAt(concertId: number): Promise<Date | null> {
    const key = this.getSalesStartAtKey(concertId);
    const value = await this.redisClient.get(key);
    return value ? new Date(value) : null;
  }

  // 헬퍼 메서드들
  private getSalesStartAtKey(concertId: number): string {
    return `concert:${concertId}:salesStartAt`;
  }

  private getSoldOutAtKey(concertId: number): string {
    return `concert:${concertId}:soldOutAt`;
  }

  private getTodayString(): string {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}${month}${day}`;
  }
}
