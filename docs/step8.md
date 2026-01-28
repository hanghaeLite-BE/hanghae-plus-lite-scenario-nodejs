# STEP8: Application Event - 일반적인 사례 (개선 전)

## 개요

STEP8은 **"일반적인 사례(개선 전)" 단계**입니다.

콘서트 예약 서비스에서 예약 확정 시 **데이터 플랫폼**으로 실시간 예약정보를 전송하는 기능을 구현합니다. 하지만 이 단계는 의도적으로 **개선 포인트가 남는 구현**을 제시합니다. STEP9에서 이를 개선하는 과정을 보여주기 위함입니다.

## 필수 요구사항

✅ **구현 범위**
- DataPlatformClient 생성 (HTTP 기반 외부 API 호출)
- Mock API 엔드포인트 (POST /mock/data-platform/reservations)
- 결제 확정 성공 시 플랫폼으로 데이터 전송
- 기본 통합 테스트

❌ **제외 사항** (STEP9 이후)
- Kafka / 메시지 큐
- Outbox / CDC 패턴
- Saga / 보상 트랜잭션
- Event Sourcing

## 의도적 문제점들

### 1️⃣ 트랜잭션 내부에서 외부 API 호출

**코드:**
```typescript
// ReserveAndPayUseCase.ts (line ~102)
try {
  await this.dataPlatformClient.postReservationEvent({
    reservationId: savedReservation.id,
    userId: savedReservation.userId,
    concertId: savedReservation.concertId,
    seatId: savedReservation.seatId,
    paidAmount: savedReservation.paidPrice,
    occurredAt: savedReservation.createdAt,
  });
} catch (error) {
  console.error('Failed to send reservation event...', error);
  // 실패해도 무시하고 계속
}
```

**문제점:**
- ❌ 네트워크 지연이 **전체 트랜잭션 시간을 늘림**
- ❌ 플랫폼 API가 느리면 사용자 응답 시간도 느려짐
- ❌ 결제 확정 핵심 로직과 데이터 전송이 **결합**되어 있음

**STEP9 개선:**
```typescript
// Event 발행으로 분리 (비동기 처리)
eventBus.publish(new ReservationConfirmedEvent(...));
// UseCase는 즉시 반환
// EventHandler가 별도의 트랜잭션에서 플랫폼 전송 처리
```

### 2️⃣ 관심사 혼재

**현재 구조:**
```
ReserveAndPayUseCase
├─ 도메인 로직
│  ├─ 좌석 확인
│  ├─ 잔액 확인
│  ├─ 결제 처리
│  └─ DB 저장 (좌석, 잔액, 예약)
│
└─ 인프라 로직 (섞여 있음) ❌
   ├─ DataPlatformClient 호출
   ├─ Payload 구성
   └─ 네트워크 에러 처리
```

**STEP9 개선:**
```
ReserveAndPayUseCase
├─ 순수 도메인 로직만
└─ ReservationConfirmedEvent 발행

EventHandler
├─ Event 수신
├─ DataPlatformClient 호출
└─ 재시도 로직
```

### 3️⃣ 실패 처리 애매

```typescript
// 현재: try-catch로 무시
try {
  await this.dataPlatformClient.postReservationEvent(...);
} catch (error) {
  console.error('Failed...');  // 로그만 남기고 무시
}
```

**문제점:**
- ❌ 플랫폼 전송 실패를 감지할 수 없음
- ❌ 데이터 정합성 보장 불가능
- ❌ 재시도 메커니즘 없음
- ❌ 모니터링/알림 어려움

| 시나리오 | 결과 |
|---------|------|
| 예약 성공 + 플랫폼 전송 성공 | ✅ 완벽 동기화 |
| 예약 성공 + 플랫폼 전송 실패 | ⚠️ **데이터 불일치** (로그만 남음) |
| 예약 실패 | ✅ 플랫폼 호출 안 함 |

**STEP9 개선:**
```typescript
// Outbox 패턴으로 보장 전송
class OutboxEvent {
  id: string;
  aggregateId: number;           // reservation.id
  eventType: string;             // 'ReservationConfirmed'
  payload: {...};
  published: boolean;            // 플랫폼 전송 여부
  createdAt: Date;
}

// 트랜잭션 내부:
// 1. 예약 저장
// 2. OutboxEvent 저장 (같은 트랜잭션)
// 3. 커밋
// 4. 별도 프로세스: OutboxEvent 폴링 → 플랫폼 전송 → published = true 업데이트
// 5. 실패 시 재시도 가능
```

## 구현 세부사항

### DataPlatformClient

**파일:** `src/concert-reservation/infrastructure/external/data-platform/data-platform.client.ts`

```typescript
export interface ReservationEventPayload {
  reservationId: number;
  userId: number;
  concertId: number;
  seatId: number;
  paidAmount: number;
  occurredAt: Date;
}

export interface IDataPlatformClient {
  postReservationEvent(payload: ReservationEventPayload): Promise<void>;
}

export class DataPlatformClient implements IDataPlatformClient {
  async postReservationEvent(payload: ReservationEventPayload): Promise<void> {
    const response = await fetch(
      `${this.baseUrl}/mock/data-platform/reservations`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
    
    if (!response.ok) {
      throw new Error(`Data platform API error: ${response.status}`);
    }
  }
}
```

### Mock API 엔드포인트

**파일:** `src/concert-reservation/presentation/controllers/mock-data-platform.controller.ts`

```typescript
@Controller('mock/data-platform')
export class MockDataPlatformController {
  private events: MockReservationEventPayload[] = [];

  @Post('reservations')
  async receiveReservationEvent(
    @Body() payload: MockReservationEventPayload,
  ): Promise<{ success: boolean; message: string }> {
    this.events.push(payload);
    console.log('[MockDataPlatform] Received:', payload);
    return { success: true, message: 'Event stored' };
  }

  @Post('events/list')
  async listEvents() {
    return { count: this.events.length, events: this.events };
  }

  @Post('events/clear')
  async clearEvents() {
    const count = this.events.length;
    this.events = [];
    return { success: true, clearedCount: count };
  }
}
```

### 결제 확정 로직 통합

**파일:** `src/concert-reservation/application/usecases/reserve-and-pay.usecase.ts`

결제 성공 후 예약 기록 생성 완료 시점에서 플랫폼으로 데이터 전송:

```typescript
// 예약 기록 저장 후
const savedReservation = await this.reservationRepository.save(reservation);

// 플랫폼 전송 (트랜잭션 내부에서 실행)
try {
  await this.dataPlatformClient.postReservationEvent({
    reservationId: savedReservation.id,
    userId: savedReservation.userId,
    concertId: savedReservation.concertId,
    seatId: savedReservation.seatId,
    paidAmount: savedReservation.paidPrice,
    occurredAt: savedReservation.createdAt,
  });
} catch (error) {
  console.error('Failed to send event:', error);
  // STEP8: 문제적 패턴 - 실패해도 무시
}
```

## 테스트

**파일:** `test/it/step8-data-platform.it.spec.ts`

### TC-STEP8-001: 기본 플랫폼 전송
```bash
✅ 결제 성공 후 데이터 플랫폼이 호출되어야 함
✅ 전송된 payload는 필수 필드를 포함해야 함
✅ 여러 건의 예약은 각각 플랫폼으로 전송되어야 함
```

### TC-STEP8-002: 플랫폼 호출 실패 처리
```bash
⚠️  플랫폼 호출 실패 시에도 예약은 성공 상태 (문제점 드러냄)
⚠️  플랫폼 호출이 try-catch로 무시되는 패턴 (나쁜 패턴)
```

### TC-STEP8-003: 성능 문제
```bash
⚠️  느린 플랫폼 응답이 트랜잭션 시간을 늘림
```

### TC-STEP8-004: 관심사 혼재
```bash
⚠️  UseCase가 도메인 로직과 플랫폼 전송 로직을 혼재
```

### TC-STEP8-005: 롤백 시나리오
```bash
⚠️  플랫폼 호출 중 장애 시 정합성 보장 불가
```

## 테스트 실행

```bash
# STEP8 테스트만 실행
npm run test:it -- step8-data-platform.it.spec.ts

# 전체 통합 테스트
npm run test:it
```

## 아키텍처 다이어그램 (STEP8 - 현재)

```
┌─────────────────────────────────────────┐
│ ReservationController.reserveAndPay()   │
└────────────────┬────────────────────────┘
                 │
                 ▼
┌─────────────────────────────────────────┐
│ ReserveAndPayFacade.execute()           │
│ (분산락 관리)                           │
└────────────────┬────────────────────────┘
                 │
                 ▼
┌─────────────────────────────────────────┐
│ ReserveAndPayUseCase.execute()          │
├─────────────────────────────────────────┤
│ 1. 좌석 확인                            │
│ 2. 잔액 확인                            │
│ 3. 결제 처리                            │
│ 4. DB 저장 (좌석, 잔액, 예약)           │
│ 5. 플랫폼 전송 ❌ (트랜잭션 내)         │
│    ├─ DataPlatformClient 호출           │
│    └─ 실패 시 무시 (나쁜 패턴)         │
└─────────────────┬───────────────────────┘
                  │
        ┌─────────┴─────────┐
        ▼                   ▼
   [DB 성공]        [플랫폼 전송 시도]
                          │
                    ┌─────┴──────┐
                    ▼            ▼
              [성공: 동기화]  [실패: 불일치] ⚠️
```

## STEP9 개선 예고

다음 단계에서 다음과 같이 개선될 예정입니다:

```typescript
// STEP9: Application Event (개선된 사례)

// 1. 순수 도메인 로직만
const result = await useCase.execute(command);

// 2. Event 발행
const event = new ReservationConfirmedEvent(
  result.reservationId,
  result.userId,
  result.concertId,
  result.seatId,
  result.paidPrice,
);
eventBus.publish(event);

// 3. 별도 Handler에서 처리 (비동기)
@EventListener(ReservationConfirmedEvent)
async onReservationConfirmed(event: ReservationConfirmedEvent) {
  // Outbox 패턴 또는 메시지 큐 활용
  // 재시도, 모니터링 등 구현
}
```

## 요약

| 항목 | STEP8 | STEP9 (예정) |
|------|-------|-------------|
| 플랫폼 전송 위치 | 트랜잭션 내부 | Event Handler (별도) |
| 성능 | ⚠️ 네트워크 지연 영향 | ✅ 비동기 처리 |
| 정합성 | ⚠️ 보장 불가 | ✅ Outbox/CDC로 보장 |
| 관심사 분리 | ❌ 혼재 | ✅ 명확히 분리 |
| 재시도 | ❌ 없음 | ✅ 메커니즘 있음 |
| 모니터링 | ⚠️ 로그만 | ✅ 이벤트 추적 |

**STEP8의 역할:** 일반적인 (평균적인) 구현의 문제점을 명확히 인식하는 단계
**STEP9의 목표:** Application Event 패턴으로 위 문제들을 해결하는 단계
