/**
 * 토큰 발급 유스케이스
 * 콘서트 예약을 위한 대기열 토큰 발급
 */

import { IssueTokenCommand } from '../dtos/issue-token.command';
import { IssueTokenResult } from '../dtos/issue-token.result';
import { IReservationTokenRepository } from '../../domain/ports/reservation-token.repository';
import { ReservationToken, TokenStatus } from '../../domain/entities/reservation-token.entity';
import { v4 as uuidv4 } from 'uuid';

export class IssueTokenUseCase {
  constructor(
    private tokenRepository: IReservationTokenRepository,
  ) {}

  async execute(command: IssueTokenCommand): Promise<IssueTokenResult> {
    // 토큰 생성 (UUID)
    const tokenString = uuidv4();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000); // 10분 후 만료

    const token = new ReservationToken(
      0, // 신규이므로 임시 ID
      command.userId,
      command.concertId,
      tokenString,
      TokenStatus.ACTIVE,
      now,
      expiresAt,
      null,
    );

    const savedToken = await this.tokenRepository.save(token);

    return new IssueTokenResult(
      savedToken.id,
      savedToken.token,
      savedToken.userId,
      savedToken.concertId,
      savedToken.expiresAt,
    );
  }
}
