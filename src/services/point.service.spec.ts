import { Test, TestingModule } from '@nestjs/testing';
import { PointService } from './point.service';
import { PointRepository } from '../repositories/point.repository';
import { UserRepository } from '../repositories/user.repository';
import { User } from '../entities/user.entity';
import { Point, PointHistoryType } from '../entities/point.entity';
import { BadRequestException } from '@nestjs/common';

// 아쉬운 점: balance와 Point 히스토리의 동기화가 불명확
describe('PointService (아쉬운 구조 샘플)', () => {
  let service: PointService;
  let pointRepository: PointRepository;
  let userRepository: UserRepository;

  beforeEach(async () => {
    const mockPointRepository = {
      save: jest.fn(),
      findByUserId: jest.fn(),
    };

    const mockUserRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PointService,
        {
          provide: PointRepository,
          useValue: mockPointRepository,
        },
        {
          provide: UserRepository,
          useValue: mockUserRepository,
        },
      ],
    }).compile();

    service = module.get<PointService>(PointService);
    pointRepository = module.get<PointRepository>(PointRepository);
    userRepository = module.get<UserRepository>(UserRepository);
  });

  describe('chargePoint', () => {
    it('should charge point successfully', async () => {
      const mockUser: User = {
        id: 1,
        email: 'user@test.com',
        name: 'Test User',
        balance: 0,
        reservations: [],
        pointHistory: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      jest.spyOn(userRepository, 'findOne').mockResolvedValue(mockUser);
      jest.spyOn(userRepository, 'save').mockResolvedValue(mockUser);
      jest.spyOn(pointRepository, 'save').mockResolvedValue({
        id: 1,
        userId: 1,
        amount: 100,
        type: PointHistoryType.CHARGE,
        description: 'Charged 100',
        user: mockUser,
        createdAt: new Date(),
      });

      const result = await service.chargePoint(1, 100);

      expect(result).toBeDefined();
      // 아쉬운 점: user.balance가 실제로 증가했는지 검증하지 않음
      expect(userRepository.save).toHaveBeenCalled();
      expect(pointRepository.save).toHaveBeenCalled();
    });

    it('should throw error if user not found', async () => {
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(null);

      await expect(service.chargePoint(999, 100)).rejects.toThrow(
        'User not found',
      );
    });

    // 아쉬운 점: 음수 포인트 충전을 검증하지 않음
    // 실제로는 chargePoint(-100) 같은 호출을 방지해야 함
    it('should NOT allow negative charge - BUT THIS TEST IS MISSING', async () => {
      // 이 테스트가 없으면 음수 금액으로 포인트를 충전할 수 있음
    });
  });

  describe('deductPoint', () => {
    const mockUser: User = {
      id: 1,
      email: 'user@test.com',
      name: 'Test User',
      balance: 100,
      reservations: [],
      pointHistory: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it('should deduct point successfully', async () => {
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(mockUser);
      jest.spyOn(userRepository, 'save').mockResolvedValue(mockUser);

      await service.deductPoint(1, 50);

      // 아쉬운 점: user.balance가 실제로 차감되었는지 검증하지 않음
      expect(userRepository.save).toHaveBeenCalled();
    });

    it('should throw error if insufficient balance', async () => {
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(mockUser);

      await expect(service.deductPoint(1, 200)).rejects.toThrow(
        'Insufficient balance',
      );
    });

    // 아쉬운 점: deductPoint에서 Point 히스토리를 기록하지 않음!
    // 충전(chargePoint)은 히스토리를 남기는데, 차감(deductPoint)은 안 남김
    // 이래서 balance와 Point 히스토리가 동기화되지 않을 수 있음
    it('should NOT record point history when deducting - THIS IS A BUG', async () => {
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(mockUser);
      jest.spyOn(userRepository, 'save').mockResolvedValue(mockUser);

      await service.deductPoint(1, 50);

      // 아쉬운 점: 아래 검증이 실패함 - deductPoint 구현에서 Point 히스토리를 저장하지 않음
      // expect(pointRepository.save).toHaveBeenCalled();
      // 하지만 이 테스트는 실제로 실패를 예상하는 주석을 남김
    });
  });

  describe('getPointHistory', () => {
    it('should return point history for user', async () => {
      const mockPoints: Point[] = [
        {
          id: 1,
          userId: 1,
          amount: 100,
          type: PointHistoryType.CHARGE,
          description: 'Charged 100',
          user: null,
          createdAt: new Date(),
        },
      ];

      jest.spyOn(pointRepository, 'findByUserId').mockResolvedValue(mockPoints);

      const result = await service.getPointHistory(1);

      expect(result).toEqual(mockPoints);
      expect(pointRepository.findByUserId).toHaveBeenCalledWith(1);
    });

    // 아쉬운 점: balance와 Point 히스토리의 합계가 일치하는지 검증하지 않음
    // 이래서 데이터 일관성 문제를 못 찾음
    it('should validate balance matches point history sum - BUT THIS TEST IS MISSING', async () => {
      // User의 balance와 Point 히스토리의 합계가 일치해야 함
      // 하지만 deductPoint 구현 때문에 불일치할 수 있음
    });
  });
});
