/**
 * 예약/결제 컨트롤러
 * HTTP 요청/응답 처리
 * 
 * STEP6: Facade를 통해 분산락 적용
 */
import { Controller, Post, Body, Param, BadRequestException, ConflictException } from '@nestjs/common';
import { ReserveAndPayFacade } from '../../application/facades/reserve-and-pay.facade';
import { ReserveAndPayCommand } from '../../application/dtos/reserve-and-pay.command';

@Controller('concerts')
export class ReservationController {
  constructor(private readonly reserveAndPayFacade: ReserveAndPayFacade) {}

  @Post(':concertId/seats/:seatId/reserve-pay')
  async reserveAndPay(
    @Param('concertId') concertId: string,
    @Param('seatId') seatId: string,
    @Body() body: { userId: number },
  ) {
    try {
      const command = new ReserveAndPayCommand(
        body.userId,
        parseInt(concertId, 10),
        parseInt(seatId, 10),
      );

      const result = await this.reserveAndPayFacade.execute(command);

      return {
        success: true,
        data: {
          reservationId: result.reservationId,
          userId: result.userId,
          concertId: result.concertId,
          seatId: result.seatId,
          paidPrice: result.paidPrice,
        },
      };
    } catch (error) {
      // 분산락 실패는 409 Conflict
      if (error.message && error.message.includes('being')) {
        throw new ConflictException({
          success: false,
          message: error.message,
        });
      }
      throw new BadRequestException({
        success: false,
        message: error.message,
      });
    }
  }
}
