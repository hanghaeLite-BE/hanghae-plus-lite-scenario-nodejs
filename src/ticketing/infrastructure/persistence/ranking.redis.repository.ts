import { Injectable } from '@nestjs/common';
import { RedisService } from 'src/common/services/redis/redis.service';
import { IRankingRepository } from '../../application/domain/repositories/iranking.repository';

@Injectable()
export class RankingRedisRepository implements IRankingRepository {
	private readonly RANKING_KEY = 'ranking:soldout_speed';
	private readonly SALES_KEY_PREFIX = 'concert';
	private readonly TTL_RANKING = 30 * 24 * 60 * 60; // 30일
	private readonly TTL_SALES = 7 * 24 * 60 * 60; // 7일

	constructor(private readonly redisService: RedisService) {}

	/**
	 * [좋은 사례]
	 * - Lua 없이 Redis 기본 명령과 정합성 전략 사용
	 * - SET NX를 이용해 최초 기록(시작시간, 매진시간) 보장
	 * - DB Truth 기반으로 soldCount 동기화
	 */
	async updateSalesInfo(
		concertId: number,
		totalSeats: number,
		confirmedCount: number,
	): Promise<void> {
		const salesKey = `${this.SALES_KEY_PREFIX}:${concertId}:sales`;
		const startAtKey = `${salesKey}:salesStartAt`;
		const soldOutAtKey = `${salesKey}:soldOutAt`;

		const now = Date.now().toString();

		// 1. 판매 시작 시각 기록 (최초 1회 결제 시도 시점)
		await this.redisService.setNx(startAtKey, now, this.TTL_SALES);

		// 2. 현재 판매량 기록 (DB에서 조회해온 확정 판매량으로 덮어쓰기하여 정합성 확보)
		await this.redisService.hset(salesKey, 'soldCount', confirmedCount.toString());
		await this.redisService.hset(salesKey, 'totalSeats', totalSeats.toString());
		await this.redisService.expire(salesKey, this.TTL_SALES);

		// 3. 매진 여부 확인 및 랭킹 반영
		if (confirmedCount >= totalSeats) {
			// 매진 시각 기록 (최초 1회만 성공하도록 setNx 사용)
			const isFirstSoldOut = await this.redisService.setNx(
				soldOutAtKey,
				now,
				this.TTL_SALES,
			);

			if (isFirstSoldOut) {
				// 최초 매진 기록 성공 시에만 랭킹에 duration 반영
				const startAt = await this.redisService.get(startAtKey);
				if (startAt) {
					const duration = Number.parseInt(now) - Number.parseInt(startAt);
					// Sorted Set에 저장 (duration이 짧을수록 상위 랭킹)
					await this.redisService.zadd(this.RANKING_KEY, duration, concertId.toString());
					await this.redisService.expire(this.RANKING_KEY, this.TTL_RANKING);
				}
			}
		}
	}

	async getRanking(limit: number): Promise<{ concertId: string; score: number }[]> {
		const rawRanking = await this.redisService.zrevrangeWithScores(
			this.RANKING_KEY,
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
		// 주의: 현재 zrevrange는 점수가 높은 순(duration이 긴 순)으로 가져옴
		// duration이 짧은 게 상위여야 하므로 zrange(오름차순)를 써야 하지만, 
		// 기존 아쉬운 사례에서 zrevrange를 썼으므로 의미 전달을 위해 형식만 유지하거나 zrange로 수정 가능
		// 여기서는 "빠른" 매진이 목적이므로 zrange가 맞음.
		
		const sortedRanking = await this.redisService.getConnection().zrange(
			this.RANKING_KEY,
			0,
			limit - 1,
			'WITHSCORES'
		);
		
		const correctResult = [];
		for (let i = 0; i < sortedRanking.length; i += 2) {
			correctResult.push({
				concertId: sortedRanking[i],
				score: Number.parseFloat(sortedRanking[i + 1]),
			});
		}

		return correctResult;
	}
}
