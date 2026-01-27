/**
 * 사용자 잔액 도메인 엔티티
 */
export class Balance {
  id: number;
  userId: number;
  amount: number;
  createdAt: Date;
  updatedAt: Date;

  constructor(
    id: number,
    userId: number,
    amount: number,
    createdAt: Date,
    updatedAt: Date,
  ) {
    this.id = id;
    this.userId = userId;
    this.amount = amount;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }

  hasEnoughBalance(requiredAmount: number): boolean {
    return this.amount >= requiredAmount;
  }

  deduct(amount: number): void {
    if (!this.hasEnoughBalance(amount)) {
      throw new Error('Insufficient balance');
    }
    this.amount -= amount;
  }
}
