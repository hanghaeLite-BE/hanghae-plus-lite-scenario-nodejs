import { Controller, Get, Query } from '@nestjs/common';
import { RankingService } from '../../application/services/ranking.service';

/**
 * 랭킹 컨트롤러
 * 콘서트 인기도 랭킹 조회 API를 제공한다.
 */
@Controller('rankings')
export class RankingController {
  constructor(private rankingService: RankingService) {}

  /**
   * GET /rankings/concerts?limit=10
   * 상위 콘서트 랭킹 조회 (빠른 매진 순위)
   * 
   * @param limit 조회할 개수 (기본값: 10)
   * @returns { concertId, soldOutDurationMs, soldOutAt }[] 형태의 랭킹 배열
   */
  @Get('concerts')
  async getRankings(@Query('limit') limit?: string) {
    const limitNumber = limit ? parseInt(limit, 10) : 10;
    const rankings = await this.rankingService.getTopRankings(limitNumber);
    
    return {
      rankings: rankings.map((ranking) => ({
        concertId: ranking.concertId,
        soldOutDurationMs: ranking.soldOutDurationMs,
        soldOutAt: ranking.soldOutAt,
      })),
    };
  }
}
