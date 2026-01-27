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
}
