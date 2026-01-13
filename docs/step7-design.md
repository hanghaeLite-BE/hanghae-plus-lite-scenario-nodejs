# STEP 7: Redis 기반 랭킹 시스템 설계 보고서 (좋은 사례)

## 1. 개요
콘서트 예약 시나리오에서 단순히 "인기"가 아닌, 실제 고객의 구매 확정 데이터를 기반으로 한 **"빠른 매진 랭킹"**을 구현하였습니다. Lua 스크립트를 사용하지 않고도 Redis의 원자적 명령어와 DB 정합성 전략을 결합하여 데이터 일관성을 확보하였습니다.

## 2. 랭킹 시스템 디자인
### 지표 정의: "빠른 매진 속도"
- **공식**: `soldOutDuration = soldOutAt - salesStartAt`
- **salesStartAt**: 해당 콘서트의 최초 결제 확정 시각
- **soldOutAt**: 모든 좌석이 "결제 확정(SOLD)"된 시각
- **목표**: 매진까지 걸린 시간이 짧을수록 상위 랭킹에 위치

### Redis 설계 (Key/TTL)
- **랭킹 데이터** (`Sorted Set`)
    - Key: `ranking:soldout_speed`
    - Score: `durationMillis` (오름차순 정렬 시 빠른 순서)
    - TTL: 30일
- **집계 정보** (`Hash`)
    - Key: `concert:{concertId}:sales`
    - Field: `totalSeats`, `soldCount`
    - TTL: 7일
- **시점 정보** (`String`)
    - Key: `concert:{concertId}:sales:salesStartAt`, `soldOutAt`
    - Value: `epochMillis`
    - TTL: 7일

## 3. 핵심 개선 포인트
### Lua 없이 원자성 및 일관성 확보 (Team-Friendly)
1.  **DB Source of Truth**: Redis의 `soldCount`는 결제 성공 시마다 DB의 `confirmedCount`를 조회하여 `HSET`으로 덮어씁니다. 이를 통해 분산 환경에서의 카운트 오차를 자동 보정합니다.
2.  **멱등성 보장 (SET NX)**: `salesStartAt`과 `soldOutAt` 기록 시 `SET NX` 명령을 사용하여 **최초 1회**만 성공하도록 보장합니다.
3.  **랭킹 반영 1회 보장**: `soldOutAt` 기록(SET NX)에 성공한 단 하나의 요청(Thread)만이 랭킹(`ZADD`)을 업데이트합니다. 이를 통해 중복 반영이나 불필요한 연산을 방지합니다.

### 레이어 침범 해결 (Clean Architecture)
- `IRankingRepository` 인터페이스(Port)를 정의하여 비즈니스 로직과 저수준 인프라를 분리했습니다.
- `ReservationService`는 인터페이스에만 의존하며, 구체적인 Redis 연산은 `RankingRedisRepository` 어댑터 클래스에서 담당합니다.

## 4. 테스트 전략
- **동시성 테스트**: `Promise.all`을 이용해 동시에 여러 결제 확정 요청이 발생할 때, 매진 시각 기록과 랭킹 등록이 정확히 1번만 발생하는지 검증했습니다.
- **정합성 테스트**: 결제 완료 후 Redis의 `soldCount`가 DB의 실제 결제 완료 수량과 일치하는지 확인했습니다.

## 5. 회고 (아쉬운 사례 vs 좋은 사례)
- **아쉬운 사례**는 단순히 예약 시도 횟수를 카운트하여 "가짜 인기"를 보여줄 위험이 있었으나, **좋은 사례**는 실제 결제 데이터를 기준으로 엄밀한 랭킹을 산출합니다.
- Lua 대신 Node.js 코드와 Redis 기본 명령의 조합을 선택함으로써 팀 전체의 코드 이해도를 높이면서도 요구되는 수준의 정합성을 달성했습니다.
- TTL 정책을 명시적으로 도입하여 Redis 메모리 관리를 체계화했습니다.
