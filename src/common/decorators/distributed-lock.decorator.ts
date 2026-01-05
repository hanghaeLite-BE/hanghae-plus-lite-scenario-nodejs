export const DISTRIBUTED_LOCK_KEY = 'distributed-lock-key';
export const DISTRIBUTED_LOCK_TTL = 'distributed-lock-ttl';

/**
 * 분산락을 적용할 메서드에 사용하는 데코레이터
 * @param lockKey 락 키 (동적 파라미터를 사용하려면 함수를 전달)
 * @param ttlMs TTL (밀리초)
 */
export function DistributedLock(
	lockKey: string | ((args: any[]) => string),
	ttlMs: number = 3000,
) {
	return function (
		target: any,
		propertyKey: string,
		descriptor: PropertyDescriptor,
	) {
		Reflect.defineMetadata(DISTRIBUTED_LOCK_KEY, lockKey, descriptor.value);
		Reflect.defineMetadata(DISTRIBUTED_LOCK_TTL, ttlMs, descriptor.value);
	};
}
