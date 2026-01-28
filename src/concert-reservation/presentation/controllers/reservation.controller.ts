/**
 * 예약/결제 컨트롤러
 * HTTP 요청/응답 처리
 */
import { Controller, Post, Body, Param, BadRequestException } from '@nestjs/common';
import { ReserveAndPayUseCase } from '../../application/usecases/reserve-and-pay.usecase';
import { ReserveAndPayCommand } from '../../application/dtos/reserve-and-pay.command';

@Controller('concerts')
export class ReservationController {
  constructor(private readonly reserveAndPayUseCase: ReserveAndPayUseCase) {}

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

      const result = await this.reserveAndPayUseCase.execute(command);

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
      throw new BadRequestException({
        success: false,
        message: error.message,
      });
    }
  }
}
