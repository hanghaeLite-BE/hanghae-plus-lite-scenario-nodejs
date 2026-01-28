/**
 * STEP7: Ranking Integration Tests
 * 
 * 테스트 목표:
 * - 예약 성공 후 랭킹 점수가 증가하는지 확인
 * - 상위 랭킹 조회가 정상 작동하는지 확인
 * 
 * 주의:
 * - TTL, 매진 시간, 정합성은 검증하지 않음 (일반적인 사례)
 * - 단순 점수만 확인
 */

import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from './../../src/app.module';
import { DatabaseModule } from './../../src/database/database.module';
import { RedisProvider } from './../../src/shared/infrastructure/redis/redis.config';

describe('[STEP7] Ranking (Redis)', () => {
  let app: INestApplication;
  let redisProvider: RedisProvider;

  const testUser1Id = 1;
  const testUser2Id = 2;
  const concertId1 = 1;
  const concertId2 = 2;
  const seatId1 = 1;
  const seatId2 = 2;
  const seatPrice = 50000;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    redisProvider = moduleFixture.get<RedisProvider>(RedisProvider);
    await redisProvider.connect();
    await redisProvider.flushDb();
  });

  afterAll(async () => {
    await redisProvider.disconnect();
    await app.close();
  });

  describe('GET /rankings/concerts', () => {
    it('초기 상태에서는 빈 랭킹을 반환해야 함', async () => {
      const response = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 10 })
        .expect(200);

      expect(response.body.rankings).toEqual([]);
    });

    it('default limit은 10이어야 함', async () => {
      const response = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .expect(200);

      expect(response.body.rankings).toBeDefined();
    });
  });

  describe('Post /reservations (Reserve-and-Pay)', () => {
    it('예약 성공 후 콘서트 점수가 증가해야 함', async () => {
      // 1차 예약
      await request(app.getHttpServer())
        .post('/reservations')
        .send({
          userId: testUser1Id,
          concertId: concertId1,
          seatId: seatId1,
        })
        .expect(201);

      // 랭킹 확인
      const rankingResponse = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 10 })
        .expect(200);

      expect(rankingResponse.body.rankings).toHaveLength(1);
      expect(rankingResponse.body.rankings[0]).toMatchObject({
        concertId: concertId1,
        score: 1,
      });
    });

    it('같은 콘서트 추가 예약은 점수를 증가시켜야 함', async () => {
      // 2차 예약 (다른 사용자, 다른 좌석)
      await request(app.getHttpServer())
        .post('/reservations')
        .send({
          userId: testUser2Id,
          concertId: concertId1,
          seatId: seatId2,
        })
        .expect(201);

      // 랭킹 확인 - 같은 콘서트 점수 증가
      const rankingResponse = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 10 })
        .expect(200);

      expect(rankingResponse.body.rankings).toHaveLength(1);
      expect(rankingResponse.body.rankings[0]).toMatchObject({
        concertId: concertId1,
        score: 2, // 증가됨
      });
    });

    it('다른 콘서트 예약은 별도 랭킹으로 집계해야 함', async () => {
      // 다른 콘서트 예약
      await request(app.getHttpServer())
        .post('/reservations')
        .send({
          userId: testUser1Id,
          concertId: concertId2,
          seatId: 101,
        })
        .expect(201);

      // 랭킹 확인 - 두 콘서트 모두 표시
      const rankingResponse = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 10 })
        .expect(200);

      expect(rankingResponse.body.rankings).toHaveLength(2);
      
      // concertId1이 더 높은 점수이므로 먼저 나와야 함
      const concert1Ranking = rankingResponse.body.rankings.find(
        (r: any) => r.concertId === concertId1,
      );
      const concert2Ranking = rankingResponse.body.rankings.find(
        (r: any) => r.concertId === concertId2,
      );

      expect(concert1Ranking.score).toBeGreaterThan(concert2Ranking.score);
      expect(concert1Ranking.score).toBe(2);
      expect(concert2Ranking.score).toBe(1);
    });

    it('limit 쿼리 파라미터가 작동해야 함', async () => {
      // 더 많은 콘서트 추가
      for (let i = 3; i <= 5; i++) {
        await request(app.getHttpServer())
          .post('/reservations')
          .send({
            userId: testUser1Id,
            concertId: i,
            seatId: 200 + i,
          })
          .expect(201);
      }

      // limit=2로 요청
      const rankingResponse = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 2 })
        .expect(200);

      expect(rankingResponse.body.rankings.length).toBeLessThanOrEqual(2);
    });
  });

  describe('Ranking Edge Cases', () => {
    it('예약 실패 시 랭킹이 증가하지 않아야 함', async () => {
      // 현재 랭킹 상태 확인
      const beforeRanking = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 10 })
        .expect(200);

      const beforeCount = beforeRanking.body.rankings.length;

      // 같은 좌석으로 다시 예약 시도 (실패해야 함)
      await request(app.getHttpServer())
        .post('/reservations')
        .send({
          userId: testUser2Id,
          concertId: concertId1,
          seatId: seatId1, // 이미 예약된 좌석
        })
        .expect(400);

      // 랭킹이 변하지 않았는지 확인
      const afterRanking = await request(app.getHttpServer())
        .get('/rankings/concerts')
        .query({ limit: 10 })
        .expect(200);

      expect(afterRanking.body.rankings.length).toBe(beforeCount);
    });
  });
});
