/**
 * 사용자 잔액 저장소 포트 (인터페이스)
 */
import { Balance } from '../entities/balance.entity';

export interface IBalanceRepository {
  /**
   * 사용자 ID로 잔액 조회
   */
  findByUserId(userId: number): Promise<Balance | null>;

  /**
   * 잔액 업데이트 저장
   */
  save(balance: Balance): Promise<Balance>;

  /**
   * SELECT FOR UPDATE를 이용한 동시성 제어 잔액 차감
   * 트랜잭션 내에서 행을 잠그고 차감하여 동시성 이슈 방지
   * @param userId - 사용자 ID
   * @param amount - 차감 금액
   * @returns 차감 성공 시 true, 잔액 부족 시 false
   */
  deductWithLock(userId: number, amount: number): Promise<boolean>;
}
