import { Injectable, Logger } from '@nestjs/common';

/**
 * [STEP 8 - 아쉬운 사례]
 * 외부 데이터 플랫폼 API 클라이언트
 *
 * 문제점 1: 실제 네트워크 호출을 통해 외부 API와 통신
 * - 네트워크 지연/실패 리스크가 있음
 * - 타임아웃 처리가 미흡함
 * - 재시도 로직 없음
 *
 * 문제점 2: 트랜잭션 내부에서 직접 호출됨 (reservation.service.ts 참고)
 * - 외부 API 실패가 전체 트랜잭션 롤백을 야기할 수 있음
 * - 포인트까지 차감되었다가 플랫폼 전송 실패로 롤백되는 시나리오
 */
export interface ReservationEventPayload {
	eventId: string; // 이벤트 추적용
	reservationId: number;
	userId: number;
	scheduleId: number;
	seatId: number;
	paidAmount: number;
	occurredAt: Date;
}

@Injectable()
export class DataPlatformClient {
	private readonly logger = new Logger(DataPlatformClient.name);
	private readonly baseUrl: string;
	private readonly timeout = 5000; // 5초 타임아웃 (너무 짧음)

	constructor() {
		// 실제 환경에서는 환경변수로 설정
		this.baseUrl = process.env.DATA_PLATFORM_URL || 'http://localhost:3000';
	}

	/**
	 * 예약 이벤트를 데이터 플랫폼으로 전송
	 * [아쉬운 사례의 핵심]
	 */
	async postReservationEvent(
		payload: ReservationEventPayload,
	): Promise<void> {
		const url = `${this.baseUrl}/mock/data-platform/reservations`;

		try {
			this.logger.debug(
				`[DataPlatform] Posting reservation event: ${JSON.stringify(payload)}`,
			);

			const response = await fetch(url, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(this.timeout),
			});

			if (!response.ok) {
				// [아쉬운 사례] 4xx/5xx 응답도 그냥 로그만 출력
				this.logger.warn(
					`[DataPlatform] Failed to post reservation event. Status: ${response.status}`,
				);
				// 예외를 던지지 않으므로 호출자는 성공으로 인지
				return;
			}

			this.logger.log(
				`[DataPlatform] Successfully posted reservation event: ${payload.reservationId}`,
			);
		} catch (error) {
			// [아쉬운 사례] 네트워크 실패도 그냥 로그만 출력
			this.logger.error(
				`[DataPlatform] Error posting reservation event: ${error instanceof Error ? error.message : String(error)}`,
			);
			// 여기서 예외를 던지지 않으면 트랜잭션은 성공으로 처리됨
			// 던지면 트랜잭션이 롤백됨 (큰 문제!)
			// 현재 코드는 예외를 던지지 않아 "데이터 손실" 상황이 발생할 수 있음
		}
	}
}
