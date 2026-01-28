/**
 * DataPlatformClient
 * 
 * 데이터 플랫폼(외부 API)으로 실시간 예약정보를 전송하는 클라이언트
 * 
 * STEP8: "일반적인 사례" (개선 전)
 * - 문제점: 트랜잭션 내부에서 호출되어 네트워크 지연이 트랜잭션을 늘림
 * - 문제점: 실패 시 전체 로직 실패 또는 애매한 강제 처리
 */

export interface ReservationEventPayload {
  reservationId: number;
  userId: number;
  concertId: number;
  seatId: number;
  paidAmount: number;
  occurredAt: Date;
}

/**
 * 데이터 플랫폼 클라이언트 인터페이스
 */
export interface IDataPlatformClient {
  postReservationEvent(payload: ReservationEventPayload): Promise<void>;
}

/**
 * HTTP 기반 데이터 플랫폼 클라이언트 구현
 */
export class DataPlatformClient implements IDataPlatformClient {
  constructor(
    private baseUrl: string = 'http://localhost:3000',
  ) {}

  async postReservationEvent(
    payload: ReservationEventPayload,
  ): Promise<void> {
    try {
      const response = await fetch(
        `${this.baseUrl}/mock/data-platform/reservations`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        throw new Error(
          `Data platform API error: ${response.status} ${response.statusText}`,
        );
      }

      const data = await response.json();
      return data;
    } catch (error) {
      // STEP8: "일반적인 사례" - 네트워크 에러 처리가 애매함
      // 현재: 예외를 던져서 트랜잭션 전체 실패로 유도 (이것이 문제)
      console.error('Failed to post reservation event to data platform:', error);
      throw error; // 트랜잭션을 실패시키는 "나쁜 패턴"
    }
  }
}
