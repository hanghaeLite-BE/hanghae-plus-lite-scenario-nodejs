# STEP7 회고: 일반적인 사례 → 개선 사례

## 📋 개요

STEP7은 두 가지 구현을 대비하며 학습하는 단계입니다.

- **일반적인 사례 (step-07-implement)**: 단순한 구현, 문제점 남김
- **개선 사례 (step-07-correction)**: 문제점을 해결한 좋은 구현

이 문서는 **개선 사례**에서 무엇이 달라졌는지 설명합니다.

---

## 🎯 개선 목표 및 해결 내용

### 1. 지표 정의: 명확함 + 정확성

#### 일반 사례의 문제점

```typescript
// 단순 카운트: 무엇을 측정하는가?
score = 예약 성공 횟수

// 문제:
// - 빠른 좌석(1,000명이 1분만에 채움) vs 느린 좌석(100명이 1주일에 채움)
// - 둘 다 같은 관심도인가? 다르다!
```

#### 개선 사례의 해결책

```typescript
// 시간 기반 정의
const soldOutDuration = soldOutAt - salesStartAt; // 밀리초
score = soldOutDuration  // 짧을수록 상위!

// 명확함:
// - 콘서트1: 5분만에 매진 -> duration = 300,000 ms
// - 콘서트2: 2시간에 매진 -> duration = 7,200,000 ms
// - 콘서트1이 더 빠르므로 상위 (ZRANGE로 오름차순)
```

---

### 2. Redis 키 설계: 구조화 + TTL

#### 일반 사례

```redis
concert:ranking
- 전체 콘서트를 한 곳에
- 회차/기간 구분 없음
- TTL 없음 (영구 보존)
- 크기가 계속 증가
```

#### 개선 사례

```redis
# 일자별 분리 + TTL
ranking:soldout_speed:20260128
ranking:soldout_speed:20260129
ranking:soldout_speed:20260130
... (각각 30일 TTL, 자동 삭제)

# 시간 기록 (SETNX로 1회만)
concert:1:salesStartAt -> "2026-01-28T10:00:00Z"
concert:1:soldOutAt    -> "2026-01-28T10:05:30Z"
... (각각 30일 TTL)
```

**장점:**
- 매년/월별 트렌드 분석 가능
- 자동 정리로 메모리 효율적
- 데이터 조직화로 운영 간편

---

### 3. 멱등성: SETNX + DB Truth

#### 일반 사례의 위험성

```typescript
// 결제 확정 시점
await rankingService.recordReservationSuccess(concertId);

// 위험:
// - A 성공, 점수 +1
// - 네트워크 재시도 → A 다시 호출
// - 점수 +1 (중복!)
// - retry 3회 → 점수 +3 (총 4회 누적)
```

#### 개선 사례의 안전성

```typescript
// Step 1: 판매 시작 기록 (SETNX: 1회만)
const started = await redis.setnx(
  'concert:1:salesStartAt',
  '2026-01-28T10:00:00Z'
);
// 첫 호출: 1 (성공)
// 재시도: 0 (무시)

// Step 2: DB에서 확인 (truth)
const confirmedCount = await db.countConfirmedSeats(concertId);
const totalCount = await db.getTotalSeats(concertId);
const isSoldOut = (confirmedCount === totalCount);

// Step 3: 매진 기록 + 랭킹 (SETNX: 1회만)
if (isSoldOut) {
  const recorded = await redis.setnx(
    'concert:1:soldOutAt',
    '2026-01-28T10:05:30Z'
  );
  // 첫 호출만: ZADD로 랭킹 추가
  // 나머지: 무시 (랭킹 미반영)
}
```

**동시 요청 시나리오:**
```
3개 좌석, A/B/C 동시 결제

A 결제 ┐
B 결제 ├→ 모두 매진 상태
C 결제 ┘

A: setnx salesStartAt -> 1 (기록)
B: setnx salesStartAt -> 0 (무시)
C: setnx salesStartAt -> 0 (무시)

A/B/C: DB 조회 -> isSoldOut = true

A: setnx soldOutAt -> 1 (기록 + 랭킹 추가) ✓
B: setnx soldOutAt -> 0 (무시, 랭킹 미반영)
C: setnx soldOutAt -> 0 (무시, 랭킹 미반영)

결과: 랭킹 반영 1회만!
```

---

### 4. 계층 경계정리

#### 일반 사례

```typescript
// Facade가 Redis에 직접 접근
this.rankingService.recordReservationSuccess(concertId);

// RankingService 내부
async recordReservationSuccess(concertId: number) {
  // Redis 구체적 명령 노출
  await redis.zincrby('concert:ranking', 1, concertId);
}
```

#### 개선 사례

```typescript
// Facade: Repository 인터페이스만 알면 됨
await this.rankingService.recordSalesStartIfAbsent(concertId, now);
await this.rankingService.recordSoldOutIfAbsent(concertId, soldOutAt, salesStartAt);

// RankingService: 비즈니스 로직
async recordSalesStartIfAbsent(concertId, timestamp) {
  return this.rankingRepository.recordSalesStartAt(concertId, timestamp);
}

// IRankingRepository (포트)
interface IRankingRepository {
  recordSalesStartAt(concertId, timestamp): Promise<boolean>;
  recordSoldOutAndRanking(concertId, soldOutAt, salesStartAt): Promise<boolean>;
  getTopRankings(limit): Promise<Ranking[]>;
  // ...
}

// RankingRepository (구현) - 여기서만 Redis 구체화
export class RankingRepositoryAdapter implements IRankingRepository {
  async recordSalesStartAt(concertId, timestamp) {
    const key = `concert:${concertId}:salesStartAt`;
    const result = await redis.setnx(key, timestamp.toISOString());
    if (result === 1) {
      await redis.expire(key, 30 * 24 * 60 * 60);
      return true;
    }
    return false;
  }
}
```

**장점:**
- Domain은 Redis 모름 (테스트 용이)
- 구현 변경해도 인터페이스 유지
- 협업 시 역할 분담 명확

---

### 5. 테스트 강화

#### 일반 사례

```typescript
it('점수가 증가해야 함', () => {
  // 점수 숫자만 확인
  expect(ranking.score).toBe(2);
});
```

#### 개선 사례

```typescript
// A. SETNX 멱등성 검증
it('SETNX는 1회만 성공해야 함', () => {
  const result1 = redis.setnx('key', 'value');  // 1
  const result2 = redis.setnx('key', 'value');  // 0
  expect(result1).toBe(1);
  expect(result2).toBe(0);
});

// B. Sorted Set 개수 검증
it('concertId가 정확히 1번만 추가되어야 함', () => {
  redis.zadd(key, 1000, concertId);
  redis.zadd(key, 2000, concertId);  // 덮어씀
  const count = redis.zcard(key);
  expect(count).toBe(1);
});

// C. TTL 설정 검증
it('TTL이 30일로 설정되어야 함', () => {
  redis.setnx(key, value);
  redis.expire(key, 30 * 24 * 60 * 60);
  const ttl = redis.ttl(key);
  expect(ttl).toBeGreaterThan(0);
  expect(ttl).toBeLessThanOrEqual(30 * 24 * 60 * 60);
});

// D. 동시성 시뮬레이션
it('동시 결제에서 soldOutAt은 1회 기록', () => {
  // 3개 동시 결제
  // 모두 setnx 호출
  // 첫 호출만 1, 나머지 0
  // 랭킹은 1회만 반영
});
```

---

## 📊 비교표

| 항목 | 일반 사례 | 개선 사례 |
|------|---------|---------|
| **지표** | 예약 횟수 | 매진 시간 (ms) |
| **Redis Key** | `concert:ranking` | `ranking:soldout_speed:YYYYMMDD` |
| **분리** | 전체 통합 | 일자별 |
| **TTL** | 없음 | 30일 |
| **멱등성** | 약함 | 강함 (SETNX) |
| **Truth** | Redis | DB |
| **Lua** | 불필요 | 불필요 |
| **테스트** | 기본 | 고급 |
| **코드 라인 수** | ~100줄 | ~200줄 |
| **유지보수성** | 낮음 | 높음 |

---

## 🌟 핵심 교훈

### ✅ 개선 사례의 강점

1. **명확한 지표** → 비즈니스 가치 증대
2. **SETNX + DB Truth** → 복잡한 Lua 없이 멱등성 보장
3. **TTL + 분리** → 운영상 자동 정리, 메모리 효율
4. **계층 격리** → 테스트 용이, 변경 영향도 최소화
5. **강화된 테스트** → 신뢰성 확보

### ⚠️ 여전한 한계

- DB 조회 (confirmedCount) 추가 필요
- 초과 흐름: 예약 실패/롤백 시나리오 미다룸
- 진정한 원자성 (Outbox, Event 등) 미적용
