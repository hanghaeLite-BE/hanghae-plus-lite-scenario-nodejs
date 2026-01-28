/**
 * 랭킹 엔티티 (개선 사례)
 * 
 * 지표: "빠른 매진" = 판매 시작부터 매진까지의 시간(duration)
 * - 짧을수록 상위 랭킹
 * - 기준: confirmed 상태(결제 확정)
 * 
 * 구조:
 * - concertId: 콘서트 ID
 * - soldOutDurationMs: 매진에 소요된 시간(ms)
 * - soldOutAt: 매진 완료 시각
 * - salesStartAt: 판매 시작 시각
 */
export class Ranking {
  constructor(
    readonly concertId: number,
    readonly soldOutDurationMs: number,
    readonly soldOutAt?: Date,
    readonly salesStartAt?: Date,
  ) {}

  /**
   * 랭킹 점수 계산
   * Redis Sorted Set에서는 score가 작을수록 상위다.
   * (ZRANGE로 조회할 때 오름차순)
   */
  getScore(): number {
    return this.soldOutDurationMs;
  }
}
