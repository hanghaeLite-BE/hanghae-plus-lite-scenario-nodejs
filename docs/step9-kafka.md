# STEP9: Kafka를 이용한 이벤트 기반 아키텍처

## 개요
이 단계에서는 STEP8의 "동기적 외부 API 호출" 문제를 해결하기 위해 **Apache Kafka**를 도입합니다.
기존 RESTful 호출(ReservationEventHandler → DataPlatformClient)을 **비동기 메시지 기반**으로 전환합니다.

---

## 1. 이벤트 vs MQ 패턴 비교

### 1.1 STEP8의 문제점: 동기 이벤트 패턴
```
예약 확정 (DB 커밋)
    ↓
ReservationCompletedEvent 발행
    ↓
ReservationEventHandler 실행 (즉시 실행)
    ↓
DataPlatformClient HTTP 호출 (동기 대기)
    ↓
네트워크 지연 발생 → 전체 응답 시간 증가
```

**문제:**
- 이벤트 핸들러가 동기로 동작
- 외부 API 응답을 기다려야 함
- 타임아웃/장애 시 재시도 어려움
- 메시지 손실 가능성 있음

### 1.2 STEP9의 개선: Kafka 기반 비동기 패턴
```
예약 확정 (DB 커밋)
    ↓
ReservationCompletedEvent 발행
    ↓
ReservationEventHandler 실행
    ↓
KafkaProducer: "concert.reservation.completed" 토픽에 메시지 발행
    ↓
(즉시 반환, 응답 시간 단축)
    ↓
[별도 프로세스]
KafkaConsumer: 토픽에서 메시지 소비
    ↓
DataPlatformClient HTTP 호출
```

**장점:**
- 예약 확정과 외부 API 호출 분리
- 응답 시간 단축
- 메시지 지속성 보장 (Kafka 브로커에 저장)
- 재시도 메커니즘 간편
- Consumer 그룹을 통한 확장성

---

## 2. Kafka 핵심 개념

### 2.1 주요 요소

#### **Broker (브로커)**
- Kafka 서버 인스턴스
- 메시지를 저장하고 관리
- 고가용성을 위해 클러스터를 구성 (본 예제: 3개 브로커)

#### **Topic (토픽)**
- 메시지의 논리적 그룹
- 예: `concert.reservation.completed`
- 여러 Partition으로 구성

#### **Partition (파티션)**
- 토픽의 물리적 분할 단위
- 순서 보장 (같은 파티션 내)
- 병렬 처리 기반

#### **Offset (오프셋)**
- 파티션 내 메시지의 위치
- 0부터 시작하는 증가하는 번호
- Consumer가 어디까지 읽었는지 추적

#### **Consumer Group (컨슈머 그룹)**
- 같은 목적의 Consumer들의 집합
- 그룹 내 Consumer들이 파티션을 나누어 처리
- Rebalancing: Consumer 추가/제거 시 자동 재분배

#### **Zookeeper**
- Kafka 클러스터 조정 (coordination)
- Broker 메타데이터 관리
- 리더 선출 등

### 2.2 메시지 구조

```typescript
interface KafkaMessage {
  key: string;           // 같은 key → 같은 파티션 (순서 보장)
  value: string;         // 메시지 페이로드 (JSON)
  headers?: Record<string, string>;
  timestamp?: number;
}
```

본 예제에서는:
```typescript
{
  key: "reservationId",  // 예약 ID
  value: JSON.stringify({
    eventId: "uuid",
    reservationId: 123,
    userId: 456,
    concertId: 789,
    seatId: 101,
    paidAmount: 50000,
    occurredAt: "2025-01-28T10:00:00Z"
  })
}
```

---

## 3. Kafka 장단점

### 3.1 장점

1. **높은 처리량 (High Throughput)**
   - 초당 백만 개 이상의 메시지 처리 가능

2. **메시지 지속성 (Durability)**
   - 메시지가 디스크에 저장됨
   - 컨슈머 장애 시 재처리 가능

3. **비동기 처리**
   - Producer는 메시지 발행 후 즉시 반환
   - 응답 시간 단축

4. **확장성 (Scalability)**
   - 브로커 추가로 처리량 증가
   - 컨슈머 그룹으로 병렬 처리

5. **순서 보장**
   - 같은 키의 메시지 → 같은 파티션 → 순서 보장

### 3.2 단점

1. **복잡성 증가**
   - 클러스터 운영 필요
   - 모니터링/튜닝 필요

2. **지연 시간 (Latency)**
   - 실시간성이 중요한 경우 부적합
   - 메시지 발행-소비 사이 지연 가능

3. **메모리/저장소 필요**
   - 메시지 보관으로 인한 디스크 사용

4. **운영 비용**
   - 추가 인프라 필요
   - 전문 지식 필요

---

## 4. 본 프로젝트의 Kafka 적용

### 4.1 아키텍처

```
┌─────────────────────────────────────────────────┐
│         NestJS 애플리케이션                       │
├─────────────────────────────────────────────────┤
│                                                 │
│  ReserveAndPayUseCase                          │
│  ↓                                              │
│  예약 확정 (DB 저장 + 트랜잭션 커밋)             │
│  ↓                                              │
│  ReservationCompletedEvent 발행                 │
│  ↓                                              │
│  ReservationEventHandler 실행 (즉시)            │
│  ├─→ KafkaProducerService.send()              │
│  │   "concert.reservation.completed"           │
│  │   (메시지 발행, 즉시 반환)                   │
│  ↓  ↓                                           │
│  응답 반환  [비동기 처리]                       │
│             KafkaConsumerService.start()       │
│             ↓                                   │
│             메시지 수신                        │
│             ↓                                   │
│             DataPlatformClient 호출            │
│             ↓                                   │
│             Mock API: POST /mock/data-platform │
│                                                │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│     Kafka 클러스터 (Docker Compose)              │
├─────────────────────────────────────────────────┤
│  Zookeeper                                      │
│  Broker 1, Broker 2, Broker 3                   │
│                                                 │
│  Topic: concert.reservation.completed          │
│  Partitions: 1                                  │
│  Replication Factor: 1 (개발 환경)              │
└─────────────────────────────────────────────────┘
```

### 4.2 메시지 흐름

1. **Producer (ReservationEventHandler)**
   ```
   예약 완료 이벤트 수신
   ↓
   KafkaProducerService.send({
     topic: "concert.reservation.completed",
     key: reservationId,
     value: { eventId, reservationId, userId, ... }
   })
   ↓
   Kafka Broker에 메시지 저장
   ↓
   즉시 반환 (ack 받음)
   ```

2. **Consumer (KafkaConsumerService)**
   ```
   Kafka 토픽 구독
   ↓
   메시지 수신 (폴링)
   ↓
   메시지 파싱 (JSON 역직렬화)
   ↓
   DataPlatformClient.postReservationEvent(payload)
   ↓
   Mock API 호출 (HTTP POST)
   ↓
   메시지 처리 완료 (오프셋 커밋)
   ```

### 4.3 코드 구조

```
src/concert-reservation/infrastructure/kafka/
├── kafka.config.ts           # Kafka 설정
├── kafka-producer.service.ts # Producer 서비스
├── kafka-consumer.service.ts # Consumer 서비스
└── kafka.module.ts           # Kafka 모듈
```

---

## 5. Docker Compose 실행 방법

### 5.1 Kafka 클러스터 시작

```bash
# docker-compose.kafka.yaml 실행
docker-compose -f docker-compose.kafka.yaml up -d

# 실행 확인
docker-compose -f docker-compose.kafka.yaml ps

# 로그 확인
docker-compose -f docker-compose.kafka.yaml logs -f broker1
```

### 5.2 Kafka 토픽 생성 (선택)

```bash
# 토픽 생성 (자동 생성 활성화되어 있으면 불필요)
docker exec broker1 kafka-topics --bootstrap-server localhost:9092 \
  --create --topic concert.reservation.completed \
  --partitions 1 --replication-factor 1

# 토픽 확인
docker exec broker1 kafka-topics --bootstrap-server localhost:9092 --list

# 토픽 상세 정보
docker exec broker1 kafka-topics --bootstrap-server localhost:9092 \
  --describe --topic concert.reservation.completed
```

### 5.3 메시지 모니터링 (개발/디버깅)

```bash
# Console Consumer로 메시지 수신
docker exec broker1 kafka-console-consumer --bootstrap-server localhost:9092 \
  --topic concert.reservation.completed \
  --from-beginning \
  --value-deserializer "org.apache.kafka.common.serialization.StringDeserializer"

# Consumer 그룹 확인
docker exec broker1 kafka-consumer-groups --bootstrap-server localhost:9092 --list

# 특정 Consumer 그룹의 상태
docker exec broker1 kafka-consumer-groups --bootstrap-server localhost:9092 \
  --group concert-reservation-consumer-group --describe
```

### 5.4 Kafka 클러스터 중지

```bash
docker-compose -f docker-compose.kafka.yaml down

# 볼륨(데이터) 포함 삭제
docker-compose -f docker-compose.kafka.yaml down -v
```

---

## 6. 애플리케이션 설정

### 6.1 환경 변수 (.env)

```env
# Kafka 설정
KAFKA_BROKERS=localhost:9092,localhost:9093,localhost:9094
KAFKA_CONSUMER_GROUP_ID=concert-reservation-consumer-group
KAFKA_TOPIC_RESERVATION_COMPLETED=concert.reservation.completed

# 기존 설정 (유지)
DATABASE_URL=...
REDIS_URL=...
```

### 6.2 package.json

```json
{
  "dependencies": {
    "kafkajs": "^2.2.4"
  }
}
```

---

## 7. 검증 시나리오

### 7.1 단일 예약 확정 테스트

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
   curl -X POST http://localhost:3000/reservations/reserve-and-pay \
     -H "Content-Type: application/json" \
     -d '{
       "userId": 1,
       "concertId": 1,
       "seatId": 1,
       "amount": 50000
     }'
   ```

4. **로그 확인**
   
   **예상 로그 (순서대로):**
   
   ```
   [ReservationEventHandler] Processing event @uuid for reservation 123
   [KafkaProducerService] Sending message to topic: concert.reservation.completed
   [KafkaProducerService] Message sent successfully, partition: 0, offset: 0
   [ReservationEventHandler] Successfully sent event @uuid to kafka
   
   [응답 반환 - 빠름]
   
   [KafkaConsumerService] Received message: partition 0, offset 0
   [DataPlatformClient] POST /mock/data-platform/reservations
   [DataPlatformClient] Success response: { ... }
   [MockDataPlatformController] Received data: { reservationId: 123, ... }
   ```

### 7.2 로그 분석

- **Producer 로그**: Kafka에 메시지 발행 확인
- **Consumer 로그**: 메시지 수신 및 처리 확인
- **Mock API 로그**: 외부 API 호출 확인
- **응답 시간**: Producer 단계에서만 기록되므로 빠름

---

## 9. 참고 자료

- [Apache Kafka 공식 문서](https://kafka.apache.org/documentation/)
- [KafkaJS 공식 문서](https://kafka.js.org/)
- [Outbox 패턴 (Transactional Outbox)](https://microservices.io/patterns/data/transactional-outbox.html)
