import { Injectable, BadRequestException } from '@nestjs/common';
import { PointRepository } from '../repositories/point.repository';
import { UserRepository } from '../repositories/user.repository';
import { Point, PointHistoryType } from '../entities/point.entity';

@Injectable()
export class PointService {
  constructor(
    private pointRepository: PointRepository,
    private userRepository: UserRepository,
  ) {}

  // 포인트 충전 - balance와 point가 섞여있어 혼란스러움
  async chargePoint(userId: number, amount: number): Promise<Point> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new BadRequestException('User not found');
    }

    // 아쉬운 점: balance를 증가시키는데, Point history와 동기화가 명확하지 않음
    user.balance = Number(user.balance) + amount;
    await this.userRepository.save(user);

    // Point 히스토리 기록
    const point = new Point();
    point.userId = userId;
    point.amount = amount;
    point.type = PointHistoryType.CHARGE;
    point.description = `Charged ${amount}`;

    return this.pointRepository.save(point);
  }

  async getPointHistory(userId: number): Promise<Point[]> {
    return this.pointRepository.findByUserId(userId);
  }

  // 실제로는 예약/결제 시에 호출되어야 하는데 위치가 불명확
  async deductPoint(userId: number, amount: number): Promise<void> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (Number(user.balance) < amount) {
      throw new BadRequestException('Insufficient balance');
    }

    user.balance = Number(user.balance) - amount;
    await this.userRepository.save(user);

    // Point 히스토리도 기록해야 하는데, 단순히 User balance만 업데이트함
    // (이래서 동기화 문제가 생김)
  }
}
