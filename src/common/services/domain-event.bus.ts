import { Injectable, Logger } from '@nestjs/common';

/**
 * [STEP 8 - 좋은 사례]
 * DomainEventBus: 트랜잭션 커밋 이후 도메인 이벤트 발행
 *
 * 역할:
 * 1. 현재 트랜잭션 컨텍스트 내에서 발행할 이벤트를 모아둠
 * 2. 트랜잭션이 성공적으로 커밋되면 핸들러들을 호출
 * 3. 롤백되면 이벤트는 발행되지 않음
 *
 * 동작 원리:
 * - ReservationService에서 트랜잭션 실행 후,
 *   성공하면 addEventToPublish()로 이벤트를 모았던 것들을 publishAll()로 발행
 * - 이벤트 타입별 핸들러를 등록해두고, 발행 시 해당 핸들러 호출
 * - 장점: 트랜잭션과 외부 시스템 호출을 분리하고,
 *        롤백 시 외부 호출이 발생하지 않는 것을 보장
 */

export type EventHandler = (event: object) => Promise<void> | void;

@Injectable()
export class DomainEventBus {
	private readonly logger = new Logger(DomainEventBus.name);
	private pendingEvents: object[] = [];
	private handlers: Map<string, EventHandler[]> = new Map();

	/**
	 * 이벤트 타입에 대한 핸들러 등록
	 */
	on(eventName: string, handler: EventHandler): void {
		if (!this.handlers.has(eventName)) {
			this.handlers.set(eventName, []);
		}
		this.handlers.get(eventName)!.push(handler);
	}

	/**
	 * 트랜잭션 컨텍스트 내에서 나중에 발행할 이벤트를 등록
	 * (아직 발행하지 않음)
	 */
	addEventToPublish(event: object): void {
		this.pendingEvents.push(event);
	}

	/**
	 * 트랜잭션 커밋 성공 후 호출
	 * 모아둔 이벤트들을 모두 발행
	 */
	async publishAll(): Promise<void> {
		const eventsToPublish = [...this.pendingEvents];
		this.clearPendingEvents(); // 발행 전 초기화 (중복 방지)

		for (const event of eventsToPublish) {
			const eventName = event.constructor.name;
			const handlers = this.handlers.get(eventName) || [];

			for (const handler of handlers) {
				try {
					await handler(event);
				} catch (error) {
					this.logger.error(
						`Error handling event ${eventName}: ${error instanceof Error ? error.message : String(error)}`,
					);
					// 핸들러 실패가 다른 핸들러 실행을 멈추지 않도록 계속 실행
				}
			}
		}
	}

	/**
	 * 트랜잭션 컨텍스트 초기화 (롤백 시 포함)
	 */
	clearPendingEvents(): void {
		this.pendingEvents = [];
	}

	/**
	 * 현재 등록된 이벤트 조회 (테스트용)
	 */
	getPendingEvents(): object[] {
		return this.pendingEvents;
	}
}
