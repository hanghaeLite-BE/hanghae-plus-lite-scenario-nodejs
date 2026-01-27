import { Injectable } from '@nestjs/common';
import { ConcertRepository } from '../repositories/concert.repository';
import { SeatRepository } from '../repositories/seat.repository';
import { Concert } from '../entities/concert.entity';
import { Seat, SeatStatus } from '../entities/seat.entity';

@Injectable()
export class ConcertService {
  constructor(
    private concertRepository: ConcertRepository,
    private seatRepository: SeatRepository,
  ) {}

  async getAllConcerts(): Promise<Concert[]> {
    // 이 메서드가 실제로는 불완전 - availableSeats > 0만 조회하려 했던 것 같음
    return this.concertRepository.find();
  }

  async getConcertDetail(concertId: number): Promise<Concert> {
    return this.concertRepository.findWithSeats(concertId);
  }

  // 비즈니스 로직이 Service에 명확하지 않게 흩어짐
  async getAvailableSeats(concertId: number): Promise<Seat[]> {
    return this.seatRepository.findAvailableSeats(concertId);
  }

  // 좌석 상태 변경 로직 - 도메인에 없고 여기서만 함
  async markSeatAsReserved(seatId: number): Promise<void> {
    const seat = await this.seatRepository.findOne({ where: { id: seatId } });
    if (seat) {
      seat.status = SeatStatus.RESERVED;
      await this.seatRepository.save(seat);
    }
  }

  async markSeatAsSold(seatId: number): Promise<void> {
    const seat = await this.seatRepository.findOne({ where: { id: seatId } });
    if (seat) {
      seat.status = SeatStatus.SOLD;
      await this.seatRepository.save(seat);
    }
  }
}
