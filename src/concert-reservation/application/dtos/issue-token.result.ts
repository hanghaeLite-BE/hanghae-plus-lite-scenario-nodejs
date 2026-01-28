/**
 * 토큰 발급 결과 DTO
 */
export class IssueTokenResult {
  constructor(
    readonly tokenId: number,
    readonly token: string,
    readonly userId: number,
    readonly concertId: number,
    readonly expiresAt: Date,
  ) {}
}
