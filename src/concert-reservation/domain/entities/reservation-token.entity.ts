/**
 * 대기열 토큰 도메인 엔티티
 * 콘서트 예약을 위한 토큰 관리
 */
export enum TokenStatus {
  ACTIVE = 'ACTIVE',
  EXPIRED = 'EXPIRED',
  USED = 'USED',
}

export class ReservationToken {
  id: number;
  userId: number;
  concertId: number;
  token: string;
  status: TokenStatus;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;

  constructor(
    id: number,
    userId: number,
    concertId: number,
    token: string,
    status: TokenStatus,
    createdAt: Date,
    expiresAt: Date,
    usedAt: Date | null = null,
  ) {
    this.id = id;
    this.userId = userId;
    this.concertId = concertId;
    this.token = token;
    this.status = status;
    this.createdAt = createdAt;
    this.expiresAt = expiresAt;
    this.usedAt = usedAt;
  }

  isExpired(): boolean {
    return this.status === TokenStatus.EXPIRED || new Date() > this.expiresAt;
  }

  isActive(): boolean {
    return this.status === TokenStatus.ACTIVE && !this.isExpired();
  }

  markAsUsed(): void {
    this.status = TokenStatus.USED;
    this.usedAt = new Date();
  }
}
