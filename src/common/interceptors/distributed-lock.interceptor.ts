import {
	CallHandler,
	ExecutionContext,
	Injectable,
	NestInterceptor,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import {
	DISTRIBUTED_LOCK_KEY,
	DISTRIBUTED_LOCK_TTL,
} from '../decorators/distributed-lock.decorator';
import { RedisLockService } from '../services/redis-lock.service';

@Injectable()
export class DistributedLockInterceptor implements NestInterceptor {
	constructor(private readonly redisLockService: RedisLockService) {}

	async intercept(
		context: ExecutionContext,
		next: CallHandler,
	): Promise<Observable<any>> {
		const handler = context.getHandler();
		const lockKeyMetadata = Reflect.getMetadata(DISTRIBUTED_LOCK_KEY, handler);
		const ttlMetadata = Reflect.getMetadata(DISTRIBUTED_LOCK_TTL, handler);

		// 분산락 데코레이터가 없으면 그냥 통과
		if (!lockKeyMetadata) {
			return next.handle();
		}

		const args = context.getArgs();
		const lockKey =
			typeof lockKeyMetadata === 'function'
				? lockKeyMetadata(args)
				: lockKeyMetadata;
		const ttlMs = ttlMetadata || 3000;

		// 분산락 획득 시도
		const acquired = await this.redisLockService.tryLock(lockKey, ttlMs);
		if (!acquired) {
			throw new Error('다른 요청이 처리 중입니다.');
		}

		// 분산락 획득 후 비즈니스 로직 수행
		// 트랜잭션은 서비스 메서드에서 @Transactional로 처리
		return next.handle().pipe(
			finalize(async () => {
				// 완료 후 락 해제 (성공/실패 모두)
				await this.redisLockService.unlock(lockKey);
			}),
			catchError((error) => {
				return throwError(() => error);
			}),
		);
	}
}
