# STEP4: Infrastructure Layer & Integration Test Guide

## 개요

STEP4는 **Infrastructure (인프라) 계층**을 도입하고, **Testcontainers 기반 MySQL 통합 테스트**를 작성하는 단계입니다.

### 주요 목표
1. **계층 경계 명확화**: Domain/Application → Port → Adapter → TypeORM 흐름
2. **실제 DB 기반 통합 테스트**: SQLite 대체 금지, 반드시 MySQL 사용
3. **시간 제어**: Sleep 제거, NowProvider 주입 방식 도입
4. **동시성 제어(STEP4 방식)**: 락 없이 조건부 UPDATE로 "한 명만 성공" 보장

---

## 1. Infrastructure Layer 왜 필요한가?

### 문제: 포트와 어댑터 없이
```
Domain/UseCase → TypeORM Entity/Repository
```
- Domain이 TypeORM에 의존 → 프레임워크 결합도 높음
- 테스트할 때 실제 DB 강제 (단위 테스트 어려움)
- 변경에 취약함

### 해결: 포트(인터페이스) 도입
```
Domain/UseCase → Port(Interface)
                    ↓
                Adapter(Impl)
                    ↓
                TypeORM Entity/Repository
```

**이점:**
- Domain은 추상화에만 의존 (의존성 역전 원칙)
- 테스트에서 Mock/Fake Adapter 쉽게 주입
- 외부 라이브러리 변경 시 Adapter만 수정

---

## 2. Domain Ports 설계

### ISeatRepository (좌석 저장소 포트)
```typescript
export interface ISeatRepository {
  findById(seatId: number, concertId: number): Promise<Seat | null>;
  save(seat: Seat): Promise<Seat>;
  
  // 동시성 제어용 조건부 UPDATE
  reserveConditionally(
    seatId: number,
    concertId: number,
    userId: number,
    reservedUntil: Date,
    now: Date
  ): Promise<boolean>;
}
```

### INowProvider (시간 프로바이더 포트)
```typescript
export interface INowProvider {
  now(): Date;
}
```
**목적:** 테스트에서 시간을 임의로 제어 가능 (sleep 제거)

---

## 3. Infrastructure Adapters 구현

### SeatRepositoryAdapter: 조건부 UPDATE 패턴

**동시 요청 시 한 명만 성공하는 원리:**

```sql
UPDATE seats
   SET status='RESERVED',
       reserved_until=?,
       reserved_by_user_id=?,
       updated_at=NOW()
 WHERE id=?
   AND concert_id=?
   AND (status='AVAILABLE' OR (status='RESERVED' AND reserved_until < :now))
```

- **affectedRows==1**: 이 요청이 승자 (좌석 상태 변경됨)
- **affectedRows==0**: 다른 유저가 이미 차지 (조건 불만족)
- **락 없음**: DB 수준에서 원자적 UPDATE로 보장

**TypeORM 구현:**
```typescript
async reserveConditionally(
  seatId: number,
  concertId: number,
  userId: number,
  reservedUntil: Date,
  now: Date,
): Promise<boolean> {
  const result = await this.seatRepository
    .createQueryBuilder()
    .update(SeatTypeOrmEntity)
    .set({
      status: SeatStatus.RESERVED,
      reservedByUserId: userId,
      reservedUntil: reservedUntil,
      updatedAt: new Date(),
    })
    .where('id = :seatId', { seatId })
    .andWhere('concertId = :concertId', { concertId })
    .andWhere(
      '(status = :available OR (status = :reserved AND reservedUntil < :now))',
      {
        available: SeatStatus.AVAILABLE,
        reserved: SeatStatus.RESERVED,
        now,
      },
    )
    .execute();

  return result.affected === 1;
}
```

**왜 락을 안 써?**
- STEP4: 조건부 UPDATE로 충분 (성능 우수)
- STEP5: SELECT FOR UPDATE / 낙관락 다룸 (고급 동시성)

---

## 4. 시간 제어: NowProvider 패턴

### 문제: Sleep 기반 테스트
```typescript
// 나쁜 예
it('만료 후 좌석 재예약', async () => {
  await reserve(seatId, userId1, 10); // 10초 유효
  await sleep(11000); // ❌ 느림, 불안정
  await reserve(seatId, userId2, 5); // 재예약
  expect(...).toBe(true);
});
```

### 해결: FakeTimeProvider로 시간 전진
```typescript
// 좋은 예
it('만료 후 좌석 재예약', async () => {
  const fakeNow = new FakeNowProvider();
  let now = fakeNow.now();
  
  // 1단계: 첫 번째 유저 예약 (10분 유효)
  const reservedUntil1 = new Date(now.getTime() + 10 * 60 * 1000);
  await adapter.reserveConditionally(seatId, concertId, userId1, reservedUntil1, now);
  
  // 2단계: 시간 전진 (11분)
  fakeNow.advance(11 * 60 * 1000);
  now = fakeNow.now();
  
  // 3단계: 두 번째 유저 재예약 시도
  const reservedUntil2 = new Date(now.getTime() + 5 * 60 * 1000);
  const success = await adapter.reserveConditionally(seatId, concertId, userId2, reservedUntil2, now);
  
  expect(success).toBe(true); // ✅ 빠르고 안정적
});
```

**FakeNowProvider 구현:**
```typescript
export class FakeNowProvider implements INowProvider {
  private currentTime: Date;

  constructor(initialTime: Date = new Date()) {
    this.currentTime = new Date(initialTime);
  }

  now(): Date {
    return new Date(this.currentTime);
  }

  // 시간을 ms 단위로 전진
  advance(ms: number): void {
    this.currentTime = new Date(this.currentTime.getTime() + ms);
  }

  // 시간을 특정 시점으로 설정
  setTime(time: Date): void {
    this.currentTime = new Date(time);
  }
}
```

---

## 5. Testcontainers MySQL 기반 통합 테스트

### 왜 MySQL?

| 항목 | SQLite | MySQL |
|------|--------|-------|
| 동시성 | 약함 | 강력 |
| 락 처리 | 단순 | 실제 동시 시나리오 |
| 트랜잭션 | 제한적 | 자유로움 |
| **선택** | ❌ | ✅ |

### Testcontainers 설정

**setup.ts:**
```typescript
const initMysql = async () => {
  const mysql = await new MySqlContainer('mysql:8')
    .withDatabase('dbname')
    .withUser('root')
    .withRootPassword('pw')
    .start();

  global.mysql = mysql;
  process.env.DB_HOST = mysql.getHost();
  process.env.DB_PORT = mysql.getPort().toString();
  // ...
};
```

### 테스트 작성 패턴

```typescript
describe('Concert Reservation Integration Tests', () => {
  let datasource: DataSource;
  let seatRepository: Repository<SeatTypeOrmEntity>;
  let seatAdapter: SeatRepositoryAdapter;
  let fakeNowProvider: FakeNowProvider;

  beforeAll(async () => {
    datasource = await getDatasource();
  });

  beforeEach(async () => {
    // 테스트마다 신선한 상태
    await cleanupSeats();
    await setupTestSeats();
  });

  afterEach(async () => {
    await cleanupSeats();
  });

  it('테스트', async () => {
    // 테스트 로직
  });
});
```

---

## 6. 필수 통합 테스트 케이스

### TC-INT-001: 좌석 조건부 UPDATE (단일 유저)
```typescript
it('AVAILABLE 상태의 좌석을 RESERVED로 변경해야 함', async () => {
  const reserved = await seatAdapter.reserveConditionally(
    seatId, concertId, userId, reservedUntil, now
  );
  
  expect(reserved).toBe(true);
  const seat = await seatRepository.findOne({ where: { id: seatId } });
  expect(seat.status).toBe('RESERVED');
  expect(seat.reservedByUserId).toBe(userId);
});
```

### TC-INT-002: 예약 만료 후 재예약
```typescript
it('만료된 RESERVED 좌석을 다른 유저가 예약 가능', async () => {
  // 첫 번째 유저 예약
  await adapter.reserveConditionally(seatId, concertId, userId1, reservedUntil1, now);
  
  // 시간 경과
  fakeNowProvider.advance(11 * 60 * 1000);
  now = fakeNowProvider.now();
  
  // 두 번째 유저 재예약
  const success = await adapter.reserveConditionally(
    seatId, concertId, userId2, reservedUntil2, now
  );
  
  expect(success).toBe(true);
  const seat = await seatRepository.findOne({ where: { id: seatId } });
  expect(seat.reservedByUserId).toBe(userId2);
});
```

### TC-INT-003: 동시 좌석 요청 (한 명만 성공)
```typescript
it('2명이 동시에 예약하면 1명만 성공', async () => {
  const results = await Promise.all([
    adapter.reserveConditionally(seatId, concertId, userId1, reservedUntil, now),
    adapter.reserveConditionally(seatId, concertId, userId2, reservedUntil, now),
  ]);
  
  const successCount = results.filter(r => r === true).length;
  expect(successCount).toBe(1);
  
  const seat = await seatRepository.findOne({ where: { id: seatId } });
  expect([userId1, userId2]).toContain(seat.reservedByUserId);
});
```

### TC-INT-004: 다중 그룹 시나리오
```typescript
it('첫 그룹 중 1명 성공 → 만료 후 두 번째 그룹 중 1명 재성공', async () => {
  // 첫 그룹 동시 요청
  const group1Results = await Promise.all([...]);
  expect(group1Results.filter(r => r).length).toBe(1);
  
  // 시간 경과 후 두 번째 그룹
  fakeNowProvider.advance(6 * 60 * 1000);
  const group2Results = await Promise.all([...]);
  expect(group2Results.filter(r => r).length).toBe(1);
});
```
