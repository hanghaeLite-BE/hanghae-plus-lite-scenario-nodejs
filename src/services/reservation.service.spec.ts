import { Test, TestingModule } from '@nestjs/testing';
import { ReservationService } from './reservation.service';
import { ReservationRepository } from '../repositories/reservation.repository';
import { UserRepository } from '../repositories/user.repository';
import { SeatRepository } from '../repositories/seat.repository';
import { ConcertRepository } from '../repositories/concert.repository';
import { User } from '../entities/user.entity';
import { Concert } from '../entities/concert.entity';
import { Seat, SeatStatus } from '../entities/seat.entity';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';
import { BadRequestException } from '@nestjs/common';

// 아쉬운 점: 실제 DB처럼 테스트하려는 의도
describe('ReservationService (아쉬운 구조 샘플)', () => {
  let service: ReservationService;
  let reservationRepository: ReservationRepository;
  let userRepository: UserRepository;
  let seatRepository: SeatRepository;
  let concertRepository: ConcertRepository;

  beforeEach(async () => {
    const mockReservationRepository = {
      save: jest.fn(),
      findByUserAndConcert: jest.fn(),
      findBySeatId: jest.fn(),
    };

    const mockUserRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const mockSeatRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
      findAvailableSeats: jest.fn(),
    };

    const mockConcertRepository = {
      findOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReservationService,
        {
          provide: ReservationRepository,
          useValue: mockReservationRepository,
        },
        {
          provide: UserRepository,
          useValue: mockUserRepository,
        },
        {
          provide: SeatRepository,
          useValue: mockSeatRepository,
        },
        {
          provide: ConcertRepository,
          useValue: mockConcertRepository,
        },
      ],
    }).compile();

    service = module.get<ReservationService>(ReservationService);
    reservationRepository = module.get<ReservationRepository>(
      ReservationRepository,
    );
    userRepository = module.get<UserRepository>(UserRepository);
    seatRepository = module.get<SeatRepository>(SeatRepository);
    concertRepository = module.get<ConcertRepository>(ConcertRepository);
  });

  describe('reserveAndPaySeat (핵심 메서드이지만 문제 많음)', () => {
    const mockUser: User = {
      id: 1,
      email: 'user@test.com',
      name: 'Test User',
      balance: 200,
      reservations: [],
      pointHistory: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockConcert: Concert = {
      id: 1,
      title: 'Test Concert',
      artist: 'Test Artist',
      schedule: new Date(),
      location: 'Test Location',
      price: 100,
      totalSeats: 100,
      availableSeats: 50,
      seats: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockSeat: Seat = {
      id: 1,
      concertId: 1,
      seatNumber: 'A1',
      status: SeatStatus.AVAILABLE,
      concert: mockConcert,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    it('should reserve and pay for seat successfully', async () => {
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(mockUser);
      jest
        .spyOn(concertRepository, 'findOne')
        .mockResolvedValue(mockConcert);
      jest.spyOn(seatRepository, 'findOne').mockResolvedValue(mockSeat);
      jest.spyOn(seatRepository, 'save').mockResolvedValue(mockSeat);
      jest.spyOn(userRepository, 'save').mockResolvedValue(mockUser);
      jest.spyOn(reservationRepository, 'save').mockResolvedValue({
        id: 1,
        userId: 1,
        concertId: 1,
        seatId: 1,
        status: ReservationStatus.CONFIRMED,
        price: 100,
        paymentAt: new Date(),
        user: mockUser,
        concert: mockConcert,
        seat: mockSeat,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.reserveAndPaySeat(1, 1, 1);

      expect(result).toBeDefined();
      // 아쉬운 점: 실제로 balance가 차감되었는지 검증하지 않음
      expect(userRepository.save).toHaveBeenCalled();
      expect(seatRepository.save).toHaveBeenCalled();
      expect(reservationRepository.save).toHaveBeenCalled();
    });

    it('should throw error if user not found', async () => {
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(null);

      await expect(service.reserveAndPaySeat(999, 1, 1)).rejects.toThrow(
        'User not found',
      );
    });

    // 아쉬운 점: RESERVED 상태의 좌석도 예약할 수 있는 버그를 검증하지 않음
    it('should NOT allow reserving already sold seat - BUT THIS TEST IS MISSING', async () => {
      // 이 테스트가 없으면 code에서 RESERVED 상태를 체크하지 않는 버그를 못 찾음
    });

    // 아쉬운 점: 잔액 부족 시 seat.status와 user.balance 변경이 롤백되어야 하는데,
    // 트랜잭션이 없어서 부분적 실패가 발생할 수 있음을 검증하지 않음
    it('should NOT deduct balance if seat update fails - BUT THIS TEST IS MISSING', async () => {
      // 실제로는 seat 저장 실패 후에 balance가 차감되는 문제를 검증해야 함
    });

    it('should throw error if insufficient balance', async () => {
      const poorUser = { ...mockUser, balance: 50 };
      jest.spyOn(userRepository, 'findOne').mockResolvedValue(poorUser);
      jest
        .spyOn(concertRepository, 'findOne')
        .mockResolvedValue(mockConcert);
      jest.spyOn(seatRepository, 'findOne').mockResolvedValue(mockSeat);

      await expect(service.reserveAndPaySeat(1, 1, 1)).rejects.toThrow(
        'Insufficient balance',
      );

      // 아쉬운 점: 여기서는 save가 호출되지 않아야 하는데, 그걸 명시적으로 검증하지 않음
      // expect(seatRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('getReservationsByUser', () => {
    it('should return reservations for user', async () => {
      const mockReservations: Reservation[] = [
        {
          id: 1,
          userId: 1,
          concertId: 1,
          seatId: 1,
          status: ReservationStatus.CONFIRMED,
          price: 100,
          paymentAt: new Date(),
          user: null,
          concert: null,
          seat: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      jest
        .spyOn(reservationRepository, 'findByUserAndConcert')
        .mockResolvedValue(mockReservations);

      // 아쉬운 점: findByUserAndConcert 메서드가 이상함 (userId, 0을 넘김)
      // concertId를 0으로 넘기는 것은 의도된 건가 아닌가?
      const result = await service.getReservationsByUser(1);

      expect(result).toEqual(mockReservations);
    });
  });
});
