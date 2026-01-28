# STEP8: Application Event 패턴 (일반 사례 → 개선 사례)

## 개요

본 문서는 **STEP8**의 두 가지 구현을 다룹니다.

콘서트 예약 서비스에서 예약 확정 시 **데이터 플랫폼**으로 실시간 예약정보를 전송하는 기능을 구현합니다.
- **STEP8 (일반 사례)**: 의도적으로 문제점을 남긴 구현 → 트랜잭션 내 외부 호출, 관심사 혼재, 실패 처리 애매
- **STEP8 (개선 사례)**: Application Event로 개선 → commit 이후 이벤트 발행, 관심사 분리, 플랫폼 호출 독립성

## STEP8: 일반적인 사례 (개선 전) 

### 문제점 1️⃣: 트랜잭션 내부에서 외부 API 호출

**코드:**
```typescript
// ReserveAndPayUseCase.execute()
const savedReservation = await this.reservationRepository.save(reservation);

// 트랜잭션 내부에서 외부 API 호출 ❌
try {
  await this.dataPlatformClient.postReservationEvent({...});
} catch (error) {
  console.error('Failed...', error);
  // 무시하고 계속
}
```

**문제점:**
- ❌ 네트워크 지연이 **전체 트랜잭션 시간을 늘림**
- ❌ 플랫폼 API가 느리면 사용자 응답 시간도 느려짐
- ❌ 결제 확정 핵심 로직과 데이터 전송이 **결합**되어 있음

### 문제점 2️⃣: 관심사 혼재

**현재 구조:**
```
ReserveAndPayUseCase.execute()
├─ 도메인 로직
│  ├─ 좌석 확인
│  ├─ 잔액 확인
│  ├─ 결제 처리
│  └─ DB 저장
│
└─ 인프라 로직 (섞여 있음) ❌
   ├─ DataPlatformClient 호출
   ├─ Payload 구성
   └─ 네트워크 에러 처리 (무시)
```

**문제:**
- ❌ UseCase가 비즈니스 로직 + 플랫폼 전송을 동시에 담당
- ❌ 테스트 및 유지보수 어려움

### 문제점 3️⃣: 실패 처리 애매

```typescript
try {
  await this.dataPlatformClient.postReservationEvent(...);
} catch (error) {
  console.error('Failed...');
  // 로그만 남기고 무시 (나쁜 패턴)
}
```

**문제점:**
- ❌ 플랫폼 전송 실패를 감지할 수 없음
- ❌ 데이터 정합성 보장 불가능
- ❌ 재시도 메커니즘 없음

| 시나리오 | 결과 |
|---------|------|
| 예약 ✅ + 플랫폼 ✅ | 완벽 동기화 |
| 예약 ✅ + 플랫폼 ❌ | **데이터 불일치** (로그만 남음) |
| 예약 ❌ | 플랫폼 호출 안 함 |

---

## STEP8 (개선 사례): 좋은 사례

### 핵심 개선: Application Event + QueryRunner 기반 트랜잭션

**STEP8 개선의 구조:**

```
ReservationController
         ↓
  ReserveAndPayFacade
         ↓
┌─────────────────────────────────────┐
│ QueryRunner 트랜잭션 시작            │
├─────────────────────────────────────┤
│ 1. UseCase.executeWithQueryRunner()  │
│    (순수 도메인 로직만)              │
├─────────────────────────────────────┤
│ 2. queryRunner.commitTransaction()   │
│    ✅ DB 커밋 완료                   │
├─────────────────────────────────────┤
│ 3. eventEmitter.emit(...)            │
│    (commit 이후에만 실행) ✅          │
└─────────────────────────────────────┘
         ↓
  ReservationEventHandler (@OnEvent)
         ↓
  DataPlatformClient.postReservationEvent()
  (트랜잭션 외부에서 독립적으로 실행)
```

### 개선 1️⃣: 트랜잭션과 외부 호출 분리

**콤밋 이후에만 이벤트 발행:**

```typescript
// ReserveAndPayFacade.execute()
const queryRunner = this.dataSource.createQueryRunner();
await queryRunner.connect();
await queryRunner.startTransaction();

try {
  // DB 작업만 수행 (트랜잭션 내)
  const result = await this.useCase.executeWithQueryRunner(
    command,
    queryRunner,
  );

  // ✅ 커밋 성공
  await queryRunner.commitTransaction();

  // ✅ 커밋 이후에만 이벤트 발행
  this.eventEmitter.emit('reservation.completed', 
    new ReservationCompletedEvent(...));
} catch (error) {
  // 롤백 → 이벤트는 발행되지 않음
  await queryRunner.rollbackTransaction();
  throw error;
} finally {
  await queryRunner.release();
}
```

**효과:**
- ✅ 네트워크 호출이 트랜잭션 외부 → DB 커밋 시간 단축
- ✅ 롤백되면 이벤트 자동으로 발행 안 됨 → 데이터 일관성 보장
- ✅ 플랫폼 전송이 느려도 사용자 응답 빠름

### 개선 2️⃣: 관심사 명확히 분리

**구조:**

```typescript
// 1. ReserveAndPayUseCase.executeWithQueryRunner()
// 순수하게 도메인 로직만 수행
// - 좌석 확인, 잔액 확인, 결제, DB 저장
// - 외부 API 호출 없음
// - 이벤트 발행 없음

// 2. ReservationEventHandler
// 이벤트를 받아서 플랫폼 전송만 담당
@OnEvent('reservation.completed')
async handleReservationCompleted(event: ReservationCompletedEvent) {
  // 플랫폼 전송 로직
  await this.dataPlatformClient.postReservationEvent({...});
}
```

**효과:**
- ✅ 도메인 로직과 인프라 로직 완벽히 분리
- ✅ 테스트 및 유지보수 용이
- ✅ 향후 이벤트 핸들러 추가 쉬움 (예: 알림, 로깅, 분석 등)

### 개선 3️⃣: 실패 처리 명확화

**EventHandler에서 실패 로그:**

```typescript
@OnEvent('reservation.completed')
async handleReservationCompleted(event: ReservationCompletedEvent) {
  try {
    await this.dataPlatformClient.postReservationEvent({...});
  } catch (error) {
    // ✅ eventId와 reservationId 포함 (추적 가능)
    console.error(
      `Failed to send event ${event.eventId} for reservation ${event.reservationId}`,
      error,
    );
    // 향후 재시도, 보장전송 등 구현 가능
  }
}
```

**효과:**
- ✅ DB는 이미 커밋되어 있음 → 데이터 손실 없음
- ✅ 플랫폼 전송 실패가 도메인 로직에 영향 없음
- ✅ 추적 가능한 로그로 운영 팀이 모니터링 가능

---

## 핵심 구현: ReservationCompletedEvent

**파일:** `src/concert-reservation/application/events/reservation-completed.event.ts`

```typescript
export class ReservationCompletedEvent {
  readonly eventId: string;           // UUID로 고유 식별
  readonly reservationId: number;
  readonly userId: number;
  readonly concertId: number;
  readonly seatId: number;
  readonly paidAmount: number;
  readonly occurredAt: Date;
  readonly createdAt: Date;

  constructor(
    reservationId: number,
    userId: number,
    concertId: number,
    seatId: number,
    paidAmount: number,
    occurredAt: Date,
  ) {
    this.eventId = randomUUID();  // 이벤트 추적 ID
    this.reservationId = reservationId;
    // ...
  }
}
```

---

## 핵심 구현: EventHandler

**파일:** `src/concert-reservation/application/events/handlers/reservation.event-handler.ts`

```typescript
@Injectable()
export class ReservationEventHandler {
  constructor(private dataPlatformClient: IDataPlatformClient) {}

  @OnEvent('reservation.completed')
  async handleReservationCompleted(
    event: ReservationCompletedEvent,
  ): Promise<void> {
    try {
      console.log(`Processing event ${event.eventId}...`);
      
      await this.dataPlatformClient.postReservationEvent({
        reservationId: event.reservationId,
        userId: event.userId,
        concertId: event.concertId,
        seatId: event.seatId,
        paidAmount: event.paidAmount,
        occurredAt: event.occurredAt,
      });

      console.log(`Event ${event.eventId} sent successfully`);
    } catch (error) {
      // 플랫폼 전송 실패해도 도메인은 영향 없음
      console.error(
        `Failed to send event ${event.eventId} for reservation ${event.reservationId}`,
        error,
      );
    }
  }
}
```

---

## 테스트

### STEP8 테스트

**파일:** `test/it/step8-data-platform.it.spec.ts`

- TC-STEP8-001: 기본 플랫폼 전송
- TC-STEP8-002: 플랫폼 호출 실패 처리 (문제점 드러냄)
- TC-STEP8-003: 네트워크 지연 (성능 문제)
- TC-STEP8-004: 관심사 혼재 (구조적 문제)
- TC-STEP8-005: 롤백 시나리오 (정합성 문제)

**파일:** `test/it/step8-improved-event.it.spec.ts`

```bash
TC-STEP8-A: 커밋 이후에만 이벤트 발행/전송
✅ 결제 확정 성공(커밋) → 플랫폼 호출 1회
✅ 결제 확정 실패(롤백) → 플랫폼 호출 0회

TC-STEP8-B: 플랫폼 호출 실패가 도메인에 영향 없음
✅ 플랫폼 500 에러 → DB 커밋은 성공 (정합성 유지)

TC-STEP8-C: 관심사 분리
✅ UseCase는 도메인 로직만, EventHandler가 플랫폼 전송

TC-STEP8-D: 성능 및 정합성 개선 확인
```

### 테스트 실행

```bash
# STEP8 테스트
npm run test:it -- step8-data-platform.it.spec.ts

# STEP8 개선 테스트
npm run test:it -- step8-improved-event.it.spec.ts

# 전체 테스트
npm run test:it
```

---

## 비교표

| 항목 | 문제점 | 개선안 |
|------|----------------|--------------|
| **트랜잭션 제어** | UseCase 내 암묵적 | Facade에서 QueryRunner 명시적 |
| **외부 호출 시점** | 트랜잭션 내부 | commit 이후 |
| **트랜잭션 시간** | ⚠️ 네트워크 포함 | ✅ DB만 포함 |
| **롤백 시 이벤트** | ⚠️ 경우에 따라 발행됨 | ✅ 절대 발행 안 됨 |
| **플랫폼 실패 영향** | ⚠️ 로그만 남음 (추적 불가) | ✅ eventId로 추적 가능 |
| **관심사 분리** | ❌ 혼재 | ✅ 명확히 분리 |
| **test 단위** | ⚠️ 도메인+인프라 섞임 | ✅ 도메인과 인프라 분리 가능 |
| **확장성** | ❌ 새 이벤트 핸들러 추가 어려움 | ✅ 새 핸들러 쉽게 추가 가능 |

---

## STEP8 구현 흐름도

```
[사용자] --request--> [ReservationController]
                              |
                              v
                      [ReserveAndPayFacade]
                              |
                ┌─────────────┴──────────────┐
                v                            v
        [QueryRunner]              [분산락 매니저]
        시작 트랜잭션              좌석/잔액 락
                |
                v
        [ReserveAndPayUseCase]
        .executeWithQueryRunner()
        (순수 도메인 로직)
                |
         ┌──────┴──────┐
         v             v
      성공           실패
     commit        rollback
        |             |
        v             v
    ✅emit()        ❌ no emit
  reservation.
   completed
        |
        v
[EventEmitter2]
        |
        v
[ReservationEventHandler]
  @OnEvent('reservation.completed')
        |
        v
[DataPlatformClient]
  .postReservationEvent()
        |
     ┌──┴──┐
     v     v
   성공   실패
     ✅   위험하지 않음
        (로그만 남음)
```
