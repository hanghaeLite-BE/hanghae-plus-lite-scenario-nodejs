import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  ValidationPipe,
} from '@nestjs/common';
import { PointHistory, UserPoint } from './point.model';
import { PointBody as PointDto } from './point.dto';
import { PointService } from './point.service';

@Controller('/point')
export class PointController {
  constructor(private readonly pointService: PointService) {}

  /**
   * 특정 유저의 포인트를 조회하는 기능
   * @param id - 유저 ID
   * @returns 유저 포인트 정보
   */
  @Get(':id')
  async point(@Param('id') id: string): Promise<UserPoint> {
    const userId = Number.parseInt(id);
    return await this.pointService.getPoint(userId);
  }

  /**
   * 특정 유저의 포인트 충전/이용 내역을 조회하는 기능
   * @param id - 유저 ID
   * @returns 포인트 히스토리 목록
   */
  @Get(':id/histories')
  async history(@Param('id') id: string): Promise<PointHistory[]> {
    const userId = Number.parseInt(id);
    return await this.pointService.getPointHistories(userId);
  }

  /**
   * 특정 유저의 포인트를 충전하는 기능
   * @param id - 유저 ID
   * @param pointDto - 충전할 포인트 금액
   * @returns 충전 후 유저 포인트 정보
   */
  @Patch(':id/charge')
  async charge(
    @Param('id') id: string,
    @Body(ValidationPipe) pointDto: PointDto,
  ): Promise<UserPoint> {
    const userId = Number.parseInt(id);
    return await this.pointService.chargePoint(userId, pointDto.amount);
  }

  /**
   * 특정 유저의 포인트를 사용하는 기능
   * @param id - 유저 ID
   * @param pointDto - 사용할 포인트 금액
   * @returns 사용 후 유저 포인트 정보
   */
  @Patch(':id/use')
  async use(
    @Param('id') id: string,
    @Body(ValidationPipe) pointDto: PointDto,
  ): Promise<UserPoint> {
    const userId = Number.parseInt(id);
    return await this.pointService.usePoint(userId, pointDto.amount);
  }
}
