/**
 * Concert Module (레이어드 아키텍처)
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConcertController } from './controllers/concert.controller';
import { ConcertService } from './services/concert.service';
import { ConcertRepository } from './repositories/concert.repository';
import { ConcertEntity } from './entities/concert.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ConcertEntity])],
  controllers: [ConcertController],
  providers: [ConcertService, ConcertRepository],
  exports: [ConcertService, ConcertRepository],
})
export class ConcertModule {}
