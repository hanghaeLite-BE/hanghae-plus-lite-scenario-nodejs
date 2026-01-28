/**
 * Concert Service (레이어드)
 * 
 * STEP6: Cache-Aside 패턴을 적용한 콘서트 목록 조회
 * - 캐시 키: concert:list
 * - TTL: 300초 (5분)
 */
import { Injectable } from '@nestjs/common';
import { ConcertRepository } from '../repositories/concert.repository';
import { ConcertEntity } from '../entities/concert.entity';
import { CacheManager } from '../../shared/infrastructure/redis/cache.manager';

@Injectable()
export class ConcertService {
  private readonly CACHE_TTL_SECONDS = 300; // 5분
  private readonly CACHE_KEY = 'concert:list';

  constructor(
    private readonly concertRepository: ConcertRepository,
    private readonly cacheManager: CacheManager,
  ) {}

  async getAllConcerts(): Promise<ConcertEntity[]> {
    // 1. 캐시 조회
    const cached = await this.cacheManager.get<ConcertEntity[]>(this.CACHE_KEY);
    if (cached) {
      console.log('[Cache HIT] Concert list from cache');
      return cached;
    }

    // 2. 캐시 미스 - DB 조회
    console.log('[Cache MISS] Concert list from database');
    const concerts = await this.concertRepository.findAll();

    // 3. DB 결과를 캐시에 저장
    await this.cacheManager.set(
      this.CACHE_KEY,
      concerts,
      this.CACHE_TTL_SECONDS,
    );

    return concerts;
  }

  async getConcertById(id: number): Promise<ConcertEntity> {
    const concert = await this.concertRepository.findById(id);
    if (!concert) {
      throw new Error(`Concert with ID ${id} not found`);
    }
    return concert;
  }

  /**
   * 콘서트 정보 업데이트 시 캐시 무효화
   * (현재는 콘서트 정보 변경이 없으므로 테스트용)
   */
  async invalidateCache(): Promise<void> {
    await this.cacheManager.deleteByPattern('concert:*');
  }
}
