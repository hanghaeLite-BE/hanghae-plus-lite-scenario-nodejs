import { Injectable, Logger } from '@nestjs/common';
import { ReservationCompletedEvent } from '../domain/events/reservation-completed.event';
import { DataPlatformClient } from '../../infrastructure/external/data-platform-client.service';

/**
 * [STEP 8 - 좋은 사례: Application Event Handler]
 * ReservationCompletedEvent 처리
 *
 * 역할:
 * - 예약 완료 이벤트를 수신하고 데이터 플랫폼에 전송
 * - 트랜잭션 커밋 이후 실행되므로 외부 API 실패가 도메인 로직에 영향을 주지 않음
 *
 * 특징:
 * - 관심사 분리: 도메인 로직과 인프라 로직이 분리됨
 * - 느슨한 결합: ReservationService는 DataPlatformClient를 직접 의존하지 않음
 */
@Injectable()
export class ReservationCompletedEventHandler {
	private readonly logger = new Logger(
		ReservationCompletedEventHandler.name,
	);

	constructor(private readonly dataPlatformClient: DataPlatformClient) {}

	/**
	 * ReservationCompletedEvent 처리
	 * DomainEventBus에서 호출됨
	 */
	async handle(event: ReservationCompletedEvent): Promise<void> {
		try {
			this.logger.log(
				`[EventHandler] Processing ReservationCompletedEvent: ${event.eventId}`,
			);

			// 트랜잭션 커밋 이후 외부 API 호출
			await this.dataPlatformClient.postReservationEvent({
				eventId: event.eventId, // 이벤트 추적용
				reservationId: event.reservationId,
				userId: event.userId,
				scheduleId: event.concertScheduleId,
				seatId: event.seatId,
				paidAmount: event.paidAmount,
				occurredAt: event.occurredAt,
			});

			this.logger.log(
				`[EventHandler] Successfully sent reservation event to data platform: ${event.reservationId}`,
			);
		} catch (error) {
			// ⚠️ 실패 시 로그에 eventId/reservationId를 남겨 추적 가능하게 함
			this.logger.error(
				`[EventHandler] Failed to send reservation event to data platform. ` +
					`EventId: ${event.eventId}, ReservationId: ${event.reservationId}, ` +
					`Error: ${error instanceof Error ? error.message : String(error)}`,
			);

			// 현재는 예외를 던지지 않아서 다른 이벤트 처리에 영향을 주지 않음
			// (하지만 실패 로그는 명확하게 남음)
		}
	}
}
