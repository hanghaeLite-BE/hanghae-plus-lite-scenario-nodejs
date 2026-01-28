# STEP9: Kafka를 이용한 이벤트 기반 아키텍처 (개선 사례)

## 개요
이 단계에서는 STEP8의 "동기적 외부 API 호출" 문제를 해결하기 위해 **Apache Kafka**를 도입합니다.
기존 RESTful 호출(ReservationEventHandler → DataPlatformClient)을 **비동기 메시지 기반**으로 전환하며, 
**"커밋 이후 발행"** 원칙으로 정합성을 보장합니다.

## 학습 목표
- Kafka의 기본 동작 원리 이해
- 이벤트 vs MQ vs 동기 호출의 차이점
- 트랜잭션과 메시지 발행의 순서 문제 해결 (커밋 이후 발행)
- Consumer의 멱등성 처리 (at-least-once 보장)
- 실패 처리 및 DLQ (Dead Letter Queue)

---

## 1. STEP8 vs STEP9 아키텍처 비교

### 1.1 STEP8: 동기 이벤트 패턴 (문제점)
```
예약 확정 
  ↓
ReservationEventHandler 실행 (즉시)
  ↓
DataPlatformClient HTTP 호출 (동기 대기) ← 네트워크 지연
  ↓
응답 시간 = DB 시간 + 네트워크 시간
```

**문제:**
- 이벤트 핸들러가 동기로 동작
- 외부 API 응답을 기다려야 함
- 타임아웃/장애 시 재시도 어려움

### 1.2 STEP9: Kafka 기반 비동기 패턴 (개선됨)
```
QueryRunner 트랜잭션 시작
  ↓
DB 작업 (좌석, 잔액, 예약 저장)
  ↓
트랜잭션 커밋 ← 여기까지만 동기
  ↓
커밋 성공 이후 ReservationCompletedEvent 발행
  ↓
ReservationEventHandler 실행
  ↓
KafkaProducerService.send() → 즉시 반환 (비동기)
  ↓
응답 반환 (빠름!)
  ↓
[별도 프로세스]
KafkaConsumerService: 메시지 수신 → DataPlatformClient 호출
```

**개선:**
- 예약 확정 응답 시간 단축 (외부 API 호출 제외)
- 메시지 지속성 보장 (Kafka에 저장)
- 재시도 메커니즘 간편
- 멱등성 + DLQ로 안정성 확보

---

## 2. STEP9 개선 사항 상세

### 2.1 커밋 이후 발행 (Commit-After-Publish)

**코드 흐름 (Reserve-and-Pay Facade):**

```typescript
// 1. QueryRunner 기반 명시적 트랜잭션 제어
const queryRunner = this.dataSource.createQueryRunner();
await queryRunner.startTransaction();

try {
  // 2. UseCase 호출 (DB 작업만, 이벤트 없음)
  const result = await this.useCase.executeWithQueryRunner(command, queryRunner);
  
  // 3. 트랜잭션 커밋 ← 여기까지만 트랜잭션
  await queryRunner.commitTransaction();
  
  // 4. 커밋 이후에만 이벤트 발행 (중요!)
  const event = new ReservationCompletedEvent(...);
  this.eventEmitter.emit('reservation.completed', event);
  
} catch (error) {
  // 예외 발생 시 롤백
  await queryRunner.rollbackTransaction();
  throw error;
}
```

**효과:**
- ✅ 트랜잭션 실패 시 메시지 미발행
- ✅ 롤백된 결과의 메시지 전파 안 됨
- ✅ 커밋 성공한 데이터만 외부에 노출

### 2.2 토픽/키/버전 설계

**Topic 이름 (버전 포함):**
```
concert.reservation.completed.v1
```
- 이유: 스키마 변경 시 v2 토픽 신규 생성 가능
- 하위 호환성 관리 용이
- Consumer도 v1 구독 유지 가능

**Message Key:**
```typescript
key: String(reservationId)  // = "123"
```
- 이유: 같은 예약 ID → 같은 파티션 → 순서 보장
- 예: 동일 예약의 결제, 취소 메시지가 순서대로 처리

**메시지 구조:**
```typescript
{
  eventId: "550e8400-e29b-41d4-a716-446655440000",  // UUID (멱등성 추적)
  reservationId: 123,
  userId: 456,
  concertId: 789,
  seatId: 101,
  paidAmount: 50000,
  occurredAt: "2026-01-28T10:00:00Z"
}
```

**Headers:**
```typescript
{
  'event-id': '550e8400-e29b-...',  // Consumer에서 중복 감지 사용
  'timestamp': '1706427600000'
}
```

### 2.3 Consumer 멱등성 (at-least-once 보장)

**Kafka 특성:**
- **at-most-once**: 메시지 손실 가능성
- **at-least-once**: 중복 처리 가능성 ← Kafka 기본값
- **exactly-once**: 보장 복잡도 높음 (Outbox 필요)

**STEP9 구현 (메모리 기반):**

```typescript
// 처리된 eventId 저장
private readonly processedEventIds = new Set<string>();

// Consumer 처리
const payload = JSON.parse(message.value);
const eventId = payload.eventId;

// 멱등성 검사
if (this.processedEventIds.has(eventId)) {
  console.log(`Event ${eventId} already processed, skipping`);
  return;  // 중복이므로 스킵
}

// 정상 처리
await this.dataPlatformClient.postReservationEvent(payload);

// 성공 시 기록
this.processedEventIds.add(eventId);
```

**주의사항:**
- 애플리케이션 재시작 시 메모리 초기화
- 프로덕션에서는 DB 테이블 사용 권장

**프로덕션 개선:**
```sql
CREATE TABLE processed_events (
  event_id VARCHAR(36) PRIMARY KEY,
  processed_at TIMESTAMP,
  reservation_id INT
);

-- Consumer에서 처리 전 확인
INSERT INTO processed_events (event_id, processed_at, reservation_id)
VALUES (?, NOW(), ?)
ON CONFLICT (event_id) DO UPDATE SET processed_at = NOW();
```

### 2.4 DLQ (Dead Letter Queue)

**실패 처리 흐름:**
```
메시지 수신
  ↓
DataPlatformClient 호출 시도
  ↓
실패 (네트워크 에러, API 장애 등)
  ↓
DLQ 토픽으로 메시지 전달
  ↓
운영팀이 수동으로 확인/재처리
```

**DLQ 토픽:**
```
concert.reservation.completed.dlq.v1
```

**구현 (handleFailedMessage):**
```typescript
private async handleFailedMessage(payload: KafkaMessage): Promise<void> {
  const dlqMessage = {
    ...payload,
    failedAt: new Date().toISOString(),
    originalTopic: 'concert.reservation.completed.v1'
  };

  await this.producer.send({
    topic: 'concert.reservation.completed.dlq.v1',
    messages: [{
      key: String(payload.reservationId),
      value: JSON.stringify(dlqMessage),
      headers: {
        'event-id': payload.eventId,
        'failed-timestamp': Date.now().toString()
      }
    }]
  });
}
```

---

## 3. 로그/추적

### 3.1 정상 흐름 로그

```
[ReserveAndPayFacade] Transaction committed. 
  Emitting event 550e8400-... for reservation 123

[ReservationEventHandler] Processing event 550e8400-... 
  for reservation 123

[KafkaProducerService] Sending message to topic: 
  concert.reservation.completed.v1
[KafkaProducerService] eventId: 550e8400-..., reservationId: 123
[KafkaProducerService] Message sent successfully to partition: 0

[ReservationEventHandler] Successfully sent event 550e8400-... to kafka

--- 응답 반환 (빠름!) ---

[KafkaConsumerService] Received message: 
  eventId=550e8400-..., reservationId=123, partition=0, offset=100

[KafkaConsumerService] Calling DataPlatformClient for reservation 123

[DataPlatformClient] POST /mock/data-platform/reservations
[MockDataPlatformController] Received data: { reservationId: 123, ... }

[KafkaConsumerService] Successfully processed event 550e8400-... 
  for reservation 123
```

### 3.2 중복 메시지 감지

```
[KafkaConsumerService] Received message: 
  eventId=550e8400-..., reservationId=123, partition=0, offset=101

[KafkaConsumerService] Event 550e8400-... already processed, skipping
```

### 3.3 실패 처리

```
[KafkaConsumerService] Received message: 
  eventId=550e8400-..., reservationId=123, partition=0, offset=102

[DataPlatformClient] Failed to post reservation event to data platform: 
  Connection timeout

[KafkaConsumerService] Error processing event 550e8400-... 
  for reservation 123: Connection timeout

[KafkaConsumerService] Sending failed message to DLQ: 
  concert.reservation.completed.dlq.v1

[KafkaConsumerService] Message sent to DLQ for eventId: 550e8400-...
```

---

## 4. 검증 시나리오

### 4.1 시나리오: 예약 확정 성공

1. **Kafka 클러스터 시작**
   ```bash
   docker-compose -f docker-compose.kafka.yaml up -d
   ```

2. **애플리케이션 시작**
   ```bash
   npm run start:dev
   ```

3. **예약 API 호출**
   ```bash
   curl -X POST http://localhost:3000/concerts/1/seats/1/reserve-pay \
     -H "Content-Type: application/json" \
     -d '{"userId": 1}'
   ```

4. **로그 확인**
   - ✅ ReserveAndPayFacade: "Transaction committed"
   - ✅ KafkaProducerService: "Message sent successfully"
   - ✅ KafkaConsumerService: "Successfully processed event"
   - ✅ MockDataPlatformController: API 호출됨

### 4.2 시나리오: 중복 메시지 처리

1. 동일한 eventId를 가진 메시지 2번 발행
2. **첫 번째 처리:**
   - ✅ DataPlatformClient 호출
   - ✅ processedEventIds에 eventId 저장
3. **두 번째 처리:**
   - ✅ "Event ... already processed, skipping" 로그
   - ✅ DataPlatformClient 호출 안 됨 (멱등성 보장)

### 4.3 시나리오: 실패 처리

1. Mock API를 일시적으로 정지
2. **메시지 수신:**
   - ❌ DataPlatformClient 호출 실패
   - ✅ DLQ로 메시지 전달
3. **복구 후 재처리:**
   - Mock API 재시작
   - 운영팀이 DLQ에서 메시지 꺼내서 재전송

---

## 5. Docker Compose 실행

```bash
# 클러스터 시작
docker-compose -f docker-compose.kafka.yaml up -d

# 토픽 확인
docker exec broker1 kafka-topics --bootstrap-server localhost:9092 --list

# 메시지 모니터링
docker exec broker1 kafka-console-consumer --bootstrap-server localhost:9092 \
  --topic concert.reservation.completed.v1 --from-beginning

# 클러스터 중지
docker-compose -f docker-compose.kafka.yaml down -v
```

---

## 참고 자료

- [Apache Kafka 공식 문서](https://kafka.apache.org/documentation/)
- [KafkaJS 공식 문서](https://kafka.js.org/)
- [Outbox 패턴](https://microservices.io/patterns/data/transactional-outbox.html)
