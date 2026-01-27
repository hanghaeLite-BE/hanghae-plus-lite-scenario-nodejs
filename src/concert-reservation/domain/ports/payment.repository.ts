/**
 * 결제 저장소 포트 (인터페이스)
 * 인프라 계층에서 구현
 */
import { Payment } from '../entities/payment.entity';

export interface IPaymentRepository {
  /**
   * 결제 기록 저장
   */
  save(payment: Payment): Promise<Payment>;

  /**
   * 결제 조회
   */
  findById(id: number): Promise<Payment | null>;

  /**
   * 사용자 및 좌석으로 결제 조회
   */
  findByUserIdAndSeatId(userId: number, seatId: number): Promise<Payment | null>;
}
