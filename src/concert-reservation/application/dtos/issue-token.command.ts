/**
 * 토큰 발급 커맨드 DTO
 */
export class IssueTokenCommand {
  constructor(
    readonly userId: number,
    readonly concertId: number,
  ) {}
}
