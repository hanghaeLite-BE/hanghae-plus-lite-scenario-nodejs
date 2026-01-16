/**
 * [STEP 8 - 좋은 사례: Application Event]
 * 예약 완료 이벤트
 *
 * 도메인 이벤트: 예약이 확정되었을 때 발생하는 순수한 도메인 상태 변화
 * - eventId: 이벤트를 추적하기 위한 unique identifier (UUID)
 * - 트랜잭션 커밋 이후에만 발행됨 (롤백 시 발행 안됨)
 */
export class ReservationCompletedEvent {
	constructor(
		readonly eventId: string, // UUID
		readonly reservationId: number,
		readonly userId: number,
		readonly concertScheduleId: number,
		readonly seatId: number,
		readonly paidAmount: number,
		readonly occurredAt: Date,
	) {}
}
