import { Injectable, Inject } from '@nestjs/common';
import { IRankingRepository } from '../../domain/ports/ranking.repository';
import { Ranking } from '../../domain/entities/ranking.entity';

/**
 * 랭킹 서비스 (개선 사례)
 * 
 * 책임:
 * - 판매 시작/매진 시각을 Repository를 통해 기록
 * - DB 기반 soldOut 판정 (외부에서 전달)
 * - 멱등성: SETNX 기반으로 1회만 기록
 */
@Injectable()
export class RankingService {
  constructor(
    @Inject('IRankingRepository')
    private rankingRepository: IRankingRepository,
  ) {}

  /**
   * 판매 시작 시각 기록 (1회)
   * @param concertId 콘서트 ID
   * @param timestamp 판매 시작/첫 결제 시각
   * @returns 기록 성공 여부
   */
  async recordSalesStartIfAbsent(
    concertId: number,
    timestamp: Date,
  ): Promise<boolean> {
    return this.rankingRepository.recordSalesStartAt(concertId, timestamp);
  }

  /**
   * 매진 기록 + 랭킹 반영
   * 
   * 호출자가 DB에서 확인한 결과 기반으로 호출:
   * - confirmedCount === totalCount (매진 조건)
   * - isSoldOut === true
   * 
   * @param concertId 콘서트 ID
   * @param soldOutAt 매진 확인 시각
   * @param salesStartAt 판매 시작 시각
   * @returns 기록 성공 여부 (중복 호출 시 false)
   */
  async recordSoldOutIfAbsent(
    concertId: number,
    soldOutAt: Date,
    salesStartAt: Date,
  ): Promise<boolean> {
    return this.rankingRepository.recordSoldOutAndRanking(
      concertId,
      soldOutAt,
      salesStartAt,
    );
  }

  /**
   * 상위 랭킹 조회
   */
  async getTopRankings(limit: number = 10): Promise<Ranking[]> {
    return this.rankingRepository.getTopRankings(limit);
  }

  /**
   * 판매 시작 시각 조회
   */
  async getSalesStartAt(concertId: number): Promise<Date | null> {
    return this.rankingRepository.getSalesStartAt(concertId);
  }

  /**
   * 매진 시각 조회
   */
  async getSoldOutAt(concertId: number): Promise<Date | null> {
    return this.rankingRepository.getSoldOutAt(concertId);
  }
}
