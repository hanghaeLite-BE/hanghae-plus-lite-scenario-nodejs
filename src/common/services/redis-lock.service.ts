import { Injectable } from '@nestjs/common';
import { RedisService } from './redis/redis.service';

@Injectable()
export class RedisLockService {
	constructor(private readonly redisService: RedisService) {}

	/**
	 * 분산락 획득 시도
	 * @param key 락 키
	 * @param timeoutMs TTL (밀리초)
	 * @returns 락 획득 성공 여부
	 */
	async tryLock(key: string, timeoutMs: number): Promise<boolean> {
		const result = await this.redisService.set(
			key,
			'lock',
			Math.ceil(timeoutMs / 1000), // 초 단위로 변환
			true, // NX 옵션
		);
		return result;
	}

	/**
	 * 분산락 해제
	 * @param key 락 키
	 */
	async unlock(key: string): Promise<void> {
		await this.redisService.delete(key);
	}
}
