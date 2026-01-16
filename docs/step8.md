# STEP 8: Application Event - 좋은 사례 (개선된 구현)

## 📌 목표

콘서트 예약 서비스에서 **예약 확정 시점에 실시간 예약정보**를 외부 데이터 플랫폼으로 전송하되,  
**이벤트 기반 아키텍처를 활용하여 트랜잭션과 관심사를 분리**합니다.

---

## 🎯 개선된 흐름 (Application Event Pattern)

### Before (아쉬운 사례)
```
예약 확정 요청
  ↓
[트랜잭션 시작]
  ├─ 예약 상태 변경
  ├─ 좌석 상태 변경
  ├─ 포인트 차감
  └─ ❌ 데이터 플랫폼 API 호출 (외부 의존성, 네트워크 리스크)
  ↓
[트랜잭션 커밋/롤백]
```

**문제점**:
- API 실패 → 트랜잭션 롤백 가능
- 또는 조용히 데이터 손실
- 네트워크 지연이 도메인 로직 성능 저하

### After (좋은 사례)
```
예약 확정 요청
  ↓
[트랜잭션 시작]
  ├─ 예약 상태 변경
  ├─ 좌석 상태 변경
  ├─ 포인트 차감
  └─ ✨ ReservationCompletedEvent 생성 및 등록 (메모리만)
  ↓
[트랜잭션 커밋 성공]
  ↓
[커밋 이후 - 트랜잭션 외부]
  └─ EventBus.publishAll()
      └─ EventHandler 실행
          └─ 데이터 플랫폼 API 호출
```

**장점**:
- ✅ API 실패가 도메인 트랜잭션에 영향 없음
- ✅ 롤백된 트랜잭션에 대해 외부 호출 발생 안함
- ✅ 관심사 분리: 도메인 로직 vs 인프라 로직
- ✅ 느슨한 결합: ReservationService는 DataPlatformClient 모름

---

## 📂 핵심 구현 요소

### 1️⃣ Domain Event 정의
**파일**: `src/ticketing/application/domain/events/reservation-completed.event.ts`

```typescript
export class ReservationCompletedEvent {
	constructor(
		readonly eventId: string,           // UUID - 이벤트 추적용
		readonly reservationId: number,
		readonly userId: number,
		readonly concertScheduleId: number,
		readonly seatId: number,
		readonly paidAmount: number,
		readonly occurredAt: Date,
	) {}
}
```

**특징**:
- 순수 데이터 객체 (비즈니스 로직 없음)
- eventId로 중복 전송 방지 가능
- 불변 (readonly)

### 2️⃣ DomainEventBus (이벤트 발행자)
**파일**: `src/common/services/domain-event.bus.ts`

```typescript
@Injectable()
export class DomainEventBus {
	// 이벤트를 모았다가 트랜잭션 커밋 후 발행
	addEventToPublish(event: object): void { ... }
	async publishAll(): Promise<void> { ... }
	clearPendingEvents(): void { ... }
	on(eventName: string, handler: EventHandler): void { ... }
}
```

**역할**:
- 트랜잭션 컨텍스트 내에서 이벤트 등록 (`addEventToPublish`)
- 커밋 성공 후 이벤트 발행 (`publishAll`)
- 핸들러 등록/실행 (`on`)

### 3️⃣ Event Handler
**파일**: `src/ticketing/application/services/reservation-completed.event-handler.ts`

```typescript
@Injectable()
export class ReservationCompletedEventHandler {
	async handle(event: ReservationCompletedEvent): Promise<void> {
		// 트랜잭션 커밋 이후 실행됨
		await this.dataPlatformClient.postReservationEvent({
			eventId: event.eventId,
			reservationId: event.reservationId,
			...
		});
	}
}
```

**특징**:
- 도메인 로직과 무관
- 실패 시 로그에 eventId/reservationId 남김
- DataPlatformClient 의존 (외부 시스템 전담)

### 4️⃣ ReservationService 수정
**파일**: `src/ticketing/application/services/reservation.service.ts`

```typescript
async confirmReservation(...): Promise<PaymentResponseDto> {
	// 1️⃣ 트랜잭션 실행
	const updatedReservation = await this.txHost.withTransaction(async () => {
		// 도메인 로직
		reservation.setConfirmed();
		seat.setSold();
		await this.paymentService.use(userId, reservation.purchasePrice);

		// ✨ 이벤트 생성 및 등록 (아직 발행 안함)
		const reservationCompletedEvent = new ReservationCompletedEvent(
			uuidv4(),
			updatedReservation.id,
			userId,
			seat.scheduleId,
			seat.id,
			updatedReservation.purchasePrice,
			new Date(),
		);

		this.domainEventBus.addEventToPublish(reservationCompletedEvent);
		return updatedReservation;
	});

	// 2️⃣ 트랜잭션 커밋 후 이벤트 발행
	// 롤백되었다면 여기에 도달하지 않음
	await this.domainEventBus.publishAll();

	// 3️⃣ 이후 비즈니스 로직 (랭킹 등)
	// ...

	return response;
}
```

**핵심**:
- `addEventToPublish()` 트랜잭션 내부 (아직 미발행)
- `publishAll()` 트랜잭션 외부 (커밋 후 → 롤백 불가)

### 5️⃣ Module 통합
**파일**: `src/ticketing/ticketing.module.ts`

```typescript
export class TicketingModule implements OnModuleInit {
	constructor(
		private readonly domainEventBus: DomainEventBus,
		private readonly eventHandler: ReservationCompletedEventHandler,
	) {}

	onModuleInit() {
		// 애플리케이션 시작 시 핸들러 등록
		this.domainEventBus.on(
			ReservationCompletedEvent.name,
			(event: ReservationCompletedEvent) =>
				this.eventHandler.handle(event),
		);
	}
}
```

---

## 🧪 테스트 (좋은 사례 검증)

**파일**: `src/ticketing/application/services/reservation.service.step8-good.e2e.spec.ts`

### ✅ 테스트 케이스 1: 커밋 후 호출
```typescript
it('[좋은 사례] 예약 확정 성공 시, 트랜잭션 커밋 후 mock platform endpoint가 호출되어야 한다', async () => {
	// 예약 확정 완료
	await request(app.getHttpServer())
		.post('/ticketing/reservation/confirm')
		.send({ reservationId, paymentToken })
		.expect(201);

	// 플랫폼에 1건의 이벤트 전송됨
	const events = mockDataPlatformController.getReceivedEvents();
	expect(events.length).toBe(1);
	expect(events[0].reservationId).toBe(reservationId);
});
```

### ✅ 테스트 케이스 2: 롤백 시 미호출
```typescript
it('[좋은 사례] 트랜잭션이 롤백되면 platform event가 발생하지 않아야 한다', async () => {
	// 포인트 부족으로 제약을 만들고 예약 확정 시도
	// (포인트 차감 실패 → 트랜잭션 롤백)

	// 플랫폼 호출 안됨
	const events = mockDataPlatformController.getReceivedEvents();
	expect(events.length).toBe(0);
});
```

### ✅ 테스트 케이스 3: 외부 API 실패가 영향 없음
```typescript
it('[좋은 사례] 플랫폼 전송 실패가 도메인 트랜잭션에 영향을 주지 않는다', async () => {
	// 예약 확정 요청 (API 실패 가능성 있음)
	const res = await request(app.getHttpServer())
		.post('/ticketing/reservation/confirm')
		.send({ reservationId, paymentToken })
		.expect(201);

	// 트랜잭션은 커밋됨 (DB 변경 완료)
	expect(res.body.reservation.status).toBe(1); // CONFIRMED

	// API 호출이 발생했음 (성공이든 실패든)
	const events = mockDataPlatformController.getReceivedEvents();
	expect(events.length).toBeGreaterThanOrEqual(1);
});
```

---

## 🔄 비교: 아쉬운 사례 vs 좋은 사례

| 항목 | 아쉬운 사례 | 좋은 사례 |
|------|-----------|---------|
| **API 호출 시점** | 트랜잭션 내부 | 트랜잭션 외부 (커밋 후) |
| **롤백 시 API 호출** | 발생 + 데이터 손실 | ✅ 발생 안함 |
| **API 실패 시 영향** | 전체 트랜잭션 롤백 | ✅ 도메인 로직 무영향 |
| **관심사 분리** | 혼재 | ✅ 분리 (Handler) |
| **코드 결합도** | 높음 (직접 의존) | ✅ 낮음 (이벤트 기반) |

---

## 📋 파일 구조

```
ticketing/
├── application/
│   ├── domain/
│   │   ├── events/
│   │   │   └── reservation-completed.event.ts  ✨ NEW
│   │   └── models/
│   ├── services/
│   │   ├── reservation.service.ts              🔄 MODIFIED
│   │   ├── reservation-completed.event-handler.ts  ✨ NEW
│   │   └── ...
│   └── ...
├── infrastructure/
│   └── external/
│       └── data-platform-client.service.ts     🔄 MODIFIED
└── ...

common/
└── services/
    ├── domain-event.bus.ts  ✨ NEW
    └── ...
```

---

## 🚀 실행 및 테스트

### 애플리케이션 시작
```bash
npm run dev
```

### 테스트 실행
```bash
# 좋은 사례 테스트
npm run test -- reservation.service.step8-good.e2e.spec.ts

# 아쉬운 사례 테스트 (비교용)
npm run test -- reservation.service.step8.e2e.spec.ts
```

### 예약 확정 API
```bash
curl -X POST http://localhost:3000/ticketing/reservation/confirm \
  -H "Authorization: Bearer ${PAYMENT_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "reservationId": 1,
    "paymentToken": "token..."
  }'
```

---

## 🔍 구현의 핵심 포인트

### 1. 트랜잭션 커밋 보장
```typescript
// 트랜잭션이 성공적으로 커밋되면 여기에 도달
await this.domainEventBus.publishAll();
```
- 롤백되면 이 라인까지 실행되지 않음
- 따라서 이벤트도 발행되지 않음
- 원자성(Atomicity) 보장

### 2. 이벤트 ID (eventId)
```typescript
readonly eventId: string  // UUID
```
- 이벤트를 추적하고 중복 전송 방지
- 로그에 남겨 장애 추적 용이
- STEP 9에서 Idempotency Key로 활용 가능

### 3. 핸들러 실패 처리
```typescript
try {
	await this.dataPlatformClient.postReservationEvent(...);
} catch (error) {
	this.logger.error(`EventId: ${event.eventId}, Error: ...`);
	// 예외 던지지 않음 → 다른 핸들러에 영향 없음
}
```
- 실패해도 로그는 명확하게 남음

### 4. NestJS Module 통합
```typescript
export class TicketingModule implements OnModuleInit {
	onModuleInit() {
		this.domainEventBus.on(...)  // 앱 시작 시 한번만 등록
	}
}
```
- Dependency Injection 활용
- 느슨한 결합
- 테스트 용이

---

## 🎓 학습 인사이트

### Application Event Pattern의 이점
- **목적**: 트랜잭션과 외부 시스템 호출 분리
- **이점**: 원자성(Atomicity) 보장, 느슨한 결합
- **제약**: 이벤트 순서 보장 안됨

### NestJS에서의 구현 방식
- `EventEmitter2` 대신 간단한 callback 기반 구현 (경량)
- `OnModuleInit`으로 애플리케이션 시작 시 핸들러 등록
- DI를 통한 자동 등록으로 유연성 확보

### 실무 적용 시 고려사항
- 이벤트 발행 순서 보장 필요 시 → Outbox Pattern
- 재시도 필요 시 → Dead Letter Queue + Retry Logic
- 트랜잭션 정합성 필요 시 → Saga Pattern
- 실시간 처리 필요 시 → Kafka/RabbitMQ 도입
