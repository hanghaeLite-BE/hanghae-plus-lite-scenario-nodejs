import { Injectable, BadRequestException } from '@nestjs/common';
import { UserPointTable } from '../database/userpoint.table';
import { PointHistoryTable } from '../database/pointhistory.table';
import { PointHistory, TransactionType, UserPoint } from './point.model';

/**
 * 포인트 비즈니스 로직을 담당하는 서비스
 * 동시성 제어를 위해 유저별 락 메커니즘 구현
 */
@Injectable()
export class PointService {
  // 유저별 락을 관리하기 위한 Map (userId -> Promise)
  private readonly userLocks: Map<number, Promise<any>> = new Map();

  constructor(
    private readonly userDb: UserPointTable,
    private readonly historyDb: PointHistoryTable,
  ) {}

  /**
   * 특정 유저의 현재 포인트를 조회합니다.
   * @param userId - 조회할 유저 ID
   * @returns 유저 포인트 정보
   */
  async getPoint(userId: number): Promise<UserPoint> {
    this.validateUserId(userId);
    return await this.userDb.selectById(userId);
  }

  /**
   * 특정 유저의 포인트 충전/사용 내역을 조회합니다.
   * @param userId - 조회할 유저 ID
   * @returns 포인트 히스토리 목록
   */
  async getPointHistories(userId: number): Promise<PointHistory[]> {
    this.validateUserId(userId);
    return await this.historyDb.selectAllByUserId(userId);
  }

  /**
   * 특정 유저의 포인트를 충전합니다.
   * 동시성 제어를 위해 유저별 락을 사용합니다.
   * @param userId - 충전할 유저 ID
   * @param amount - 충전할 포인트 금액 (양수)
   * @returns 충전 후 유저 포인트 정보
   */
  async chargePoint(userId: number, amount: number): Promise<UserPoint> {
    this.validateUserId(userId);
    this.validateAmount(amount);

    return this.executeWithLock(userId, async () => {
      // 현재 포인트 조회
      const currentPoint = await this.userDb.selectById(userId);
      const newAmount = currentPoint.point + amount;

      // 포인트 업데이트
      const updatedPoint = await this.userDb.insertOrUpdate(userId, newAmount);

      // 히스토리 기록
      await this.historyDb.insert(
        userId,
        amount,
        TransactionType.CHARGE,
        updatedPoint.updateMillis,
      );

      return updatedPoint;
    });
  }

  /**
   * 특정 유저의 포인트를 사용합니다.
   * 잔고가 부족한 경우 예외를 발생시킵니다.
   * 동시성 제어를 위해 유저별 락을 사용합니다.
   * @param userId - 사용할 유저 ID
   * @param amount - 사용할 포인트 금액 (양수)
   * @returns 사용 후 유저 포인트 정보
   */
  async usePoint(userId: number, amount: number): Promise<UserPoint> {
    this.validateUserId(userId);
    this.validateAmount(amount);

    return this.executeWithLock(userId, async () => {
      // 현재 포인트 조회
      const currentPoint = await this.userDb.selectById(userId);

      // 잔고 부족 검증
      if (currentPoint.point < amount) {
        throw new BadRequestException(
          `포인트가 부족합니다. 현재 포인트: ${currentPoint.point}, 사용 요청: ${amount}`,
        );
      }

      const newAmount = currentPoint.point - amount;

      // 포인트 업데이트
      const updatedPoint = await this.userDb.insertOrUpdate(userId, newAmount);

      // 히스토리 기록
      await this.historyDb.insert(
        userId,
        amount,
        TransactionType.USE,
        updatedPoint.updateMillis,
      );

      return updatedPoint;
    });
  }

  /**
   * 유저 ID 유효성 검증
   * @param userId - 검증할 유저 ID
   */
  private validateUserId(userId: number): void {
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new BadRequestException(
        `올바르지 않은 유저 ID입니다: ${userId}`,
      );
    }
  }

  /**
   * 포인트 금액 유효성 검증
   * @param amount - 검증할 포인트 금액
   */
  private validateAmount(amount: number): void {
    if (!Number.isInteger(amount)) {
      throw new BadRequestException(
        `포인트 금액은 정수여야 합니다: ${amount}`,
      );
    }

    if (amount <= 0) {
      throw new BadRequestException(
        `포인트 금액은 0보다 커야 합니다: ${amount}`,
      );
    }

    if (amount > 1_000_000) {
      throw new BadRequestException(
        `1회 최대 충전/사용 가능 포인트는 1,000,000입니다: ${amount}`,
      );
    }
  }

  /**
   * 특정 유저에 대한 작업을 락을 사용하여 순차적으로 실행합니다.
   * 동일한 유저에 대한 동시 요청이 있을 경우, 순서대로 처리됩니다.
   * @param userId - 락을 획득할 유저 ID
   * @param work - 실행할 작업 함수
   * @returns 작업 결과
   */
  private async executeWithLock<T>(
    userId: number,
    work: () => Promise<T>,
  ): Promise<T> {
    // 이전 작업이 있다면 대기
    const previousLock = this.userLocks.get(userId) || Promise.resolve();

    // 현재 작업을 위한 Promise 생성
    const currentLock = previousLock
      .then(() => work())
      .catch((error) => {
        throw error;
      })
      .finally(() => {
        // 현재 작업이 완료되면 락 정리 (메모리 누수 방지)
        if (this.userLocks.get(userId) === currentLock) {
          this.userLocks.delete(userId);
        }
      });

    // 락 맵에 현재 작업 등록
    this.userLocks.set(userId, currentLock);

    return currentLock;
  }
}
