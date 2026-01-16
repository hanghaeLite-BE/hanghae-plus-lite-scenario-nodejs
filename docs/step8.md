# STEP 8: Application Event - 아쉬운 사례

## 📌 목표

콘서트 예약 서비스에서 **예약 확정 시점에 실시간 예약정보**를 외부 데이터 플랫폼으로 전송합니다.

---

## 🎯 구현 시나리오

### 흐름

```
1. 사용자가 예약 확정을 요청
2. 예약 확정 트랜잭션 수행:
   - 예약 상태를 PENDING → CONFIRMED로 변경
   - 좌석 상태를 RESERVED → SOLD로 변경
   - 포인트 차감
   ➡️ [NEW] 데이터 플랫폼으로 예약 이벤트 전송 (HTTP 호출)
3. 외부 데이터 플랫폼이 이벤트를 수신 & 저장
4. 응답 반환
```

### 예약 이벤트 Payload

```json
{
  "reservationId": 123,
  "userId": 456,
  "scheduleId": 789,
  "seatId": 100,
  "paidAmount": 50000,
  "occurredAt": "2025-01-16T18:30:00Z"
}
```

---

## 😕 아쉬운 사례의 문제점

### 1️⃣ 트랜잭션 내부에서 외부 API 호출

**파일**: `src/ticketing/application/services/reservation.service.ts`

```typescript
const updatedReservation = await this.txHost.withTransaction(async () => {
    // 예약 상태 변경
    // 좌석 상태 변경
    // 포인트 차감
    
    // ❌ 문제: 트랜잭션 내부에서 외부 HTTP 호출!
    await this.dataPlatformClient.postReservationEvent({
        reservationId: updatedReservation.id,
        userId,
        scheduleId: seat.scheduleId,
        seatId: seat.id,
        paidAmount: updatedReservation.purchasePrice,
        occurredAt: new Date(),
    });
    
    return updatedReservation;
});
```

**영향**:
- 🔴 **네트워크 지연**: 외부 API가 느리면 전체 트랜잭션 시간이 길어짐
- 🔴 **시간초과 위험**: 5초 타임아웃으로 설정했으나 실제 환경에서는 불충분
- 🔴 **연쇄 롤백 위험**: 포인트 차감 ✓ → 외부 API 100% 실패 → 전체 롤백

### 2️⃣ 관심사의 혼재

**도메인 로직**과 **인프라 로직**이 한 메서드에 섞여 있음:

```typescript
// 도메인 로직
reservation.setConfirmed();
seat.setSold();
await this.paymentService.use(userId, reservation.purchasePrice);

// ⚠️ 인프라 로직 (데이터 플랫폼 전송)
await this.dataPlatformClient.postReservationEvent({...});
```

**영향**:
- 테스트가 복잡해짐
- 비즈니스 로직 변경 시 외부 시스템 의존성도 함께 변경됨
- 재사용성 감소

### 3️⃣ 실패 처리 미흡

DataPlatformClient에서의 에러 처리:

```typescript
async postReservationEvent(payload: ReservationEventPayload): Promise<void> {
    try {
        const response = await fetch(url, {...});
        
        if (!response.ok) {
            // ⚠️ 4xx/5xx도 그냥 경고만 로그
            this.logger.warn(`Failed to post. Status: ${response.status}`);
            return; // 예외 던지지 않음 ❌
        }
    } catch (error) {
        // ⚠️ 네트워크 에러도 로그만 출력
        this.logger.error(`Error posting: ${error.message}`);
        // 예외 던지지 않음 ❌
    }
}
```

**영향**:
| 시나리오 | 결과 | 문제 |
|---------|------|------|
| API 성공 | ✓ 예약 확정 + 플랫폼 전송 | OK |
| API 500 에러 | ✓ 예약 확정 + 플랫폼 전송 **안됨** | ❌ 데이터 손실 |
| 네트워크 타임아웃 | ✓ 예약 확정 + 플랫폼 전송 **안됨** | ❌ 데이터 손실 |

---

## 📂 구현 파일

### 1. DataPlatformClient
**파일**: `src/ticketing/infrastructure/external/data-platform-client.service.ts`

```typescript
@Injectable()
export class DataPlatformClient {
    async postReservationEvent(payload: ReservationEventPayload): Promise<void> {
        // 외부 HTTP API 호출 (fetch 사용)
        // - 5초 타임아웃 설정 (짧음)
        // - 에러 처리: 로그만 출력, 예외 안 던짐
    }
}
```

**특징**:
- 외부 API를 직접 호출 (네트워크 의존)
- 타임아웃이 짧음 (5초)
- 재시도 없음
- 실패 시 조용히 실패

### 2. Mock Data Platform Controller
**파일**: `src/ticketing/controllers/mock-data-platform.controller.ts`

```typescript
@Controller('mock/data-platform')
export class MockDataPlatformController {
    @Post('reservations')
    async postReservation(@Body() payload: ReservationEventPayload) {
        // 메모리에 이벤트 저장 (테스트용)
        this.receivedEvents.push(payload);
        return { success: true, eventId: `evt_${Date.now()}` };
    }
}
```

**역할**:
- DataPlatformClient의 호출을 수신
- 메모리에 저장 (테스트 검증용)
- 실제 외부 API를 시뮬레이션

### 3. ReservationService 수정
**파일**: `src/ticketing/application/services/reservation.service.ts`

```typescript
async confirmReservation(...): Promise<PaymentResponseDto> {
    const updatedReservation = await this.txHost.withTransaction(async () => {
        // 기존 로직...
        
        // ❌ 아쉬운 부분: 트랜잭션 내부에서 외부 API 호출
        await this.dataPlatformClient.postReservationEvent({
            reservationId: updatedReservation.id,
            userId,
            scheduleId: seat.scheduleId,
            seatId: seat.id,
            paidAmount: updatedReservation.purchasePrice,
            occurredAt: new Date(),
        });
        
        return updatedReservation;
    });
}
```

---

## 🧪 테스트

**파일**: `src/ticketing/application/services/reservation.service.step8.e2e.spec.ts`

### 테스트 케이스

#### 1. Mock Platform 호출 검증
```typescript
it('[아쉬운 사례] 예약 확정 성공 시 mock data platform endpoint가 호출되어야 한다', async () => {
    // 예약 확정 후
    // mock platform에서 1건의 이벤트가 수신되었는지 검증
    const events = mockDataPlatformController.getReceivedEvents();
    expect(events.length).toBe(1);
    expect(events[0].reservationId).toBe(reservationId);
});
```

#### 2. Multiple Events 전송
```typescript
it('[아쉬운 사례] 여러 건의 예약 확정으로 multiple events가 전송된다', async () => {
    // 2건의 예약 확정
    // mock platform에서 2건의 이벤트 수신 확인
    const events = mockDataPlatformController.getReceivedEvents();
    expect(events.length).toBe(2);
});
```

#### 3. 타이밍 이슈 (의도했지만 검증 안함)
```typescript
it('[아쉬운 사례] 트랜잭션 내부에서 외부 API 호출이 있으므로 타이밍 이슈 발생 가능', async () => {
    // 예약 확정 소요 시간 측정
    // 외부 API 호출로 인한 지연 확인
    console.log(`예약 확정 소요 시간: ${endTime - startTime}ms`);
});
```

### 테스트 실행

```bash
npm run test:e2e -- --testNamePattern="STEP 8"
```

또는

```bash
npm run test -- reservation.service.step8.e2e.spec.ts
```

---

## 📋 Module 등록

**파일**: `src/ticketing/ticketing.module.ts`

```typescript
@Module({
    providers: [
        ReservationService,
        DataPlatformClient, // ✨ 새로 추가
        // ...
    ],
    controllers: [
        ReservationController,
        MockDataPlatformController, // ✨ 새로 추가
        // ...
    ],
})
export class TicketingModule {}
```

---

## 📝 정리

### STEP 8의 목표

✅ 예약 확정 시 외부 데이터 플랫폼으로 실시간 예약정보 전송

### 아쉬운 사례의 핵심

❌ **트랜잭션 내부에서 외부 API를 직접 호출**
- 네트워크 의존성 증가
- 전체 시스템 성능 저하
- 데이터 손실 위험
- 코드 복잡도 증가

---

## 🚀 실행 방법

### 애플리케이션 시작
```bash
npm run dev
```

### 예약 확정 API 호출
```bash
curl -X POST http://localhost:3000/ticketing/reservation/confirm \
  -H "Authorization: Bearer ${PAYMENT_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "reservationId": 1,
    "paymentToken": "token..."
  }'
```

### Mock Platform 이벤트 확인 (개발용)
```bash
# 현재는 메모리에 저장되므로,
# MockDataPlatformController.getReceivedEvents()로 확인
# (테스트에서 검증)
```
