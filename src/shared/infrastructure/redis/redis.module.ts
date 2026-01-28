import { Module } from '@nestjs/common';
import { RedisProvider } from './redis.config';
import { DistributedLockManager } from './distributed-lock.manager';
import { CacheManager } from './cache.manager';

@Module({
  providers: [
    {
      provide: 'REDIS_CLIENT',
      useFactory: (redisProvider: RedisProvider) => redisProvider.getClient(),
      inject: [RedisProvider],
    },
    RedisProvider,
    {
      provide: DistributedLockManager,
      useFactory: (redisClient) => new DistributedLockManager(redisClient),
      inject: ['REDIS_CLIENT'],
    },
    {
      provide: CacheManager,
      useFactory: (redisClient) => new CacheManager(redisClient),
      inject: ['REDIS_CLIENT'],
    },
  ],
  exports: ['REDIS_CLIENT', RedisProvider, DistributedLockManager, CacheManager],
})
export class RedisModule {}
