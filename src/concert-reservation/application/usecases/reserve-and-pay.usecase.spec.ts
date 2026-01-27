/**
 * ReserveAndPayUseCase 단위 테스트
 * 
 * 핵심 테스트:
 * 1. 정상 흐름: 좌석 조회 → 잔액 조회 → 결제 → 상태 변경 → 예약 생성
 * 2. 실패 흐름 1: 좌석이 이미 SOLD면 결제 호출이 발생하지 않음
 * 3. 실패 흐름 2: 잔액이 부족하면 결제 호출이 발생하지 않음
 * 4. 실패 흐름 3: 결제 실패 시 상태가 변경되지 않음
 */

import { ReserveAndPayUseCase } from './reserve-and-pay.usecase';
import { ReserveAndPayCommand } from '../dtos/reserve-and-pay.command';
import { ISeatRepository } from '../../domain/ports/seat.repository';
import { IReservationRepository } from '../../domain/ports/reservation.repository';
import { IBalanceRepository } from '../../domain/ports/balance.repository';
import { IPaymentGateway } from '../../domain/ports/payment.gateway';
import { Seat, SeatStatus } from '../../domain/entities/seat.entity';
import { Balance } from '../../domain/entities/balance.entity';
import { Reservation, ReservationStatus } from '../../domain/entities/reservation.entity';
import { SeatAlreadyReservedError } from '../../domain/errors/seat-already-reserved.error';
import { InsufficientBalanceError } from '../../domain/errors/insufficient-balance.error';

describe('ReserveAndPayUseCase', () => {
  let useCase: ReserveAndPayUseCase;
  let mockSeatRepository: jest.Mocked<ISeatRepository>;
  let mockBalanceRepository: jest.Mocked<IBalanceRepository>;
  let mockReservationRepository: jest.Mocked<IReservationRepository>;
  let mockPaymentGateway: jest.Mocked<IPaymentGateway>;

  beforeEach(() => {
    // Mock 객체 생성
    mockSeatRepository = {
      findById: jest.fn(),
      save: jest.fn(),
      reserveConditionally: jest.fn(),
    };

    mockBalanceRepository = {
      findByUserId: jest.fn(),
      save: jest.fn(),
    };

    mockReservationRepository = {
      save: jest.fn(),
    };

    mockPaymentGateway = {
      processPayment: jest.fn(),
    };

    // UseCase 인스턴스 생성
    useCase = new ReserveAndPayUseCase(
      mockSeatRepository,
      mockBalanceRepository,
      mockReservationRepository,
      mockPaymentGateway,
    );
  });

  describe('정상 흐름 (Happy Path)', () => {
    it('좌석이 AVAILABLE이고 잔액이 충분하면 예약/결제를 완료한다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const availableSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.AVAILABLE,
        new Date(),
        new Date(),
      );

      const userBalance = new Balance(1, 1, 20000, new Date(), new Date());

      const savedReservation = new Reservation(
        100,
        1,
        1,
        1,
        ReservationStatus.CONFIRMED,
        10000,
        new Date(),
        new Date(),
      );

      mockSeatRepository.findById.mockResolvedValue(availableSeat);
      mockBalanceRepository.findByUserId.mockResolvedValue(userBalance);
      mockPaymentGateway.processPayment.mockResolvedValue(true);
      mockBalanceRepository.save.mockResolvedValue(userBalance);
      mockSeatRepository.save.mockResolvedValue(availableSeat);
      mockReservationRepository.save.mockResolvedValue(savedReservation);

      // Act
      const result = await useCase.execute(command);

      // Assert
      expect(result.reservationId).toBe(100);
      expect(result.userId).toBe(1);
      expect(result.concertId).toBe(1);
      expect(result.seatId).toBe(1);
      expect(result.paidPrice).toBe(10000);

      // 순서대로 호출되었는지 확인
      expect(mockSeatRepository.findById).toHaveBeenCalledWith(1, 1);
      expect(mockBalanceRepository.findByUserId).toHaveBeenCalledWith(1);
      expect(mockPaymentGateway.processPayment).toHaveBeenCalledWith(1, 10000);
      expect(mockBalanceRepository.save).toHaveBeenCalled();
      expect(mockSeatRepository.save).toHaveBeenCalled();
      expect(mockReservationRepository.save).toHaveBeenCalled();
    });

    it('결제 후 좌석의 상태가 SOLD로 변경되어 저장된다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const availableSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.AVAILABLE,
        new Date(),
        new Date(),
      );

      const userBalance = new Balance(1, 1, 20000, new Date(), new Date());

      const savedReservation = new Reservation(
        100,
        1,
        1,
        1,
        ReservationStatus.CONFIRMED,
        10000,
        new Date(),
        new Date(),
      );

      mockSeatRepository.findById.mockResolvedValue(availableSeat);
      mockBalanceRepository.findByUserId.mockResolvedValue(userBalance);
      mockPaymentGateway.processPayment.mockResolvedValue(true);
      mockBalanceRepository.save.mockResolvedValue(userBalance);
      mockSeatRepository.save.mockResolvedValue(availableSeat);
      mockReservationRepository.save.mockResolvedValue(savedReservation);

      // Act
      await useCase.execute(command);

      // Assert - save 호출 시 좌석이 SOLD 상태로 변경되어야 함
      const savedSeat = mockSeatRepository.save.mock.calls[0][0];
      expect(savedSeat.status).toBe(SeatStatus.SOLD);
    });

    it('결제 후 사용자의 잔액이 차감되어 저장된다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const availableSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.AVAILABLE,
        new Date(),
        new Date(),
      );

      const userBalance = new Balance(1, 1, 20000, new Date(), new Date());

      const savedReservation = new Reservation(
        100,
        1,
        1,
        1,
        ReservationStatus.CONFIRMED,
        10000,
        new Date(),
        new Date(),
      );

      mockSeatRepository.findById.mockResolvedValue(availableSeat);
      mockBalanceRepository.findByUserId.mockResolvedValue(userBalance);
      mockPaymentGateway.processPayment.mockResolvedValue(true);
      mockBalanceRepository.save.mockResolvedValue(userBalance);
      mockSeatRepository.save.mockResolvedValue(availableSeat);
      mockReservationRepository.save.mockResolvedValue(savedReservation);

      // Act
      await useCase.execute(command);

      // Assert - save 호출 시 잔액이 차감되어야 함
      const savedBalance = mockBalanceRepository.save.mock.calls[0][0];
      expect(savedBalance.amount).toBe(10000); // 20000 - 10000
    });
  });

  describe('실패 흐름', () => {
    it('좌석을 찾을 수 없으면 에러를 던진다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 999);
      mockSeatRepository.findById.mockResolvedValue(null);

      // Act & Assert
      await expect(useCase.execute(command)).rejects.toThrow(
        'Seat 999 not found',
      );
    });

    it('좌석이 이미 SOLD 상태면 결제를 시도하지 않는다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const soldSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.SOLD,
        new Date(),
        new Date(),
      );

      mockSeatRepository.findById.mockResolvedValue(soldSeat);

      // Act & Assert
      await expect(useCase.execute(command)).rejects.toThrow(
        SeatAlreadyReservedError,
      );

      // 결제 게이트웨이가 호출되지 않아야 함 (중요!)
      expect(mockPaymentGateway.processPayment).not.toHaveBeenCalled();
    });

    it('사용자의 잔액이 부족하면 결제를 시도하지 않는다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const availableSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.AVAILABLE,
        new Date(),
        new Date(),
      );

      const insufficientBalance = new Balance(
        1,
        1,
        5000, // 10000보다 작음
        new Date(),
        new Date(),
      );

      mockSeatRepository.findById.mockResolvedValue(availableSeat);
      mockBalanceRepository.findByUserId.mockResolvedValue(
        insufficientBalance,
      );

      // Act & Assert
      await expect(useCase.execute(command)).rejects.toThrow(
        InsufficientBalanceError,
      );

      // 결제 게이트웨이가 호출되지 않아야 함 (중요!)
      expect(mockPaymentGateway.processPayment).not.toHaveBeenCalled();
    });

    it('결제가 실패하면 좌석과 잔액 상태가 변경되지 않는다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const availableSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.AVAILABLE,
        new Date(),
        new Date(),
      );

      const userBalance = new Balance(1, 1, 20000, new Date(), new Date());

      mockSeatRepository.findById.mockResolvedValue(availableSeat);
      mockBalanceRepository.findByUserId.mockResolvedValue(userBalance);
      mockPaymentGateway.processPayment.mockResolvedValue(false); // 결제 실패

      // Act & Assert
      await expect(useCase.execute(command)).rejects.toThrow('Payment failed');

      // 좌석 저장이 호출되지 않아야 함
      expect(mockSeatRepository.save).not.toHaveBeenCalled();
      // 잔액 저장이 호출되지 않아야 함
      expect(mockBalanceRepository.save).not.toHaveBeenCalled();
      // 예약 저장이 호출되지 않아야 함
      expect(mockReservationRepository.save).not.toHaveBeenCalled();
    });

    it('사용자 잔액이 없으면 에러를 던진다', async () => {
      // Arrange
      const command = new ReserveAndPayCommand(1, 1, 1);

      const availableSeat = new Seat(
        1,
        1,
        'A-1',
        10000,
        SeatStatus.AVAILABLE,
        new Date(),
        new Date(),
      );

      mockSeatRepository.findById.mockResolvedValue(availableSeat);
      mockBalanceRepository.findByUserId.mockResolvedValue(null);

      // Act & Assert
      await expect(useCase.execute(command)).rejects.toThrow(
        'Balance not found',
      );

      // 결제 게이트웨이가 호출되지 않아야 함
      expect(mockPaymentGateway.processPayment).not.toHaveBeenCalled();
    });
  });
});
