# STEP5: 동시성 제어 및 Finalize

## 개요

STEP5는 **동시성 제어(Concurrency Control)**와 **운영 환경 안정성(Finalize)**을 핵심으로 다룹니다.

### 주요 목표
1. **동시성 이슈 식별 및 해결**: 조건부 UPDATE, SELECT FOR UPDATE, 스케줄러 구현
2. **멀티스레드 테스트**: Promise.all로 실제 경쟁 상황 재현
3. **운영 환경 안정화**: 모든 기능의 예외 처리 및 테스트

---

## 1. 동시성 문제 식별

### 1.1 문제 상황

콘서트 예약 서비스에서 발생 가능한 동시성 이슈:

#### A) 좌석 중복 예약
```
User A ──┬─→ SELECT seat WHERE id=1 → AVAILABLE
         │
User B ──┤─→ SELECT seat WHERE id=1 → AVAILABLE
         │
User A ──┴─→ UPDATE seat SET status=RESERVED
User B ────→ UPDATE seat SET status=RESERVED ← 문제! 같은 좌석이 2명에게 예약됨
```

**문제**: Read→Check→Write 사이에 다른 트랜잭션이 끼어들 수 있음

#### B) 잔액 이중 차감 (음수 잔액)
```
User 잔액: 100,000

결제 A (50,000) ──┬─→ SELECT balance WHERE user_id=1 → 100,000
결제 B (60,000) ──┤─→ SELECT balance WHERE user_id=1 → 100,000
                 │
결제 A ────────────→ UPDATE balance SET amount = 50,000
결제 B ────────────→ UPDATE balance SET amount = 40,000 ← 문제! 음수 (100,000 - 50,000 - 60,000 = -10,000)
```

**문제**: 동시에 읽은 잔액이 각각 차감될 때 음수 상황 발생

#### C) 예약 후 결제 지연 문제
```
시간 0분: User A: 좌석을 RESERVED (만료: 10분)
시간 5분: User A: 결제 미처리 → 좌석은 여전히 RESERVED (A가 소유)
시간 11분: 스케줄러가 만료된 좌석을 AVAILABLE로 복구 못함
          → User B는 예약 불가능
```

**문제**: 만료된 예약이 자동 정리되지 않으면 좌석이 영구적으로 묶임

---

## 2. STEP5 해결 전략

### 2.1 솔루션 선택

| 문제 | 해결책 | 구현 위치 |
|------|--------|----------|
| **좌석 중복 예약** | 조건부 UPDATE | `SeatRepositoryAdapter.reserveConditionally()` |
| **잔액 이중 차감** | SELECT FOR UPDATE | `BalanceRepositoryAdapter.deductWithLock()` |
| **만료 좌석 정리** | 스케줄러 + 시간 주입 | `SeatExpirationScheduler` |

---

### 2.2 솔루션 1: 조건부 UPDATE (좌석 예약)

#### 구현 원리
```sql
UPDATE seats
   SET status='RESERVED', 
       reserved_by_user_id=?, 
       reserved_until=?
 WHERE id = ?
   AND concert_id = ?
   AND (status='AVAILABLE' OR (status='RESERVED' AND reserved_until < NOW()))
```

**핵심**: UPDATE 조건에서 SELECT를 함께 처리 → 원자적(Atomic) 연산

```typescript
// SeatRepositoryAdapter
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

#### 장점
- ✅ 락 없이 DB 수준에서 원자성 보장
- ✅ 높은 처리량 (High Throughput)
- ✅ 데드락 위험 없음

#### 트레이드오프
- ❌ 실패한 요청에 대한 재시도 불가능 (조건 재검사 필요)
- ❌ 동시 요청 수가 증가하면 실패율 증가

---

### 2.3 솔루션 2: SELECT FOR UPDATE (잔액 차감)

#### 구현 원리
```sql
START TRANSACTION;
SELECT * FROM balances 
 WHERE user_id = ? 
 FOR UPDATE;  -- 행을 잠금

-- (잔액 확인)
-- (잔액 차감)

UPDATE balances 
   SET amount = ?
 WHERE user_id = ?
COMMIT;
```

**핵심**: 트랜잭션 내에서 행을 잠그고 수정 → 다른 트랜잭션 대기

```typescript
// BalanceRepositoryAdapter
async deductWithLock(userId: number, amount: number): Promise<boolean> {
  const queryRunner = this.dataSource.createQueryRunner();
  await queryRunner.connect();
  await queryRunner.startTransaction();

  try {
    // SELECT FOR UPDATE: balance 행을 잠금
    const balance = await queryRunner.manager
      .createQueryBuilder(BalanceTypeOrmEntity, 'balance')
      .setLock('pessimistic_write')
      .where('balance.userId = :userId', { userId })
      .getOne();

    if (!balance) {
      await queryRunner.rollbackTransaction();
      return false;
    }

    // 잔액 확인
    if (balance.amount < amount) {
      await queryRunner.rollbackTransaction();
      return false;
    }

    // 잔액 차감
    balance.amount -= amount;
    balance.updatedAt = new Date();

    // 저장
    await queryRunner.manager.save(balance);

    await queryRunner.commitTransaction();
    return true;
  } catch (error) {
    await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
  }
}
```

#### 장점
- ✅ 음수 잔액 완벽 방지
- ✅ 실패율 0% (충분한 잔액이 있으면 항상 성공)
- ✅ 정확한 순서 보장

#### 트레이드오프
- ❌ 잠금으로 인한 대기 시간 증가
- ❌ 데드락 가능성 (순서 역방향 접근 시)
- ❌ 낮은 처리량 (Low Throughput)

---

### 2.4 솔루션 3: 스케줄러 + 시간 주입

#### 구현 원리

**문제**: 만료된 RESERVED 좌석이 영구적으로 묶임
```
User A: RESERVED (reserved_until=10:10)
시간 10:20: 스케줄러가 정리하지 않으면?
→ 좌석은 여전히 RESERVED 상태 (User A가 소유하지 않아도)
```

**해결**: 정기적으로 만료된 좌석을 정리
```typescript
// SeatRepositoryAdapter
async releaseExpiredReservations(now: Date): Promise<number> {
  const result = await this.seatRepository
    .createQueryBuilder()
    .update(SeatTypeOrmEntity)
    .set({
      status: SeatStatus.AVAILABLE,
      reservedByUserId: null,
      reservedUntil: null,
      updatedAt: new Date(),
    })
    .where('status = :reserved', { reserved: SeatStatus.RESERVED })
    .andWhere('reservedUntil <= :now', { now })
    .execute();

  return result.affected || 0;
}
```

```typescript
// SeatExpirationScheduler
@Injectable()
export class SeatExpirationScheduler {
  constructor(
    private seatRepository: ISeatRepository,
    private nowProvider: INowProvider,
  ) {}

  async releaseExpiredReservations(): Promise<number> {
    const now = this.nowProvider.now();
    const released = await this.seatRepository.releaseExpiredReservations(now);
    return released;
  }
}

// 실제 환경에서 주기적 실행
@Cron('0 */5 * * * *') // 5분마다
async handleReservationExpiration() {
  const released = await this.scheduler.releaseExpiredReservations();
  console.log(`Released ${released} expired reservations`);
}
```

#### 시간 제어 (테스트용)

```typescript
// FakeNowProvider로 시간을 제어
const nowProvider = new FakeNowProvider();

// 5분 경과
nowProvider.advance(5 * 60 * 1000);

// 스케줄러 실행
const released = await scheduler.releaseExpiredReservations();
```

#### 조건 명확화

```sql
-- RESERVED만 정리 (SOLD는 건드리지 않음)
UPDATE seats
   SET status='AVAILABLE', 
       reserved_by_user_id=NULL, 
       reserved_until=NULL
 WHERE status = 'RESERVED'
   AND reserved_until <= NOW()
```

---

## 3. 멀티스레드 테스트 설계

### 3.1 테스트 방법론

**Promise.all + 동시 실행**으로 실제 경쟁 상황 재현:

```typescript
// 5명이 동시에 같은 좌석을 예약
const results = await Promise.all([
  adapter.reserveConditionally(seatId, concertId, userId1, ..., now),
  adapter.reserveConditionally(seatId, concertId, userId2, ..., now),
  adapter.reserveConditionally(seatId, concertId, userId3, ..., now),
  adapter.reserveConditionally(seatId, concertId, userId4, ..., now),
  adapter.reserveConditionally(seatId, concertId, userId5, ..., now),
]);

// 검증: 정확히 1명만 true
const successCount = results.filter(r => r === true).length;
expect(successCount).toBe(1);
```

### 3.2 필수 테스트 케이스

#### TC-STEP5-001: 좌석 동시성
```
시나리오: 5명이 동시에 같은 좌석 예약
예상: 1명 성공, 4명 실패

구현: 조건부 UPDATE
결과: ✅ PASS
```

#### TC-STEP5-002: 잔액 동시성
```
시나리오: 같은 유저 동시 결제 (5번 × 100,000원)
초기: 500,000원
결과: 5번 성공 → 0원 (음수 없음)

구현: SELECT FOR UPDATE
결과: ✅ PASS
```

#### TC-STEP5-003: 스케줄러
```
시나리오:
- 시간 0분: A, B, C 좌석을 5분, 10분, 15분으로 예약
- 시간 6분: 스케줄러 실행
- 예상: A 복구 (1개), B, C는 유지

구현: releaseExpiredReservations() + FakeNowProvider
결과: ✅ PASS
```

#### TC-STEP5-004: 통합 시나리오
```
시나리오:
1) 라운드 1: 5명 동시 예약 → 1명 성공
2) 우승자 결제 (잔액 차감)
3) 시간 경과 + 스케줄러
4) 라운드 2: 4명 동시 예약 → 1명 성공

구현: reserveConditionally + deductWithLock + scheduler
결과: ✅ PASS (첫 우승자 잔액 차감, 두 번째 우승자는 유지)
```

---

## 4. Finalize: 기능별 테스트

### 4.1 테스트 커버리지

#### TC-FINAL-001: 토큰 (대기열) 관리
```typescript
✅ 토큰 생성 가능
✅ 토큰 유효 기간 검증
✅ 만료 토큰 거절
```

#### TC-FINAL-002: 좌석 예약 (안정성)
```typescript
✅ 예약 가능한 좌석 예약 성공
✅ 이미 예약된 좌석 재예약 불가
✅ 만료 후 재예약 가능
✅ 예외 상황에서도 데이터 무결성 유지
```

#### TC-FINAL-003: 결제 및 잔액 차감 (안정성)
```typescript
✅ 충분한 잔액 → 결제 성공
✅ 부족한 잔액 → 결제 실패
✅ 실패 후에도 음수 잔액 없음
✅ 연속 결제는 누적 차감
✅ 결제와 조회 동시 실행 시에도 일관성 유지
```

#### TC-FINAL-004: 포인트 충전 (안정성)
```typescript
✅ 포인트 충전 가능
✅ 복수 충전은 누적됨
✅ 충전 후 결제 정상 작동
✅ 유효하지 않은 충전액 검증
```

#### TC-FINAL-005: E2E 통합 시나리오
```typescript
✅ 토큰 발급 → 예약 → 결제 → 기록 생성 성공
✅ 예약 실패 → 결제 스킵 → 기록 미생성
```

---

## 5. 트레이드오프 분석

### 5.1 좌석 예약 (조건부 UPDATE)

| 항목 | 평가 |
|------|------|
| **성능** | ⭐⭐⭐⭐⭐ (High Throughput) |
| **일관성** | ⭐⭐⭐⭐⭐ (완벽 보장) |
| **복잡성** | ⭐⭐⭐ (중간) |
| **데드락** | ⭐⭐⭐⭐⭐ (불가능) |
| **실패 복구** | ❌ 재시도 불가 (조건 재검사 필요) |

**결론**: STEP5 요구사항에 적합 ✅

---

### 5.2 잔액 차감 (SELECT FOR UPDATE)

| 항목 | 평가 |
|------|------|
| **성능** | ⭐⭐⭐ (Medium Throughput) |
| **일관성** | ⭐⭐⭐⭐⭐ (완벽 보장) |
| **복잡성** | ⭐⭐⭐⭐ (높음) |
| **데드락** | ⭐⭐⭐ (순서 주의 필요) |
| **실패 복구** | ⭐⭐⭐⭐ (실패율 0%) |

**결론**: 금융 트랜잭션에 최적 ✅

---

### 5.3 스케줄러 (정기 정리)

| 항목 | 평가 |
|------|------|
| **성능** | ⭐⭐⭐⭐ (주기적 유지보수) |
| **일관성** | ⭐⭐⭐⭐⭐ (예약 만료 완벽 정리) |
| **복잡성** | ⭐⭐ (단순) |
| **빠른 복구** | ❌ 최대 주기만큼 대기 (5분 예약 → 최대 5분 후 복구) |

**결론**: 시간 제어로 테스트 가능 ✅

---

## 6. 테스트 결과 요약

### 6.1 동시성 제어 테스트

```
TC-STEP5-001: 좌석 동시성 (조건부 UPDATE)
  ✅ 5명 동시 예약 → 1명만 성공
  ✅ 10명 다른 좌석 → 모두 성공
  ✅ 예약 만료 후 재예약 가능

TC-STEP5-002: 잔액 동시성 (SELECT FOR UPDATE)
  ✅ 5번 동시 결제 → 모두 성공, 음수 없음
  ✅ 잔액 부족 → 일부 실패, 음수 없음
  ✅ 여러 유저 독립적 처리

TC-STEP5-003: 스케줄러 + 시간 제어
  ✅ 만료된 좌석만 복구
  ✅ SOLD 상태는 건드리지 않음
  ✅ 중복 실행해도 안전

TC-STEP5-004: 통합 시나리오
  ✅ 예약 → 결제 → 만료 → 재예약 완벽 작동
```

### 6.2 Finalize 테스트

```
TC-FINAL-001: 토큰 관리
  ✅ 발급, 검증, 만료 처리 모두 안전

TC-FINAL-002: 좌석 예약 (4가지 테스트)
  ✅ 모든 시나리오에서 데이터 무결성 유지

TC-FINAL-003: 결제 (5가지 테스트)
  ✅ 음수 잔액 불가, 일관성 100% 보장

TC-FINAL-004: 포인트 충전 (5가지 테스트)
  ✅ 충전/누적/차감 모두 정확

TC-FINAL-005: E2E 시나리오
  ✅ 성공 흐름: 토큰→예약→결제→기록 완성
  ✅ 실패 흐름: 예약 실패 시 결제 스킵
```

---

## 7. 구현 파일 목록

### 7.1 새로운 파일

| 파일 | 목적 |
|------|------|
| `src/concert-reservation/application/services/seat-expiration.scheduler.ts` | 만료 스케줄러 |
| `test/it/step5-concurrency.it.spec.ts` | 동시성 제어 테스트 |
| `test/it/step5-finalize.it.spec.ts` | Finalize 기능 테스트 |

### 7.2 수정된 파일

| 파일 | 변경사항 |
|------|---------|
| `src/concert-reservation/domain/ports/balance.repository.ts` | `deductWithLock()` 메서드 추가 |
| `src/concert-reservation/domain/ports/seat.repository.ts` | `releaseExpiredReservations()` 메서드 추가 |
| `src/concert-reservation/infrastructure/persistence/typeorm/balance.repository.adapter.ts` | SELECT FOR UPDATE 구현 추가 |
| `src/concert-reservation/infrastructure/persistence/typeorm/seat.repository.adapter.ts` | `releaseExpiredReservations()` 구현 추가 |

---

## 8. 운영 체크리스트

### 배포 전 확인사항

- ☑ 모든 동시성 테스트 통과
- ☑ 멀티스레드 테스트에서 데드락 없음
- ☑ SELECT FOR UPDATE 트랜잭션 타임아웃 설정
- ☑ 스케줄러 주기 설정 (권장: 5분)
- ☑ 로깅: 만료된 좌석 정리 로그 기록
- ☑ 모니터링: 스케줄러 실행 시간 추적

### 모니터링 메트릭

```
- 동시 예약 요청 중 성공률
- 결제 실패율 (잔액 부족)
- 스케줄러 한 번 실행에 정리되는 좌석 수
- SELECT FOR UPDATE 락 대기 시간
```

---

## 9. 마이그레이션 전략

### STEP4 → STEP5 (선택사항)

1. **좌석 예약**: 이미 조건부 UPDATE 구현 → 변경 없음
2. **잔액 차감**: 기존 로직 변경 → `deductWithLock()` 적용 필요
3. **스케줄러**: 신규 추가 → 배포 후 주기적 실행 시작

---

## 10. FAQ

### Q1: 왜 좌석은 조건부 UPDATE, 잔액은 SELECT FOR UPDATE?

**A**: 특성이 다르기 때문입니다.
- **좌석**: "누가" 예약했는지 상관없고, "정확히 1명만" 성공하면 됨 → 조건부 UPDATE 최적
- **잔액**: "음수가 되면 안 됨" → SELECT FOR UPDATE로 일관성 보장 필수

### Q2: SELECT FOR UPDATE가 데드락 걸릴 수 있나?

**A**: 순서를 지키면 안 됩니다.
```
트랜잭션 A: 좌석 1 잠금 → 유저 X 잔액 잠금
트랜잭션 B: 유저 X 잔액 잠금 → 좌석 1 잠금 ← 데드락!
```
**해결**: 항상 유저 잔액 먼저 잠그기

### Q3: 스케줄러가 5분마다 실행되면 만료된 좌석이 최대 5분 묶여있나?

**A**: 네. 만료=10분, 스케줄러 주기=5분이면:
```
예약: 10:00~10:10
만료: 10:10
정리: 10:10~10:15 (최대 5분)
```
**개선**: 주기를 줄이거나 이벤트 기반으로 변경 (이벤트는 STEP7에서 다룸)
