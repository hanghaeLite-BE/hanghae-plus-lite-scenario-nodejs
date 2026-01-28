# STEP7: Redis 기반 콘서트 인기도 랭킹 설계 (일반적인 사례)

## 📋 개요

STEP7에서는 Redis Sorted Set을 활용하여 **"빠른 매진 랭킹"** 기능을 구현했습니다.
이것은 **일반적인/평균적인 구현 사례**로, 의도적으로 개선할 포인트들이 있습니다.

---

## 🏗️ 설계 방식

### 1. Redis 자료구조: Sorted Set

```
Sorted Set 개념:
- Key: "concert:ranking"
- Member: concertId (문자열)
- Score: 예약 성공 횟수 (정수)
```

**왜 Sorted Set인가?**
- O(log N)으로 빠른 삽입/증가 (ZINCRBY)
- O(log N + limit)으로 상위 N개 조회 (ZREVRANGE)
- 자동 정렬으로 매번 조회 시 정렬할 필요 없음

예시:
```
ZADD concert:ranking 2 1        # concertId=1, score=2
ZADD concert:ranking 5 2        # concertId=2, score=5
ZINCRBY concert:ranking 1 1     # concertId=1 점수 1 증가 -> score=3

ZREVRANGE concert:ranking 0 4 WITHSCORES
-> [2, 5, 1, 3]                 # 높은 점수 순서: concertId=2(5점), concertId=1(3점)
```

---

## 🔄 구현 흐름

### 1. 예약/결제 성공 → 랭킹 점수 증가

**파일: `src/concert-reservation/application/facades/reserve-and-pay.facade.ts`**

```typescript
// 1. 분산락으로 좌석/잔액 보호
const result = await this.useCase.execute(command);

// 2. 결제 성공 후 랭킹 점수 증가
try {
  await this.rankingService.recordReservationSuccess(command.concertId);
} catch (error) {
  // 에러 무시 (일반적인 사례)
  console.warn(`Failed to record ranking...`);
}
```

**호출 순서:**
1. 좌석 락 획득 → 잔액 락 획득
2. UseCase 실행 (결제 처리)
3. **결제 성공 시** 랭킹 ZINCRBY 실행
4. 락 해제

### 2. 랭킹 조회

**API: `GET /rankings/concerts?limit=10`**

```bash
curl -X GET "http://localhost:3000/rankings/concerts?limit=10"

Response:
{
  "rankings": [
    { "concertId": 2, "score": 5 },
    { "concertId": 1, "score": 3 },
    ...
  ]
}
```

**파일: `src/concert-reservation/presentation/controllers/ranking.controller.ts`**

---

## 📁 구현 파일 구조

```
src/concert-reservation/
├── domain/
│   ├── entities/ranking.entity.ts          # Ranking 값 객체
│   └── ports/ranking.repository.ts         # Repository 인터페이스
├── application/
│   └── services/ranking.service.ts         # 비즈니스 로직
└── infrastructure/
    ├── persistence/redis/
    │   └── ranking.repository.adapter.ts   # Redis 구현체
    └── presentation/
        └── controllers/ranking.controller.ts # API 엔드포인트
```

---

## ✅ 테스트 결과

**파일: `test/it/step7-ranking.it.spec.ts`**

### 테스트 케이스

| 테스트 | 결과 | 설명 |
|--------|------|------|
| 초기 상태 빈 랭킹 | ✅ | 처음에는 랭킹이 없음 |
| 1차 예약 후 점수 증가 | ✅ | concertId=1, score=1 |
| 2차 예약 같은 콘서트 | ✅ | concertId=1, score=2 (누적) |
| 다른 콘서트 예약 | ✅ | concertId=2, score=1 (별도 집계) |
| limit 파라미터 | ✅ | limit=2로 제한 작동 |
| 예약 실패 시 미증가 | ✅ | 중복 좌석 예약 실패 → 랭킹 미변동 |

**테스트 실행:**
```bash
npm run test:it -- step7-ranking.it.spec.ts
```

---

## 🎯 지표 정의 (의도적으로 단순함)

### 현재 구현

**"빠른 매진" = 예약 성공 횟수**

```
점수 증가 시점: 
- 결제 게이트웨이 통과 후 (결제 성공)
```

**왜 단순한가?**
- 단순 모든 예약을 동등하게 취급
- 좌석 수, 가격, 시간 등 미고려
- 장점: 구현 간단, 빠른 계산
- 단점: 인기도 정의가 모호함 (다음 스텝에서 개선)

---

## 🚨 알려진 문제점 (의도적으로 남김)

### 1. 지표 정의 부재

현재: "예약 횟수" = "인기도"?
```
문제: 예약이 많지만 낮은 가격 콘서트 vs 예약 적지만 높은 가격 콘서트
→ 어느 것이 진정한 "빠른 매진"인가?
```

**개선 방향 (다음 스텝):**
- 시간 기반 "첫 매진까지 걸린 시간"
- 가격 × 수량 기반 "매출" 랭킹
- 좌석 판매율 기반 "%"

### 2. TTL 정책 부재

현재: 구성된 Redis key 영구 보존
```
concert:ranking -> 무한정 유지
```

**문제:**
- 과거 데이터가 쌓임
- 회차별/기간별 구분 불가

**개선 방향 (다음 스텝):**
```
concert:ranking:2026-01  # 연월별 ranki
concert:ranking:2026-01-28  # 일별 ranking
concert:ranking:current  # 현재 진행중 ranking (TTL: 30일)
```

### 3. 일관성/멱등성 약함

현재: 단순 ZINCRBY만 수행
```typescript
await this.rankingService.recordReservationSuccess(command.concertId);
// 중복 호출 가능
// 결제 실패했는데 점수 올라갈 여지
```

**문제:**
- 결제 실패했는데 재시도 시 중복 증가 가능
- 데이터 정합성 검증 없음

**개선 방향 (다음 스텝):**
- Event Sourcing으로 추적
- Distinct count (겹치지 않는 예약ID만)
- Lua 스크립트로 원자성 보장

### 4. 테스트 얕음

현재: "점수 증가" 확인만 함
```typescript
expect(ranking.score).toBe(2);  // 단순 숫자만 확인
```

**미검증 사항:**
- ❌ 매진 시간 측정
- ❌ 시간대별 정확성
- ❌ 동시 다발 예약 시 순서
- ❌ 지표의 의미론 정합성

**개선 방향 (다음 스텝):**
- 실제 매진 시간 기록
- 시간대별 예약 분포 분석
- 경계값 테스트 (0개, 무한대 等)

---

## 💡 비즈니스 관점

### 현재 전략

**"빠른 매진이 = 많은 예약"**

이 관점에서:
- 대중적 관심이 높을수록 점수 ↑
- 실시간으로 순위 변동
- 실시간 업데이트로 사용자 피드백 가능

### 개선 후 전략 (다음 스텝)

더 정교한 지표체계:
- "첫 매진까지 걸린 시간" → **속도 우선**
- "매출액" → **수익 우선**
- "판매율ertising" → **효율성 우선**

---

## 🔧 운영 고려사항

### Redis 메모리 사용량

```
concert:ranking 한 개 key
- Member: ~수천 콘서트
- Score: 정수
- 예상 메모리: ~1-10MB (충분함)

Sorted Set 내부 구조:
- skiplist (검색: O(log N))
- hash (O(1) 멤버십 체크)
```

### 장애 대응

**Redis 다운 시:**
```typescript
try {
  await this.rankingService.recordReservationSuccess(concertId);
} catch (error) {
  // 무시 (현재 구현)
  // → 개선: 재시도 로직, 데이터 보정 필요
}
```
