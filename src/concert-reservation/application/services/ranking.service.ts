import { Injectable, Inject } from '@nestjs/common';
import { IRankingRepository } from '../../domain/ports/ranking.repository';
import { Ranking } from '../../domain/entities/ranking.entity';

/**
 * 랭킹 서비스
 * 랭킹 비즈니스 로직을 처리한다.
 */
@Injectable()
export class RankingService {
  constructor(
    @Inject('IRankingRepository')
    private rankingRepository: IRankingRepository,
  ) {}

  /**
   * 콘서트 예약 성공 시 랭킹 점수 증가
   * (의도적으로 간단하게 구현 - 중복/실패 정합성은 확인하지 않음)
   */
  async recordReservationSuccess(concertId: number): Promise<number> {
    return this.rankingRepository.incrementScore(concertId);
  }

  /**
   * 상위 랭킹 조회
   */
  async getTopRankings(limit: number = 10): Promise<Ranking[]> {
    return this.rankingRepository.getTopRankings(limit);
  }
}
