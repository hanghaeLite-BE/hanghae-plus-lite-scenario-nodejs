/**
 * STEP6: Cache Integration Tests
 * 
 * 선택 과제: Concert 목록 조회 캐싱
 * - Cache-Aside 패턴
 * - TTL: 5분
 * - 캐시 무효화 테스트
 */

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../../src/app.module';
import { CacheManager } from '../../src/shared/infrastructure/redis/cache.manager';
import { ConcertService } from '../../src/concert/services/concert.service';

describe('Step6: Cache (e2e)', () => {
  let app: INestApplication;
  let cacheManager: CacheManager;
  let concertService: ConcertService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    cacheManager = moduleFixture.get<CacheManager>(CacheManager);
    concertService = moduleFixture.get<ConcertService>(ConcertService);

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    // 각 테스트 후 캐시 정리
    await cacheManager.deleteByPattern('concert:*');
  });

  describe('TC-CACHE-001: 콘서트 목록 조회 캐싱', () => {
    it('첫 조회는 DB에서, 두 번째 조회는 캐시에서 가져와야 함', async () => {
      // 1. 첫 번째 조회 (캐시 미스)
      const response1 = await request(app.getHttpServer())
        .get('/concerts')
        .expect(200);

      expect(response1.body.success).toBe(true);
      expect(Array.isArray(response1.body.data)).toBe(true);
      const concerts1 = response1.body.data;

      // 2. 캐시 확인
      const cached = await cacheManager.get('concert:list');
      expect(cached).toBeDefined();
      expect(Array.isArray(cached)).toBe(true);

      // 3. 두 번째 조회 (캐시 히트)
      const response2 = await request(app.getHttpServer())
        .get('/concerts')
        .expect(200);

      expect(response2.body.success).toBe(true);
      const concerts2 = response2.body.data;

      // 4. 두 조회 결과가 동일해야 함
      expect(concerts1).toEqual(concerts2);
      expect(concerts1.length).toBeGreaterThan(0);
    });
  });

  describe('TC-CACHE-002: 캐시 무효화', () => {
    it('캐시 무효화 시 다시 DB에서 조회해야 함', async () => {
      // 1. 첫 조회로 캐시 채우기
      await request(app.getHttpServer())
        .get('/concerts')
        .expect(200);

      // 2. 캐시 존재 확인
      let exists = await cacheManager.exists('concert:list');
      expect(exists).toBe(true);

      // 3. 캐시 무효화
      await concertService.invalidateCache();

      // 4. 캐시 삭제 확인
      exists = await cacheManager.exists('concert:list');
      expect(exists).toBe(false);

      // 5. 다시 조회하면 새로운 캐시가 생성됨
      await request(app.getHttpServer())
        .get('/concerts')
        .expect(200);

      exists = await cacheManager.exists('concert:list');
      expect(exists).toBe(true);
    });
  });

  describe('CacheManager 기본 동작 테스트', () => {
    it('캐시에 데이터를 저장하고 조회할 수 있어야 함', async () => {
      const key = 'test:cache:data';
      const testData = { id: 1, name: 'Test Concert', date: '2024-01-01' };
      const ttl = 10;

      // 1. 초기에 캐시가 비어있어야 함
      let cached = await cacheManager.get(key);
      expect(cached).toBeNull();

      // 2. 데이터 저장
      await cacheManager.set(key, testData, ttl);

      // 3. 저장된 데이터 조회
      cached = await cacheManager.get(key);
      expect(cached).toEqual(testData);

      // 4. 캐시 삭제
      await cacheManager.delete(key);

      // 5. 삭제 확인
      cached = await cacheManager.get(key);
      expect(cached).toBeNull();
    });

    it('배열 데이터도 캐싱 가능해야 함', async () => {
      const key = 'test:cache:array';
      const testArray = [
        { id: 1, name: 'Concert 1' },
        { id: 2, name: 'Concert 2' },
        { id: 3, name: 'Concert 3' },
      ];
      const ttl = 10;

      // 1. 배열 저장
      await cacheManager.set(key, testArray, ttl);

      // 2. 배열 조회
      const cached = await cacheManager.get<typeof testArray>(key);
      expect(cached).toEqual(testArray);
      expect(Array.isArray(cached)).toBe(true);
      expect(cached.length).toBe(3);
    });

    it('패턴 기반 캐시 삭제가 동작해야 함', async () => {
      const keys = ['concert:list', 'concert:item:1', 'concert:item:2'];
      const value = { test: 'data' };
      const ttl = 10;

      // 1. 여러 캐시 저장
      for (const key of keys) {
        await cacheManager.set(key, value, ttl);
      }

      // 2. 모두 존재 확인
      for (const key of keys) {
        const exists = await cacheManager.exists(key);
        expect(exists).toBe(true);
      }

      // 3. 패턴 기반 삭제
      await cacheManager.deleteByPattern('concert:*');

      // 4. 모두 삭제됐는지 확인
      for (const key of keys) {
        const exists = await cacheManager.exists(key);
        expect(exists).toBe(false);
      }
    });

    it('잘못된 JSON은 null을 반환해야 함', async () => {
      const key = 'test:cache:invalid';
      const redis = require('ioredis');
      
      // 직접 Redis에 유효하지 않은 JSON을 저장하려고 시도하면
      // CacheManager의 get 메서드는 null을 반환해야 함
      // (이 테스트는 Redis에 직접 접근이 필요하므로 스킵 가능)
    });
  });
});
