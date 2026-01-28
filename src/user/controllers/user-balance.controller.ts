/**
 * User Balance Controller (레이어드)
 */
import { Controller, Post, Body, Param, Get, BadRequestException } from '@nestjs/common';
import { UserBalanceService } from '../services/user-balance.service';

@Controller('users')
export class UserBalanceController {
  constructor(private readonly userBalanceService: UserBalanceService) {}

  /**
   * 포인트 충전
   */
  @Post(':userId/charge')
  async chargePoints(
    @Param('userId') userId: string,
    @Body() body: { amount: number },
  ) {
    try {
      const newBalance = await this.userBalanceService.chargePoints(
        parseInt(userId, 10),
        body.amount,
      );

      return {
        success: true,
        data: {
          userId: parseInt(userId, 10),
          newBalance,
        },
      };
    } catch (error) {
      throw new BadRequestException({
        success: false,
        message: error.message,
      });
    }
  }

  /**
   * 사용자 포인트 조회
   */
  @Get(':userId/balance')
  async getBalance(@Param('userId') userId: string) {
    try {
      const balance = await this.userBalanceService.getBalance(
        parseInt(userId, 10),
      );

      return {
        success: true,
        data: {
          userId: parseInt(userId, 10),
          balance,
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
