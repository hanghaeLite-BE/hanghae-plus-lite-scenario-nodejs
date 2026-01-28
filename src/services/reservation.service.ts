import { Injectable, BadRequestException } from '@nestjs/common';
import { ReservationRepository } from '../repositories/reservation.repository';
import { UserRepository } from '../repositories/user.repository';
import { SeatRepository } from '../repositories/seat.repository';
import { ConcertRepository } from '../repositories/concert.repository';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';
import { SeatStatus } from '../entities/seat.entity';

@Injectable()
export class ReservationService {
  constructor(
    private reservationRepository: ReservationRepository,
    private userRepository: UserRepository,
    private seatRepository: SeatRepository,
    private concertRepository: ConcertRepository,
  ) {}

  // 이 메서드는 예약과 결제가 섞여있음 - 클린 아키텍처 위반
  async reserveAndPaySeat(
    userId: number,
    concertId: number,
    seatId: number,
  ): Promise<Reservation> {
    // 사용자 조회
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new BadRequestException('User not found');
    }

    // 콘서트 조회
    const concert = await this.concertRepository.findOne({
      where: { id: concertId },
    });
    if (!concert) {
      throw new BadRequestException('Concert not found');
    }

    // 좌석 조회
    const seat = await this.seatRepository.findOne({ where: { id: seatId } });
    if (!seat) {
      throw new BadRequestException('Seat not found');
    }

    // 아쉬운 점: 좌석이 SOLD인지만 확인하고, RESERVED는 체크하지 않음
    if (seat.status === SeatStatus.SOLD) {
      throw new BadRequestException('Seat already sold');
    }

    // 아쉬운 점: 잔액 체크가 Controller에서 할 수도, Service에서 할 수도 있음 - 불명확
    if (Number(user.balance) < Number(concert.price)) {
      throw new BadRequestException('Insufficient balance');
    }

    // 예약 생성
    const reservation = new Reservation();
    reservation.userId = userId;
    reservation.concertId = concertId;
    reservation.seatId = seatId;
    reservation.price = concert.price;
    reservation.status = ReservationStatus.CONFIRMED;
    reservation.paymentAt = new Date();

    // 좌석 상태 변경 - ConcertService에도 있었는데 여기서도 함 (중복)
    seat.status = SeatStatus.SOLD;
    await this.seatRepository.save(seat);

    // 잔액 차감 - 이게 여기서 일어남 (결제 로직이 별도로 없음)
    user.balance = Number(user.balance) - Number(concert.price);
    await this.userRepository.save(user);

    // 예약 저장
    return this.reservationRepository.save(reservation);
  }

  async getReservationsByUser(userId: number): Promise<Reservation[]> {
    return this.reservationRepository.findByUserAndConcert(userId, 0);
  }
}
