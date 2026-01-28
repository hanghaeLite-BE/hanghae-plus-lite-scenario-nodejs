# STEP6: Distributed Lock + Cache (Sample Solution)

## 개요

STEP6은 Redis를 활용한 **분산락(Distributed Lock)**과 선택적 **캐싱(Caching)**을 구현하는 과제입니다.
- 핵심: 분산 환경에서 동시성 문제를 Redis 분산락으로 해결
- 추가: 간단한 캐시 적용으로 조회 성능 개선

---

## 1. 분산락 설계 및 구현

### 1.1 분산락의 목적

각 서버/인스턴스가 동일한 리소스(좌석, 잔액)에 동시에 접근할 때:
- DB 트랜잭션 격리 수준으로도 해결 못하는 동시성 문제 존재
- 특정 **비즈니스 범위**에서 "정확히 하나의 요청만 통과"되어야 할 때 필요

**예시:**
- 좌석 1개 예약에 10개 요청 동시 진입 → 1명만 성공해야 함
- 사용자 잔액에 동시 결제 → 정확한 차감 보장

### 1.2 락 키 설계 (범위 최소화)

```
**좌석 락:**
- 키: lock:seat:{concertId}:{seatId}
- 목적: 특정 좌석의 중복 예약 방지
- 범위: 좌석 단위 (필요 최소한)

**잔액 락:**
- 키: lock:balance:{userId}
- 목적: 사용자 잔액 동시 차감 방지 (이중 차감, 음수 방지)
- 범위: 사용자별 (여러 좌석 예약 시에도 필요)
```

**주의:**
- 필요 이상으로 큰 범위 금지 (모든 예약을 한 락으로 잠금 X)
- 필요 이상으로 작은 범위도 비효율적 (예: 좌석 섹션 단위는 과도함)

### 1.3 RedisDistributedLockManager 구현

#### acquire (락 획득)

```typescript
async acquire(key: string, ttlMs: number): Promise<string | null> {
  const ownerToken = uuidv4();
  const result = await this.redis.set(key, ownerToken, 'NX', 'PX', ttlMs);
  
  if (result === 'OK') {
    return ownerToken;
  }
  return null;
}
```

- **SET key value NX PX ttlMs**
  - NX: key가 없을 때만 설정 (원자적 "Compare-And-Set")
  - PX: 밀리초 단위 TTL
  - value: UUID (소유자 증명 토큰)

#### release (락 해제) - WATCH/MULTI 기반

```typescript
async release(key: string, ownerToken: string): Promise<boolean> {
  const maxRetries = 3;
  let retries = 0;

  while (retries < maxRetries) {
    try {
      // 1. 락 감시
      await this.redis.watch(key);

      // 2. 소유 확인
      const currentOwner = await this.redis.get(key);
      if (currentOwner !== ownerToken) {
        await this.redis.unwatch();
        return false; // 내 락이 아님
      }

      // 3. 트랜잭션 수행
      const result = await this.redis
        .multi()
        .del(key)
        .exec();

      if (result === null) {
        // key가 변경됨, 재시도
        retries++;
        continue;
      }

      return true; // 성공
    } catch (error) {
      await this.redis.unwatch();
      throw error;
    }
  }

  return false; // 재시도 초과
}
```

**설계 원칙:**
- Lua 스크립트 없음 → 코드로 읽힐 수 있고 유지보수 친화적
- WATCH/MULTI/EXEC: 낙관적 잠금 (Optimistic Locking)
- 재시도 로직: key 변경 시 자동 재시도

### 1.4 TTL (Time-To-Live) 설정

```typescript
private readonly LOCK_TTL_MS = 10000; // 10초
```

**결정 근거:**
- **최소값:** 비즈니스 로직 실행 시간 (DB 트랜잭션 + 결제 게이트웨이 호출)
- **최댓값:** 락 고착 상황 발생까지 대기 시간
- **선택값 10초:** 결제 게이트웨이 호출(~2-3초) + 여유분(~5초) + DB 작업(~1초)

**너무 짧으면:** 작업 중에 락이 만료되어 데이터 일관성 깨짐
**너무 길면:** 락 고착 시 오래 대기, 사용자 경험 악화

---

## 2. DB 트랜잭션과 분산락 혼용

### 2.1 권장 흐름

```
┌─────────────────────────────────────────────────────────┐
│ 위: 분산락 (Redis), 아래: DB 트랜잭션 (TypeORM)           │
└─────────────────────────────────────────────────────────┘

1. (네트워크) 좌석 락 획득 ← 트랜잭션 아님
2. (네트워크) 잔액 락 획득 ← 트랜잭션 아님
3. (DB) 트랜잭션 시작
   ├─ 좌석 조회 후 상태 확인
   ├─ 잔액 조회 후 확인
   ├─ 결제 실행
   ├─ 좌석 상태 변경 저장
   ├─ 잔액 차감 저장
   ├─ 예약 기록 생성 저장
   └─ 트랜잭션 COMMIT
4. (네트워크) 잔액 락 해제
5. (네트워크) 좌석 락 해제
```

### 2.2 코드 구조 (ReserveAndPayFacade)

```typescript
@Injectable()
export class ReserveAndPayFacade {
  private readonly LOCK_TTL_MS = 10000;

  constructor(
    private useCase: ReserveAndPayUseCase,
    private lockManager: DistributedLockManager,
  ) {}

  async execute(command: ReserveAndPayCommand): Promise<ReserveAndPayResult> {
    const seatLockKey = `lock:seat:${command.concertId}:${command.seatId}`;
    const balanceLockKey = `lock:balance:${command.userId}`;

    // ① 좌석 락 획득 (네트워크 I/O)
    const seatLockToken = await this.lockManager.acquire(
      seatLockKey,
      this.LOCK_TTL_MS,
    );
    if (!seatLockToken) {
      throw new Error('Seat is being reserved by another user'); // 409
    }

    let balanceLockToken: string | null = null;
    try {
      // ② 잔액 락 획득 (네트워크 I/O)
      balanceLockToken = await this.lockManager.acquire(
        balanceLockKey,
        this.LOCK_TTL_MS,
      );
      if (!balanceLockToken) {
        throw new Error('User balance is being updated by another request'); // 409
      }

      try {
        // ③ UseCase 호출 (DB 트랜잭션 내 비즈니스 로직)
        return await this.useCase.execute(command);
      } finally {
        // ④ 잔액 락 해제 (try/finally로 보장)
        if (balanceLockToken) {
          await this.lockManager.release(balanceLockKey, balanceLockToken);
        }
      }
    } finally {
      // ⑤ 좌석 락 해제 (try/finally로 보장)
      if (seatLockToken) {
        await this.lockManager.release(seatLockKey, seatLockToken);
      }
    }
  }
}
```

### 2.3 주의점

**1. 락 획득을 DB 트랜잭션 "외부"에서 수행**
- ❌ 잘못: 트랜잭션 내부에서 락 획득 (트랜잭션 시간 과도함, 데드락 위험)
- ✓ 올바름: 트랜잭션 전에 락 획득 (짧은 대기, 명확한 책임)

**2. try/finally로 락 해제 보장**
- 유스케이스 실행 중 예외 발생해도 반드시 해제
- 해제 실패는 로깅만 하고 예외 발생하지 않음 (회피할 방법 없으므로)

**3. 교착 위험 최소화**
- 항상 같은 순서로 락 획득 (좌석 → 잔액)
- 만약 역순(잔액 → 좌석)이면, 한 스레드는 좌석 기다리고 다른 스레드는 잔액 기다림 → 교착

**4. 408/409 상태코드**
- 락 실패 시 409 Conflict 반환 (클라이언트 재시도 가능)
- 타임아웃은 구현하지 않음 (즉시 실패 또는 무한 대기, 중간값 없음)

---

## 3. 통합 테스트

### 3.1 TC-DLOCK-001: 좌석 동시성 테스트

```typescript
// 테스트 시나리오
- 콘서트 1, 좌석 1에 대해
- 사용자 1~5가 동시에 예약 시도
- 예상 결과:
  ✓ 1명 성공 (HTTP 200)
  ✓ 4명 실패 (HTTP 409)
  ✓ DB 좌석 상태: SOLD
  ✓ DB 예약 기록: 정확히 1개
```

**동시성 구현:**
```typescript
const concurrentRequests = userIds.map((userId) =>
  request(app.getHttpServer())
    .post(`/concerts/${concertId}/seats/${seatId}/reserve-pay`)
    .send({ userId })
);
const results = await Promise.all(concurrentRequests);
```

**검증:**
```typescript
const successCount = results.filter(r => r.status === 200).length;
expect(successCount).toBe(1); // 정확히 1명

const reservationCount = await datasource.query(
  `SELECT COUNT(*) as count FROM reservations WHERE seat_id = ?`,
  [seatId],
);
expect(reservationCount[0].count).toBe(1);
```

### 3.2 TC-DLOCK-002: 잔액 일관성 테스트

```typescript
// 테스트 시나리오
- 사용자 1(잔액 충분)이
- 다른 2개 좌석을 동시에 예약 시도
- 예상 결과:
  ✓ 0~2명 성공 (경합 결과에 따라)
  ✓ 최종 잔액 ≥ 0 (음수 불가)
  ✓ 차감액이 정확함
```

**검증:**
```typescript
const initialBalance = await getBalance(userId);
const concurrentRes = await Promise.allSettled([
  reserveRequest(seatId1),
  reserveRequest(seatId2),
]);
const successCount = concurrentRes.filter(r => r.status === 'fulfilled' && r.value.status === 200).length;
const finalBalance = await getBalance(userId);

expect(finalBalance).toBeGreaterThanOrEqual(0); // 음수 방지
expect(initialBalance - finalBalance).toBe(seatPrice * successCount); // 정확한 차감
```

### 3.3 DistributedLockManager 단위 테스트

```typescript
// 기본 동작
✓ 락 획득 → 토큰 반환
✓ 중복 획득 → null (실패)
✓ 올바른 토큰 해제 → true
✓ 잘못된 토큰 해제 → false
✓ 해제 후 재획득 가능
```

---

## 4. 캐싱 (선택 과제)

### 4.1 Cache-Aside 패턴

```
조회 요청
  ↓
캐시 조회 (Redis)
  ├─ HIT: 캐시에서 반환 ✓ 빠름
  └─ MISS: DB 조회 → 캐시 저장 → 반환 (첫 요청만 느림)
```

### 4.2 Concert 목록 조회 캐싱

```typescript
// 캐시 키
concert:list

// TTL
300초 (5분)

// 구현
async getAllConcerts(): Promise<ConcertEntity[]> {
  // 1. 캐시 확인
  const cached = await this.cacheManager.get<ConcertEntity[]>('concert:list');
  if (cached) {
    console.log('[Cache HIT]');
    return cached;
  }

  // 2. DB 조회
  console.log('[Cache MISS]');
  const concerts = await this.concertRepository.findAll();

  // 3. 캐시 저장
  await this.cacheManager.set('concert:list', concerts, 300);
  return concerts;
}
```

### 4.3 캐시 무효화

```typescript
async invalidateCache(): Promise<void> {
  await this.cacheManager.deleteByPattern('concert:*');
}
```

**시나리오:**
- 콘서트 정보 변경 API 호출
- 관련 캐시 삭제 (`concert:*` 패턴)
- 다음 조회부터 새 데이터 반영

### 4.4 캐시 테스트

```typescript
// TC-CACHE-001: 캐시 히트/미스
✓ 첫 조회: DB에서 (MISS) + 캐시 저장
✓ 두 번째 조회: 캐시에서 (HIT)
✓ 결과 동일

// TC-CACHE-002: 무효화
✓ 캐시로 채운 후
✓ invalidateCache() 호출
✓ 캐시 삭제 확인
✓ 다시 조회하면 새 캐시 생성

// CacheManager 기본 동작
✓ 데이터 저장/조회
✓ 배열 직렬화/역직렬화
✓ 패턴 기반 삭제
```

---

## 5. 파일 구조

```
src/
├── shared/
│   └── infrastructure/
│       └── redis/
│           ├── distributed-lock.manager.ts    ← 분산락 실제 구현
│           ├── cache.manager.ts               ← 캐시 구현
│           ├── redis.config.ts                ← Redis 클라이언트 설정
│           └── redis.module.ts                ← Redis DI 모듈

├── concert-reservation/
│   ├── application/
│   │   ├── facades/
│   │   │   └── reserve-and-pay.facade.ts      ← 락 적용한 파사드
│   │   ├── usecases/
│   │   │   └── reserve-and-pay.usecase.ts     ← 원래 비즈니스 로직 (변경 없음)
│   │   └── dtos/
│   ├── presentation/
│   │   └── controllers/
│   │       └── reservation.controller.ts       ← Facade 사용으로 업데이트
│   └── concert-reservation.module.ts          ← Redis 모듈 임포트

├── concert/
│   ├── services/
│   │   └── concert.service.ts                  ← Cache-Aside 적용
│   └── concert.module.ts                       ← Redis 모듈 임포트

test/it/
├── step6-distributed-lock.it.spec.ts          ← 분산락 테스트
├── step6-cache.it.spec.ts                     ← 캐시 테스트
├── setup.ts                                     ← MySQL + Redis 컨테이너
└── down.ts                                      ← 컨테이너 정리
```

---

## 6. 테스트 실행

```bash
# 통합 테스트 실행 (Testcontainers 사용)
npm run test:it

# 로그 예시
  Step6: Distributed Lock (e2e)
    TC-DLOCK-001: 좌석 동시성
      ✓ 정확히 1명만 성공해야 하고, 나머지는 409
    TC-DLOCK-002: 잔액 일관성
      ✓ 잔액 일관성을 유지해야 함
    DistributedLockManager
      ✓ 락을 획득하고 해제할 수 있어야 함
      ✓ 같은 키에 대해 이미 획득된 락은 실패해야 함
      ✓ 잘못된 토큰으로 락 해제 시도 시 실패해야 함

  Step6: Cache (e2e)
    TC-CACHE-001: 콘서트 목록 조회 캐싱
      ✓ 첫 조회는 DB에서, 두 번째 조회는 캐시에서
    TC-CACHE-002: 캐시 무효화
      ✓ 캐시 무효화 시 다시 DB에서 조회해야 함
    CacheManager 기본 동작
      ✓ 캐시에 데이터를 저장하고 조회할 수 있어야 함
      ✓ 배열 데이터도 캐싱 가능해야 함
      ✓ 패턴 기반 캐시 삭제가 동작해야 함

  15 passing (5234ms)
```

---

## 7. 평가 포인트 (교육 관점)

### ✓ 잘 이해한 것

1. **분산락의 목적**: DB 격리 수준과 별개로 "비즈니스 범위 단위"의 동시성 제어
2. **락 범위 최소화**: 좌석 단위, 사용자 단위 → 불필요한 대기 최소화
3. **소유자 토큰 안전성**: UUID 기반 검증으로 잘못된 해제 방지
4. **Tx와 분산락 분리**: 락을 Tx 외부에서 획득 → 짧은 시간, 명확한 책임
5. **try/finally 해제 보장**: 예외 발생해도 반드시 청소
6. **교착 위험 회피**: 일정한 락 획득 순서

### ✓ 캐싱 이해

1. **Cache-Aside 패턴**: 조회 로직이 캐시 관리 책임
2. **TTL 설정**: 너무 길지 않고(5분) 너무 짧지 않게
3. **무효화 전략**: 필요 시 패턴 기반 삭제

### ⚠ 피한 것

- ❌ Redisson(완제품 라이브러리) → 직접 구현
- ❌ Lua 스크립트 → WATCH/MULTI로 대체
- ❌ 메시지큐/Kafka → Redis만 사용
- ❌ 과도한 범위 락 → 최소 필요 범위로

---

## 8. 프로덕션 체크리스트

### 운영 고려사항

- [ ] TTL 설정: 비즈니스 로직 실행 시간 + 여유분 (4~10초)
- [ ] 락 경합 시 HTTP 409 반환: 클라이언트 재시도 로직 필요
- [ ] 캐시 TTL과 비즈니스 요구사항: 5분 이상이 적절한가?
- [ ] Redis 메모리 모니터링: 캐시와 락 키가 메모리 부족 유발하는가?
- [ ] 패턴 기반 삭제의 성능: 많은 키가 있으면 SCAN 사용 고려
- [ ] 테스트 환경과 운영 환경의 Redis 버전 일치 확인

### 확장 가능성

- **분산락 개선**: Redisson 도입(재시도 자동화, 타임아웃 설정 가능)
- **캐시 개선**: TTL 동적 설정, 캐시 워밍, 무효화 이벤트 기반
- **모니터링**: Redis 메트릭(히트율, 메모리 사용량), 락 경합 횟수 추적

---

## 9. 자주 하는 질문 (FAQ)

**Q: 왜 Lua 스크립트를 안 쓰나요?**
A: 팀 컨센서스가 없을 수 있으므로, WATCH/MULTI로 구현. 코드로 읽혀서 유지보수 친화적.

**Q: 분산락이 없으면 뭐가 깨져요?**
A: DB 트랜잭션만으로는:
- T1이 seat 조회(AVAILABLE) → T2도 조회(AVAILABLE) → 둘 다 SOLD로 변경 가능
- T1이 balance 조회(100) → T2도 조회(100) → 둘 다 -100으로 변경 → 음수 발생

**Q: TTL이 10초인데 작업이 12초 걸리면?**
A: 락이 TTL 만료되어 해제 → 다른 스레드가 동시 진입 → 데이터 불일치. TTL은 최악의 시나리오 + 여유분으로 설정.

**Q: 캐시가 꼭 필요한가?**
A: 선택 과제. 읽기가 많은 API(예: 콘서트 목록)에만 적용. 수정/삭제 API에는 캐시 적용 X

**Q: 여러 서버 인스턴스면 어떻게?**
A: Redis가 중앙집중식이므로 모든 인스턴스가 같은 분산락을 공유 → 안전성 보장.

---

## 참고 자료

- Redis Documentation: https://redis.io/commands
- NestJS Caching: https://docs.nestjs.com/techniques/caching
- Distributed Locks in Redis: https://redis.io/topics/distlock

