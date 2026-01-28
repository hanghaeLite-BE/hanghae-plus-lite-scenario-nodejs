/**
 * User Balance Service (레이어드)
 * 포인트 충전 로직
 */
import { Injectable, BadRequestException } from '@nestjs/common';
import { UserBalanceRepository } from '../repositories/user-balance.repository';

@Injectable()
export class UserBalanceService {
  constructor(
    private readonly userBalanceRepository: UserBalanceRepository,
  ) {}

  /**
   * 포인트 충전
   */
  async chargePoints(userId: number, amount: number): Promise<number> {
    if (amount <= 0) {
      throw new BadRequestException('포인트는 0보다 커야 합니다.');
    }

    const updated = await this.userBalanceRepository.chargeBalance(
      userId,
      amount,
    );
    return updated.amount;
  }

  /**
   * 사용자 현재 포인트 조회
   */
  async getBalance(userId: number): Promise<number> {
    return await this.userBalanceRepository.getBalance(userId);
  }
}
