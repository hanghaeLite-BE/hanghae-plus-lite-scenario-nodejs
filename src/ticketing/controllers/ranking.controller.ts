import { Controller, Get, Inject, Query } from '@nestjs/common';
import { IRankingRepository } from '../application/domain/repositories/iranking.repository';

@Controller('rankings')
export class RankingController {
	constructor(
		@Inject('IRankingRepository')
		private readonly rankingRepository: IRankingRepository,
	) {}

	/**
	 * [좋은 사례]
	 * - 추상화된 Repository(Port)를 사용하여 계층 분리 준수
	 * - 비즈니스 요구사항에 맞는 랭킹 조회
	 */
	@Get('concerts')
	async getRanking(@Query('limit') limit = 10) {
		const result = await this.rankingRepository.getRanking(limit);
		return result;
	}
}
