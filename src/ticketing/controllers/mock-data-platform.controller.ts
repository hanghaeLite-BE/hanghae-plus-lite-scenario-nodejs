import { Body, Controller, Logger, Post } from '@nestjs/common';

/**
 * [STEP 8 - 아쉬운 사례]
 * Mock 데이터 플랫폼 엔드포인트
 * 
 * 실제 외부 API 없이 예약 이벤트를 수신하는 엔드포인트
 * DataPlatformClient.postReservationEvent()에서 호출됨
 */

export interface ReservationEventPayload {
	eventId: string;
	reservationId: number;
	userId: number;
	scheduleId: number;
	seatId: number;
	paidAmount: number;
	occurredAt: Date;
}

@Controller('mock/data-platform')
export class MockDataPlatformController {
	private readonly logger = new Logger(MockDataPlatformController.name);
	// 메모리에 저장된 이벤트들 (테스트용)
	private readonly receivedEvents: ReservationEventPayload[] = [];

	@Post('reservations')
	async postReservation(
		@Body() payload: ReservationEventPayload,
	): Promise<{ success: boolean; eventId: string }> {
		this.logger.log(`[MockDataPlatform] Received reservation event: ${JSON.stringify(payload)}`);
		
		// 메모리에 저장
		this.receivedEvents.push(payload);

		return {
			success: true,
			eventId: `evt_${payload.reservationId}_${Date.now()}`,
		};
	}

	/**
	 * 테스트용: 받은 이벤트 목록 조회
	 */
	getReceivedEvents(): ReservationEventPayload[] {
		return this.receivedEvents;
	}

	/**
	 * 테스트용: 이벤트 리셋
	 */
	resetEvents(): void {
		this.receivedEvents.length = 0;
	}
}
