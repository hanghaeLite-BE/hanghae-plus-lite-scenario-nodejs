/**
 * 예약/결제 컨트롤러
 * HTTP 요청/응답 처리
 * 
 * [경계 흐림 포인트]
 * - IssueTokenUseCase와 ReserveSeatUseCase는 인입했지만,
 *   controller에서는 직접 repository를 쓰는 경우도 있음
 */
import { Controller, Post, Body, Param, BadRequestException } from '@nestjs/common';
import { ReserveAndPayUseCase } from '../../application/usecases/reserve-and-pay.usecase';
import { ReserveAndPayCommand } from '../../application/dtos/reserve-and-pay.command';
import { IssueTokenUseCase } from '../../application/usecases/issue-token.usecase';
import { IssueTokenCommand } from '../../application/dtos/issue-token.command';
import { ReserveSeatUseCase } from '../../application/usecases/reserve-seat.usecase';
import { ReserveSeatCommand } from '../../application/dtos/reserve-seat.command';

@Controller('concerts')
export class ReservationController {
  constructor(
    private readonly reserveAndPayUseCase: ReserveAndPayUseCase,
    private readonly issueTokenUseCase: IssueTokenUseCase,
    private readonly reserveSeatUseCase: ReserveSeatUseCase,
  ) {}

  @Post(':concertId/tokens')
  async issueToken(
    @Param('concertId') concertId: string,
    @Body() body: { userId: number },
  ) {
    try {
      const command = new IssueTokenCommand(
        body.userId,
        parseInt(concertId, 10),
      );

      const result = await this.issueTokenUseCase.execute(command);

      return {
        success: true,
        data: {
          tokenId: result.tokenId,
          token: result.token,
          userId: result.userId,
          concertId: result.concertId,
          expiresAt: result.expiresAt,
        },
      };
    } catch (error) {
      throw new BadRequestException({
        success: false,
        message: error.message,
      });
    }
  }

  @Post(':concertId/seats/:seatId/reserve')
  async reserveSeat(
    @Param('concertId') concertId: string,
    @Param('seatId') seatId: string,
    @Body() body: { userId: number; token: string },
  ) {
    try {
      const command = new ReserveSeatCommand(
        body.userId,
        parseInt(concertId, 10),
        parseInt(seatId, 10),
        body.token,
      );

      const result = await this.reserveSeatUseCase.execute(command);

      return {
        success: true,
        data: {
          seatReservationId: result.seatReservationId,
          userId: result.userId,
          seatId: result.seatId,
          concertId: result.concertId,
          reservedUntil: result.reservedUntil,
        },
      };
    } catch (error) {
      throw new BadRequestException({
        success: false,
        message: error.message,
      });
    }
  }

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
