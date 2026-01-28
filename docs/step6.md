# STEP6: Redis 분산락 및 캐시 구현

## 개요

STEP6에서는 STEP5에 구현된 NestJS 콘서트 예약 서비스에 **Redis 기반 분산락**과 **캐시**를 추가했습니다.

### 목표
- Redis를 이용한 분산락 직접 구현
- 예약/결제 기능에서 동시성 제어
- 기본적인 캐싱 메커니즘 추가
- 통합 테스트 작성

---

## 구현 내용

### 1. Redis 분산락 (RedisLockService)

**파일**: `src/concert-reservation/infrastructure/lock/redis-lock.service.ts`

#### 기본 동작
```typescript
// 락 획득
const acquired = await redisLockService.acquire(resourceId);

// 락 해제
await redisLockService.release(resourceId);

// 타임아웃 포함 락 획득
const acquired = await redisLockService.acquireWithTimeout(resourceId, 1000);
```

#### 구현 특징
- **방식**: Redis SET NX PX를 사용한 원자적(atomic) 락
- **TTL**: 고정 3초 (`LOCK_TTL_MS = 3000`)
- **키 구조**: `lock:seat:{seatId}`
- **값**: 상수 `"lock"`

---

### 2. Redis 캐시 (RedisCacheService)

**파일**: `src/concert-reservation/infrastructure/cache/redis-cache.service.ts`

#### 기본 동작
```typescript
// 캐시 조회
const data = await redisCacheService.get<T>(key);

// 캐시 저장
await redisCacheService.set(key, value);

// 캐시 삭제
await redisCacheService.delete(key);
```

#### 구현 특징
- **TTL**: 고정 5분 (`CACHE_TTL_SECONDS = 5 * 60`)
- **직렬화**: JSON 기반 (수동)
- **오류 처리**: JSON parse 실패 시 로그만 남기고 null 반환

---

### 3. 예약/결제 유스케이스 수정

**파일**: `src/concert-reservation/application/usecases/reserve-and-pay.usecase.ts`

#### 락 적용 방식
```typescript
async execute(command: ReserveAndPayCommand): Promise<ReserveAndPayResult> {
  // 1. 좌석 조회
  const seat = await this.seatRepository.findById(command.seatId, command.concertId);
  
  // 2. 상태 확인
  if (!seat.isAvailable()) {
    throw new SeatAlreadyReservedError(command.seatId);
  }
  
  // 3. ★ Redis 분산락 획득
  const lockAcquired = await this.redisLockService.acquireWithTimeout(
    command.seatId,  // 락 키
    1000,            // 1초 타임아웃
  );
  
  if (!lockAcquired) {
    throw new Error('Lock acquisition timeout - Please try again');
  }
  
  try {
    // 4. 잔액 조회 및 검증
    const balance = await this.balanceRepository.findByUserId(command.userId);
    if (!balance.hasEnoughBalance(seat.price)) {
      throw new InsufficientBalanceError(balance.amount, seat.price);
    }
    
    // 5. 결제 실행
    const paymentSuccess = await this.paymentGateway.processPayment(
      command.seatId,
      seat.price,
    );
    
    // 6. 비즈니스 로직 진행...
    balance.deduct(seat.price);
    seat.markAsSold();
    // ...
    
  } finally {
    // 7. ★ 락 해제
    await this.redisLockService.release(command.seatId);
  }
}
```

---

## 통합 테스트

**파일**: `test/it/step6-redis-lock.it.spec.ts`

### 테스트 시나리오

| TC | 설명 | 상태 |
|---|---|---|
| TC-STEP6-001 | 동시에 5명이 같은 좌석 예약 시도 | 검증: 약함 |
| TC-STEP6-002 | 캐시 쓰기/읽기/삭제 기본 동작 | 검증: 기본 |
| TC-STEP6-003 | 락 키 범위 미흡 (회차 미포함) | 검증: 안 함 |
| TC-STEP6-004 | 캐시 무효화 메커니즘 부재 | 검증: 안 함 |
| TC-STEP6-005 | 통합 시나리오 (동시 예약) | 검증: 약함 |
| TC-STEP6-006 | 락 해제 안전성 (소유자 검증 없음) | 검증: 안 함 |

---

## 아쉬운 구현 포인트 (리뷰 강의에서 지적 가능)

### 1️⃣ 락 키/범위 선정이 어설픔

**현재 구현**:
```typescript
const key = `lock:seat:${resourceId}`; // lock:seat:1, lock:seat:2, ...
```

**문제점**:
- ❌ `concertId`를 포함하지 않음
  - 다른 회차의 같은 좌석(예: 1월 콘서트, 2월 콘서트 모두 좌석#1)이 경합 위험
  - 실제로는 `lock:seat:{concertId}:{seatId}` 형식이어야 함
  
- ❌ 여러 좌석 예약 시 첫 번째만 락
  - 현재는 단일 좌석만 지원하므로 이슈가 없지만, 향후 다중 좌석 지원 시 위험

**개선 방안**:
```typescript
// ✅ 올바른 형식
const key = `lock:concert:${concertId}:seat:${seatId}`;

// ✅ 여러 좌석 시
const lockKeys = seatIds.map(id => `lock:concert:${concertId}:seat:${id}`);
```

---

### 2️⃣ TTL이 고정값으로 제한적

**현재 구현**:
```typescript
private readonly LOCK_TTL_MS = 3000; // 항상 3초
```

**문제점**:
- ❌ 결제 게이트웨이가 3초를 초과하면 락이 자동 해제됨
  - 외부 결제 시스템이 응답 지연 시 여러 요청이 동시에 진행 가능
  - 예: 결제 완료 후 DB 저장 사이에 다른 요청이 진입
  
- ❌ 모든 작업에 같은 TTL을 적용
  - 캐시: 5분 고정
  - 락: 3초 고정
  - 비즈니스 로직에 따라 유연하지 않음

**개선 방안**:
```typescript
// ✅ 동적으로 계산
const estimatedWorkTimeMs = 2000; // 예상 작업 시간
const lockTTL = estimatedWorkTimeMs + 1000; // 여유시간 추가

// ✅ 자동 갱신 (Watch-based)
// Redlock 패턴에서처럼 주기적으로 TTL 갱신
```

---

### 3️⃣ 락 해제가 안전하지 않음

**현재 구현**:
```typescript
async release(resourceId: string | number): Promise<void> {
  const key = `lock:seat:${resourceId}`;
  try {
    await this.client.del(key);  // ❌ 소유자 검증 없음!
  } catch (error) {
    console.error(`Failed to release lock for ${resourceId}:`, error);
  }
}
```

**문제점**:
- ❌ `value` 검증 없이 무조건 삭제
  - 시나리오: A가 락을 획득 → TTL 3초 만료 → B가 락 획득 → A가 unlock() 호출 → B의 락이 삭제됨!
  - 경합(race condition) 발생
  
- ❌ 소유자(requestId/uuid)를 저장하지 않음
  - 어떤 요청이 락을 가지고 있는지 추적 불가
  - 감시(monitoring) 어려움

**개선 방안**:
```typescript
// ✅ 올바른 구현 (Lua script)
const lockScript = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  else
    return 0
  end
`;

async release(resourceId: string, ownerToken: string): Promise<boolean> {
  const result = await this.client.eval(
    lockScript,
    1,
    `lock:seat:${resourceId}`,
    ownerToken  // 소유자 검증
  );
  return result === 1;
}
```

---

### 4️⃣ 트랜잭션과 락의 혼용이 부적절

**현재 구현**:
```typescript
try {
  const lockAcquired = await this.redisLockService.acquireWithTimeout(...);
  if (!lockAcquired) throw new Error('...');
  
  try {
    // DB 트랜잭션 내부에서 Redis 언어: 네트워크 호출
    const balance = await this.balanceRepository.findByUserId(...);
    // ...
    const paymentSuccess = await this.paymentGateway.processPayment(...);
    // ...
    await this.balanceRepository.save(balance);
    
  } finally {
    await this.redisLockService.release(...);  // 반드시 실행
  }
}
```

**문제점**:
- ❌ 네트워크 호출(결제 게이트웨이)이 DB 트랜잭션을 길게 만듦
  - DB 연결 풀 고갈 위험
  - 타임아웃 증가
  
- ❌ 락 획득 후 비즈니스 로직 실패 시에도 락이 해제됨
  - Lock은 일찍 해제되고, 실제 DB 업데이트는 나중에
  - 두 번째 요청이 진입할 수 있음

**개선 방안**:
```typescript
// ✅ 올바른 순서
1. Redis 분산락 획득 (네트워크 I/O 전에)
2. DB SELECT 시작 (트랜잭션 경계)
3. 데이터 검증
4. 결제 요청 (네트워크, 트랜잭션 외부 또는 별도 처리)
5. DB UPDATE (트랜잭션 커밋)
6. Redis 락 해제
```

---

### 5️⃣ 캐시가 겉보기만 적용

**현재 구현**:
```typescript
async set<T>(key: string, value: T, ttlSeconds = 300): Promise<void> {
  try {
    const serialized = JSON.stringify(value);
    await this.client.setEx(key, ttlSeconds, serialized);
  } catch (error) {
    console.error(`Failed to set cache...`); // 조용히 처리
  }
}
```

**문제점**:
- ❌ TTL이 항상 5분 고정
  - 콘서트 목록(자주 변함) vs 좌석 정보(잘 안 변함) 구분 안 함
  
- ❌ 캐시 무효화(invalidation) 메커니즘 없음
  - 새 콘서트 추가 → 캐시 갱신 안 됨 → 5분 동안 구 데이터 사용
  - 좌석 상태 변경 → 캐시 갱신 안 됨 → 5분 동안 구 상태 사용
  
- ❌ JSON parse 오류 시 조용히 null 반환
  - 캐시 오류가 숨겨짐
  - 클라이언트는 데이터 없음을 모른 채 DB 쿼리

**개선 방안**:
```typescript
// ✅ 명시적 무효화
async invalidateAllConcerts(): Promise<void> {
  const pattern = 'concert:*';
  const keys = await this.client.keys(pattern);
  if (keys.length > 0) {
    await this.client.del(keys);
  }
}

async invalidateConcertSeats(concertId: number): Promise<void> {
  const pattern = `concert:${concertId}:seats:*`;
  const keys = await this.client.keys(pattern);
  if (keys.length > 0) {
    await this.client.del(keys);
  }
}

// 좌석 상태 변경 후 명시적 호출 필요
await this.seatRepository.save(seat);
await this.cacheService.invalidateConcertSeats(seat.concertId);
```

---

### 6️⃣ 락 획득 실패 시 에러 처리가 불명확

**현재 구현**:
```typescript
if (!lockAcquired) {
  throw new Error('Lock acquisition timeout - Please try again');
}
```

**문제점**:
- ❌ 에러 메시지가 모호함 (500 Internal Server Error로 반응)
- ❌ 클라이언트가 "재시도" 할지, "다시 로그인" 할지 알 수 없음
- ❌ 모니터링/분석 어려움 (동시성 제한 vs 네트워크 오류 구분 안 됨)

**개선 방안**:
```typescript
// ✅ 명확한 에러 타입
export class LockAcquisitionFailedError extends Error {
  constructor(public readonly resourceId: string) {
    super(`Failed to acquire lock for ${resourceId}. Try again later.`);
  }
}

// ✅ HTTP 응답 코드
// 409 Conflict: 리소스가 이미 점유됨
// 429 Too Many Requests: 재시도 권장 (Retry-After 헤더)

throw new LockAcquisitionFailedError(command.seatId);
```
