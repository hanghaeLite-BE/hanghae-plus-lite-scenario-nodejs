import Redis from 'ioredis';
import { IRankingRepository } from '../../../domain/ports/ranking.repository';
import { Ranking } from '../../../domain/entities/ranking.entity';

/**
 * Redis 기반 랭킹 리포지토리 구현
 * 
 * 설계 (일반적인 사례):
 * - Redis Sorted Set 사용
 * - Key: "concert:ranking" (모든 콘서트를 한 곳에)
 * - Member: concertId (문자열)
 * - Score: 예약 성공 횟수 (숫자)
 * 
 * 주의:
 * - 단순 구현 (개선 단계에서 더 세밀한 설계 예정)
 * - TTL 정책 미적용
 * - 회차/기간 구분 없음
 * - 원자성 검증 약함
 */
export class RankingRepositoryAdapter implements IRankingRepository {
  private readonly KEY = 'concert:ranking';

  constructor(private redisClient: Redis) {}

  /**
   * 콘서트 점수 1 증가
   * (결제 성공 또는 예약 성공 시 호출)
   */
  async incrementScore(concertId: number): Promise<number> {
    // ZINCRBY: Sorted Set의 특정 member 점수를 증가
    // 존재하지 않으면 0에서 시작해서 증가
    const newScore = await this.redisClient.zincrby(
      this.KEY,
      1,
      String(concertId),
    );
    return parseInt(newScore, 10);
  }

  /**
   * 상위 N개 랭킹 조회
   * 내림차순 정렬 (높은 점수부터)
   */
  async getTopRankings(limit: number): Promise<Ranking[]> {
    // ZREVRANGE: 높은 점수 순서대로 조회 (역순)
    // withscores 옵션으로 score도 함께 조회
    const results = await this.redisClient.zrevrange(
      this.KEY,
      0,
      limit - 1,
      'WITHSCORES',
    );

    // 결과는 [member1, score1, member2, score2, ...] 형태
    const rankings: Ranking[] = [];
    for (let i = 0; i < results.length; i += 2) {
      const concertId = parseInt(results[i], 10);
      const score = parseInt(results[i + 1], 10);
      rankings.push(new Ranking(concertId, score));
    }

    return rankings;
  }
}
