/**
 * 테스트용 FakeTimeProvider
 * 시간을 제어할 수 있음 (시간 만료 테스트용)
 */
import { INowProvider } from '../../../src/concert-reservation/domain/ports/now.provider';

export class FakeNowProvider implements INowProvider {
  private currentTime: Date;

  constructor(initialTime: Date = new Date()) {
    this.currentTime = new Date(initialTime);
  }

  now(): Date {
    return new Date(this.currentTime);
  }

  /**
   * 시간을 전진시킴 (ms 단위)
   */
  advance(ms: number): void {
    this.currentTime = new Date(this.currentTime.getTime() + ms);
  }

  /**
   * 시간을 특정 시점으로 설정
   */
  setTime(time: Date): void {
    this.currentTime = new Date(time);
  }
}
