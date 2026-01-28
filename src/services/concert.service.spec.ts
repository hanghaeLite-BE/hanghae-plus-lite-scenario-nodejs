import { Test, TestingModule } from '@nestjs/testing';
import { ConcertService } from './concert.service';
import { ConcertRepository } from '../repositories/concert.repository';
import { SeatRepository } from '../repositories/seat.repository';
import { Concert } from '../entities/concert.entity';
import { Seat, SeatStatus } from '../entities/seat.entity';

// 아쉬운 점: Mock을 제대로 사용하지 않음
describe('ConcertService (아쉬운 구조 샘플)', () => {
  let service: ConcertService;
  let concertRepository: ConcertRepository;
  let seatRepository: SeatRepository;

  beforeEach(async () => {
    // 아쉬운 점: 실제 Repository를 의존성으로 주입하듯 만듦
    // 테스트는 단위 테스트가 아닌 통합 테스트 형태가 됨
    const mockConcertRepository = {
      find: jest.fn(),
      findWithSeats: jest.fn(),
    };

    const mockSeatRepository = {
      findAvailableSeats: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ConcertService,
        {
          provide: ConcertRepository,
          useValue: mockConcertRepository,
        },
        {
          provide: SeatRepository,
          useValue: mockSeatRepository,
        },
      ],
    }).compile();

    service = module.get<ConcertService>(ConcertService);
    concertRepository = module.get<ConcertRepository>(ConcertRepository);
    seatRepository = module.get<SeatRepository>(SeatRepository);
  });

  describe('getAllConcerts', () => {
    it('should return all concerts', async () => {
      // 아쉬운 점: 테스트 데이터가 실제 DB 구조를 반영함
      const mockConcerts: Concert[] = [
        {
          id: 1,
          title: 'Concert 1',
          artist: 'Artist 1',
          schedule: new Date(),
          location: 'Location 1',
          price: 100,
          totalSeats: 100,
          availableSeats: 50,
          seats: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];

      jest
        .spyOn(concertRepository, 'find')
        .mockResolvedValue(mockConcerts);

      const result = await service.getAllConcerts();

      expect(result).toEqual(mockConcerts);
      expect(concertRepository.find).toHaveBeenCalled();
    });

    // 아쉬운 점: 실패 케이스가 없음
    // 예를 들어 "사용 불가능한 콘서트는 반환하지 않아야 한다" 같은 테스트가 없음
  });

  describe('markSeatAsReserved', () => {
    it('should mark seat as reserved', async () => {
      const mockSeat: Seat = {
        id: 1,
        concertId: 1,
        seatNumber: 'A1',
        status: SeatStatus.AVAILABLE,
        concert: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      jest
        .spyOn(seatRepository, 'findOne')
        .mockResolvedValue(mockSeat);
      jest.spyOn(seatRepository, 'save').mockResolvedValue(mockSeat);

      await service.markSeatAsReserved(1);

      // 아쉬운 점: 실제로 seat.status가 변경되었는지 검증하지 않음
      // "save가 호출되었나"만 확인하고, 어떤 데이터로 save되었는지는 확인 안 함
      expect(seatRepository.save).toHaveBeenCalled();
    });

    // 아쉬운 점: 실패 케이스가 없음
    // 예를 들어 "Seat이 없는 경우 처리가 없다", "이미 SOLD인 좌석을 RESERVED로 변경할 수 있다" 같은 문제를 검증하지 않음
  });

  describe('markSeatAsSold', () => {
    it('should mark seat as sold', async () => {
      const mockSeat: Seat = {
        id: 1,
        concertId: 1,
        seatNumber: 'A1',
        status: SeatStatus.RESERVED,
        concert: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      jest
        .spyOn(seatRepository, 'findOne')
        .mockResolvedValue(mockSeat);
      jest.spyOn(seatRepository, 'save').mockResolvedValue(mockSeat);

      await service.markSeatAsSold(1);

      // 아쉬운 점: save 호출만 확인하고, 상태 변경 확인 없음
      expect(seatRepository.save).toHaveBeenCalled();
    });

    // 아쉬운 점: 이미 SOLD인 좌석에 대한 테스트 없음
  });
});
