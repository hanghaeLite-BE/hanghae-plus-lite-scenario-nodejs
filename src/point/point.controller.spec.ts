import { Test, TestingModule } from '@nestjs/testing';
import { PointController } from './point.controller';
import { UserPointTable } from '../database/userpoint.table';
import { PointHistoryTable } from '../database/pointhistory.table';

describe('PointController', () => {
  let controller: PointController;
  let userDb: UserPointTable;
  let historyDb: PointHistoryTable;

  // 테스트 전체에서 공용으로 사용하는 변수들
  let userId = 1;
  let amount = 1000;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PointController],
      providers: [UserPointTable, PointHistoryTable],
    }).compile();

    controller = module.get<PointController>(PointController);
    userDb = module.get<UserPointTable>(UserPointTable);
    historyDb = module.get<PointHistoryTable>(PointHistoryTable);
  });

  // 테스트1
  it('test1', async () => {
    const result = await controller.point(userId);
    expect(result.id).toBe(1);
  });

  // 테스트2
  it('test2', async () => {
    const result = await controller.charge(1, { amount: 1000 });
    expect(result.point).toBe(1000);
  });

  // 충전 테스트
  it('testCharge', async () => {
    await controller.charge(userId, { amount: 500 });
    const result = await controller.charge(userId, { amount: 300 });
    expect(result.point).toBe(800);
  });

  // 사용 테스트
  it('testUse', async () => {
    await controller.charge(1, { amount: 5000 });
    const result = await controller.use(1, { amount: 2000 });
    expect(result.point).toBe(3000);
  });

  // 히스토리
  it('history test', async () => {
    const result = await controller.history(1);
    expect(result).toEqual([]);
  });

  // 포인트 조회
  it('getPoint', () => {
    const result = controller.point(1);
    expect(result).toBeDefined();
  });
});
