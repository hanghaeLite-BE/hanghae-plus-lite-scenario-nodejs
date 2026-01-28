import { Ranking } from '../entities/ranking.entity';

/**
 * 랭킹 리포지토리 포트 (개선 사례)
 * 
 * 책임:
 * - Redis를 통한 랭킹 기록/조회
 * - 판매 시작/매진 시간 기록 (SETNX로 1회성 보장)
 * - soldOut 판정은 DB truth 활용
 */
export interface IRankingRepository {
  /**
   * 콘서트의 판매 시작 시각 기록 (1회만)
   * @returns 기록 성공 여부 (true: 처음 기록, false: 이미 존재)
   */
  recordSalesStartAt(concertId: number, timestamp: Date): Promise<boolean>;

  /**
   * 콘서트의 매진 시각 기록 및 랭킹 추가 (1회만)
   * @returns 기록 성공 여부 (true: 처음 기록, false: 이미 존재)
   */
  recordSoldOutAndRanking(
    concertId: number,
    soldOutAt: Date,
    salesStartAt: Date,
  ): Promise<boolean>;

  /**
   * 상위 N개의 랭킹을 조회 (빠른 매진 순위, 내림차순)
   * @param limit 조회할 개수
   * @returns 랭킹 목록
   */
  getTopRankings(limit: number): Promise<Ranking[]>;

  /**
   * 콘서트의 매진 시각 조회
   * @returns 매진 시각 (없으면 null)
   */
  getSoldOutAt(concertId: number): Promise<Date | null>;

  /**
   * 콘서트의 판매 시작 시각 조회
   * @returns 판매 시작 시각 (없으면 null)
   */
  getSalesStartAt(concertId: number): Promise<Date | null>;
}
