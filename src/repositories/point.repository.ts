import { Injectable } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { Point } from '../entities/point.entity';

@Injectable()
export class PointRepository extends Repository<Point> {
  constructor(private dataSource: DataSource) {
    super(Point, dataSource.createEntityManager());
  }

  async findByUserId(userId: number): Promise<Point[]> {
    return this.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }
}
