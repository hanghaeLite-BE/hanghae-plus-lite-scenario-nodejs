/**
 * User Module (레이어드 아키텍처)
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserBalanceController } from './controllers/user-balance.controller';
import { UserBalanceService } from './services/user-balance.service';
import { UserBalanceRepository } from './repositories/user-balance.repository';
import { UserEntity } from './entities/user.entity';
import { BalanceTypeOrmEntity } from '../concert-reservation/infrastructure/persistence/typeorm/balance.typeorm-entity';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, BalanceTypeOrmEntity])],
  controllers: [UserBalanceController],
  providers: [UserBalanceService, UserBalanceRepository],
  exports: [UserBalanceService, UserBalanceRepository],
})
export class UserModule {}
