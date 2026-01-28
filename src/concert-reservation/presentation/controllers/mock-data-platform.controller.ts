/**
 * Mock Data Platform Controller
 * 
 * 외부 데이터 플랫폼을 시뮬레이션하는 Mock API
 * 실제 운영 환경에서는 제거되어야 함
 */

import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';

export interface MockReservationEventPayload {
  reservationId: number;
  userId: number;
  concertId: number;
  seatId: number;
  paidAmount: number;
  occurredAt: Date;
}

@Controller('mock/data-platform')
export class MockDataPlatformController {
  // 메모리 저장소 (테스트용)
  private events: MockReservationEventPayload[] = [];

  /**
   * POST /mock/data-platform/reservations
   * 예약 이벤트를 "수신"한다고 시뮬레이션
   */
  @Post('reservations')
  @HttpCode(HttpStatus.OK)
  async receiveReservationEvent(
    @Body() payload: MockReservationEventPayload,
  ): Promise<{ success: boolean; message: string }> {
    // 메모리에 저장 (실제로는 외부 데이터 스토어에 저장)
    this.events.push({
      ...payload,
      occurredAt: new Date(payload.occurredAt),
    });

    console.log('[MockDataPlatform] Received reservation event:', payload);

    return {
      success: true,
      message: `Reservation event received and stored for reservation ${payload.reservationId}`,
    };
  }

  /**
   * GET /mock/data-platform/events
   * 테스트용: 저장된 이벤트 조회
   */
  @Post('events/list')
  @HttpCode(HttpStatus.OK)
  async listEvents(): Promise<{
    count: number;
    events: MockReservationEventPayload[];
  }> {
    return {
      count: this.events.length,
      events: this.events,
    };
  }

  /**
   * POST /mock/data-platform/events/clear
   * 테스트용: 저장된 이벤트 초기화
   */
  @Post('events/clear')
  @HttpCode(HttpStatus.OK)
  async clearEvents(): Promise<{ success: boolean; clearedCount: number }> {
    const count = this.events.length;
    this.events = [];
    return {
      success: true,
      clearedCount: count,
    };
  }

  /**
   * 테스트에서 이벤트에 접근하기 위한 메서드
   */
  getStoredEvents(): MockReservationEventPayload[] {
    return [...this.events];
  }

  getEventCount(): number {
    return this.events.length;
  }
}
