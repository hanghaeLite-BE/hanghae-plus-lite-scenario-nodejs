/**
 * 랭킹 엔티티
 * 콘서트의 인기도를 나타낸다.
 * 
 * 주의: 이것은 "일반적인 사례"로, 여러 개선 포인트가 있다.
 * - 지표 정의가 모호함 (단순 카운트만 사용)
 * - 매진 시간 기반 정의 부재
 * - TTL/정리 정책 부재
 */

export class Ranking {
  constructor(
    readonly concertId: number,
    readonly score: number,
  ) {}

  /**
   * 점수 증가
   * (일관성 검증 없음 - 개선 단계에서 다룰 예정)
   */
  static incrementScore(current: number): number {
    return current + 1;
  }
}
