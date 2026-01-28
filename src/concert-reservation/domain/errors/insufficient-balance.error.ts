/**
 * 잔액이 부족할 때 발생하는 에러
 */
export class InsufficientBalanceError extends Error {
  constructor(available: number, required: number) {
    super(
      `Insufficient balance. Available: ${available}, Required: ${required}`,
    );
    this.name = 'InsufficientBalanceError';
  }
}
