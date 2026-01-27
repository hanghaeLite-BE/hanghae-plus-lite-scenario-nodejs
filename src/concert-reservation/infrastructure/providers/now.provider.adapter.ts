/**
 * NowProvider 구현체
 * 프로덕션: 실시간 시각 반환
 * 테스트: 시간을 제어할 수 있음
 */
import { Injectable } from '@nestjs/common';
import { INowProvider } from '../../domain/ports/now.provider';

@Injectable()
export class NowProviderAdapter implements INowProvider {
  now(): Date {
    return new Date();
  }
}
