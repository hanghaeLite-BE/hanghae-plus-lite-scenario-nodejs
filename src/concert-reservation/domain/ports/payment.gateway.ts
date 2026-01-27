/**
 * 결제 게이트웨이 포트 (인터페이스)
 * 외부 결제 시스템과의 상호작용을 추상화
 */

export interface IPaymentGateway {
  /**
   * 결제 요청
   * @param orderId 주문 ID (예: seatId)
   * @param amount 결제 금액
   * @returns 성공 여부
   * @throws PaymentFailedError 결제 실패 시
   */
  processPayment(orderId: number, amount: number): Promise<boolean>;
}
