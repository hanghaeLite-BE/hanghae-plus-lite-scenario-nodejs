/**
 * Payment Gateway 구현
 * 실제 결제 서비스와의 연동 (STEP3에서는 단순 구현)
 */
import { Injectable } from '@nestjs/common';
import { IPaymentGateway } from '../../domain/ports/payment.gateway';

@Injectable()
export class PaymentGateway implements IPaymentGateway {
  /**
   * 결제 처리 (실제로는 외부 결제 서비스 호출)
   * STEP3에서는 항상 성공으로 처리
   */
  async processPayment(orderId: number, amount: number): Promise<boolean> {
    // STEP3에서는 단순히 성공 반환
    // STEP4에서는 실제 결제 서비스 연동, Redis 보상 로직 등 구현
    return true;
  }
}
