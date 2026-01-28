/**
 * 현재 시각 프로바이더 포트
 * 테스트에서 시간을 제어하기 위해 현재 시각을 추상화
 */
export interface INowProvider {
  /**
   * 현재 시각 반환
   */
  now(): Date;
}
