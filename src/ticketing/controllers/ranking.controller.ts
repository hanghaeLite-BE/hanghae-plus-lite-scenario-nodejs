import { Controller, Get, Query } from '@nestjs/common';
import { RedisService } from 'src/common/services/redis/redis.service';

@Controller('rankings')
export class RankingController {
	constructor(private readonly redisService: RedisService) {}

	/**
	 * [아쉬운 사례]
	 * - 컨트롤러에서 직접 RedisService를 주입받아 사용함 (계층 분리 부족)
	 * - "concert:ranking"이라는 하드코딩된 단일 키 사용
	 * - TTL이나 필터 조건이 없음
	 */
	@Get('concerts')
	async getRanking(@Query('limit') limit = 10) {
		const rawRanking = await this.redisService.zrevrangeWithScores(
			'concert:ranking',
			0,
			limit - 1,
		);

		const result = [];
		for (let i = 0; i < rawRanking.length; i += 2) {
			result.push({
				concertId: rawRanking[i],
				score: Number.parseFloat(rawRanking[i + 1]),
			});
		}

		return result;
	}
}
