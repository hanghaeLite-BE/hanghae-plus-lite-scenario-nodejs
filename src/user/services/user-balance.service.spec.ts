/**
 * UserBalanceService 단위 테스트 (레이어드)
 */

import { UserBalanceService } from './user-balance.service';
import { UserBalanceRepository } from '../repositories/user-balance.repository';
import { BadRequestException } from '@nestjs/common';
import {
  BalanceTypeOrmEntity,
} from '../../concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity';

describe('UserBalanceService', () => {
  let service: UserBalanceService;
  let mockBalanceRepository: any;

  beforeEach(() => {
    mockBalanceRepository = {
      findByUserId: jest.fn(),
      chargeBalance: jest.fn(),
      getBalance: jest.fn(),
    };

    service = new UserBalanceService(mockBalanceRepository);
  });

  describe('chargePoints', () => {
    it('정상적으로 포인트를 충전한다', async () => {
      // Arrange
      const userId = 1;
      const amount = 10000;
      const entity = new BalanceTypeOrmEntity();
      entity.id = 1;
      entity.userId = userId;
      entity.amount = 10000;
      entity.createdAt = new Date();
      entity.updatedAt = new Date();

      mockBalanceRepository.chargeBalance.mockResolvedValue(entity);

      // Act
      const result = await service.chargePoints(userId, amount);

      // Assert
      expect(result).toBe(10000);
      expect(mockBalanceRepository.chargeBalance).toHaveBeenCalledWith(
        userId,
        amount,
      );
    });

    it('금액이 0 이하이면 BadRequestException을 던진다', async () => {
      // Act & Assert
      await expect(service.chargePoints(1, 0)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.chargePoints(1, -1000)).rejects.toThrow(
        BadRequestException,
      );

      // Repository는 호출되지 않아야 함
      expect(mockBalanceRepository.chargeBalance).not.toHaveBeenCalled();
    });

    it('여러 번 충전하면 누적된다', async () => {
      // Arrange
      const userId = 1;

      const entity1 = new BalanceTypeOrmEntity();
      entity1.id = 1;
      entity1.userId = userId;
      entity1.amount = 5000;
      entity1.createdAt = new Date();
      entity1.updatedAt = new Date();

      const entity2 = new BalanceTypeOrmEntity();
      entity2.id = 1;
      entity2.userId = userId;
      entity2.amount = 10000; // 5000 + 5000
      entity2.createdAt = new Date();
      entity2.updatedAt = new Date();

      mockBalanceRepository.chargeBalance
        .mockResolvedValueOnce(entity1)
        .mockResolvedValueOnce(entity2);

      // Act
      const result1 = await service.chargePoints(userId, 5000);
      const result2 = await service.chargePoints(userId, 5000);

      // Assert
      expect(result1).toBe(5000);
      expect(result2).toBe(10000);
    });
  });

  describe('getBalance', () => {
    it('사용자의 현재 포인트를 조회한다', async () => {
      // Arrange
      const userId = 1;
      mockBalanceRepository.getBalance.mockResolvedValue(50000);

      // Act
      const result = await service.getBalance(userId);

      // Assert
      expect(result).toBe(50000);
      expect(mockBalanceRepository.getBalance).toHaveBeenCalledWith(userId);
    });

    it('포인트가 없으면 0을 반환한다', async () => {
      // Arrange
      const userId = 999;
      mockBalanceRepository.getBalance.mockResolvedValue(0);

      // Act
      const result = await service.getBalance(userId);

      // Assert
      expect(result).toBe(0);
    });
  });
});
