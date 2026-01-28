import { Ranking } from '../entities/ranking.entity';

/**
 * 랭킹 리포지토리 포트
 * 랭킹 데이터 접근을 정의한다.
 */
export interface IRankingRepository {
  /**
   * 콘서트의 예약 점수를 1 증가
   * @param concertId 콘서트 ID
   */
  incrementScore(concertId: number): Promise<number>;

  /**
   * 상위 N개의 랭킹을 조회
   * @param limit 조회할 개수
   * @returns 랭킹 목록 (내림차순)
   */
  getTopRankings(limit: number): Promise<Ranking[]>;
}
