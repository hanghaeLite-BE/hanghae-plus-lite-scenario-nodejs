import { Controller, Get, Param, Post, Body } from '@nestjs/common';
import { ConcertService } from '../services/concert.service';
import { ReservationService } from '../services/reservation.service';
import { PointService } from '../services/point.service';

@Controller('concerts')
export class ConcertController {
  constructor(
    private concertService: ConcertService,
    private reservationService: ReservationService,
    private pointService: PointService,
  ) {}

  @Get()
  async getAllConcerts() {
    return this.concertService.getAllConcerts();
  }

  @Get(':id')
  async getConcertDetail(@Param('id') id: string) {
    return this.concertService.getConcertDetail(Number(id));
  }

  // 아쉬운 점: 예약 API가 Concert Controller에 있음 (관심사 분리 부족)
  @Post(':concertId/reserve')
  async reserveSeat(
    @Param('concertId') concertId: string,
    @Body() body: { userId: number; seatId: number },
  ) {
    // 아쉬운 점: 비즈니스 로직이 Controller에 섞여있음
    const { userId, seatId } = body;

    // 이 로직이 여기 있으면 테스트하기도 어렵고, 재사용도 어려움
    try {
      const reservation = await this.reservationService.reserveAndPaySeat(
        userId,
        Number(concertId),
        seatId,
      );

      // 결제 완료 후 포인트 기록 (하지만 실패 케이스 처리가 불명확)
      // 실제로는 TransactionLog나 별도의 결제 로직이 필요한데 여기서만 처리함
      return {
        success: true,
        reservation,
        message: 'Reservation completed',
      };
    } catch (error) {
      // 아쉬운 점: 오류 처리가 단순함
      return {
        success: false,
        message: error.message,
      };
    }
  }

  // 아쉬운 점: 포인트 충전이 Concert Controller에 있음
  @Post(':userId/charge-point')
  async chargePoint(
    @Param('userId') userId: string,
    @Body() body: { amount: number },
  ) {
    const { amount } = body;

    // 유효성 검사가 Controller에도 있고 Service에도 있을 수 있음 (중복)
    if (amount <= 0) {
      return {
        success: false,
        message: 'Amount must be greater than 0',
      };
    }

    const result = await this.pointService.chargePoint(Number(userId), amount);
    return {
      success: true,
      message: 'Point charged successfully',
      result,
    };
  }
}
