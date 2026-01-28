import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PointController } from './point.controller';
import { PointService } from './point.service';
import { TransactionType, UserPoint, PointHistory } from './point.model';

describe('PointController', () => {
  let controller: PointController;
  let service: PointService;

  // 테스트에서 사용할 상수 정의
  const TEST_USER_ID = '1';
  const TEST_AMOUNT = 1000;

  // Mock 데이터 생성 헬퍼 함수
  const createMockUserPoint = (
    id: number,
    point: number,
  ): UserPoint => ({
    id,
    point,
    updateMillis: Date.now(),
  });

  const createMockHistory = (
    id: number,
    userId: number,
    amount: number,
    type: TransactionType,
  ): PointHistory => ({
    id,
    userId,
    amount,
    type,
    timeMillis: Date.now(),
  });

  beforeEach(async () => {
    // PointService를 Mock으로 대체
    // 왜 Mock을 사용하는가?
    // - Controller는 Service에 의존하지만, Controller 테스트에서는 Service의 동작을 검증하는 것이 아님
    // - Controller의 책임(요청 파싱, Service 호출, 응답 반환)만 검증
    // - Service는 별도로 단위 테스트되므로 여기서는 Mock으로 충분
    const mockPointService = {
      getPoint: jest.fn(),
      getPointHistories: jest.fn(),
      chargePoint: jest.fn(),
      usePoint: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PointController],
      providers: [
        {
          provide: PointService,
          useValue: mockPointService,
        },
      ],
    }).compile();

    controller = module.get<PointController>(PointController);
    service = module.get<PointService>(PointService);
  });

  afterEach(() => {
    // 각 테스트 후 Mock 초기화
    // 왜 필요한가?
    // - 테스트 간 독립성 보장
    // - 이전 테스트의 Mock 호출이 다음 테스트에 영향을 주지 않도록 방지
    jest.clearAllMocks();
  });

  describe('GET /point/:id - 포인트 조회', () => {
    it('유저_ID를_받아_Service의_getPoint를_호출하고_결과를_반환해야_한다', async () => {
      // Given: Service가 특정 포인트 정보를 반환하도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - Controller의 핵심 책임: 요청 파라미터를 파싱하여 Service에 전달
      // - Service 호출 결과를 그대로 반환하는지 검증
      const expectedPoint = createMockUserPoint(1, 1000);
      jest.spyOn(service, 'getPoint').mockResolvedValue(expectedPoint);

      // When: Controller의 point 메서드를 호출하면
      const result = await controller.point(TEST_USER_ID);

      // Then: Service가 올바른 파라미터로 호출되어야 함
      expect(service.getPoint).toHaveBeenCalledWith(1);
      expect(service.getPoint).toHaveBeenCalledTimes(1);

      // And: Service의 반환값이 그대로 반환되어야 함
      expect(result).toEqual(expectedPoint);
    });

    it('문자열_유저_ID를_숫자로_변환하여_Service에_전달해야_한다', async () => {
      // Given: 문자열 형태의 유저 ID가 주어지고
      // 왜 이 테스트가 필요한가?
      // - HTTP 요청의 파라미터는 문자열로 전달됨
      // - Controller가 타입 변환을 올바르게 수행하는지 검증
      const userId = '123';
      const expectedPoint = createMockUserPoint(123, 500);
      jest.spyOn(service, 'getPoint').mockResolvedValue(expectedPoint);

      // When: Controller의 point 메서드를 호출하면
      await controller.point(userId);

      // Then: 문자열이 숫자로 변환되어 Service에 전달되어야 함
      expect(service.getPoint).toHaveBeenCalledWith(123);
    });

    it('Service에서_예외가_발생하면_Controller도_예외를_전파해야_한다', async () => {
      // Given: Service가 예외를 발생시키도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - Controller는 Service의 예외를 가로채지 않고 그대로 전파해야 함
      // - NestJS의 예외 필터가 처리할 수 있도록 예외를 전파
      const error = new BadRequestException('잘못된 유저 ID');
      jest.spyOn(service, 'getPoint').mockRejectedValue(error);

      // When & Then: Controller 호출 시 동일한 예외가 발생해야 함
      await expect(controller.point(TEST_USER_ID)).rejects.toThrow(error);
    });
  });

  describe('GET /point/:id/histories - 포인트 히스토리 조회', () => {
    it('유저_ID를_받아_Service의_getPointHistories를_호출하고_결과를_반환해야_한다', async () => {
      // Given: Service가 히스토리 목록을 반환하도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 히스토리 조회 엔드포인트의 기본 동작 검증
      // - 파라미터 전달 및 응답 반환 확인
      const expectedHistories = [
        createMockHistory(1, 1, 1000, TransactionType.CHARGE),
        createMockHistory(2, 1, 500, TransactionType.USE),
      ];
      jest
        .spyOn(service, 'getPointHistories')
        .mockResolvedValue(expectedHistories);

      // When: Controller의 history 메서드를 호출하면
      const result = await controller.history(TEST_USER_ID);

      // Then: Service가 올바른 파라미터로 호출되어야 함
      expect(service.getPointHistories).toHaveBeenCalledWith(1);
      expect(service.getPointHistories).toHaveBeenCalledTimes(1);

      // And: Service의 반환값이 그대로 반환되어야 함
      expect(result).toEqual(expectedHistories);
      expect(result).toHaveLength(2);
    });

    it('히스토리가_없는_경우_빈_배열을_반환해야_한다', async () => {
      // Given: Service가 빈 배열을 반환하도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 빈 결과에 대한 처리 검증
      // - null이 아닌 빈 배열 반환 정책 확인
      jest.spyOn(service, 'getPointHistories').mockResolvedValue([]);

      // When: Controller의 history 메서드를 호출하면
      const result = await controller.history(TEST_USER_ID);

      // Then: 빈 배열이 반환되어야 함
      expect(result).toEqual([]);
      expect(result).toHaveLength(0);
    });

    it('Service에서_예외가_발생하면_Controller도_예외를_전파해야_한다', async () => {
      // Given: Service가 예외를 발생시키도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 예외 전파 정책의 일관성 검증
      const error = new BadRequestException('잘못된 유저 ID');
      jest.spyOn(service, 'getPointHistories').mockRejectedValue(error);

      // When & Then: Controller 호출 시 동일한 예외가 발생해야 함
      await expect(controller.history(TEST_USER_ID)).rejects.toThrow(error);
    });
  });

  describe('PATCH /point/:id/charge - 포인트 충전', () => {
    it('유저_ID와_금액을_받아_Service의_chargePoint를_호출하고_결과를_반환해야_한다', async () => {
      // Given: Service가 충전 결과를 반환하도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 포인트 충전 엔드포인트의 기본 동작 검증
      // - 파라미터(Path + Body) 전달 확인
      const pointDto = { amount: TEST_AMOUNT };
      const expectedPoint = createMockUserPoint(1, TEST_AMOUNT);
      jest.spyOn(service, 'chargePoint').mockResolvedValue(expectedPoint);

      // When: Controller의 charge 메서드를 호출하면
      const result = await controller.charge(TEST_USER_ID, pointDto);

      // Then: Service가 올바른 파라미터로 호출되어야 함
      expect(service.chargePoint).toHaveBeenCalledWith(1, TEST_AMOUNT);
      expect(service.chargePoint).toHaveBeenCalledTimes(1);

      // And: Service의 반환값이 그대로 반환되어야 함
      expect(result).toEqual(expectedPoint);
    });

    it('DTO의_amount를_정확히_추출하여_Service에_전달해야_한다', async () => {
      // Given: DTO에 특정 금액이 담겨있고
      // 왜 이 테스트가 필요한가?
      // - Request Body 파싱 검증
      // - DTO에서 필요한 필드만 정확히 추출하는지 확인
      const pointDto = { amount: 5000 };
      const expectedPoint = createMockUserPoint(1, 5000);
      jest.spyOn(service, 'chargePoint').mockResolvedValue(expectedPoint);

      // When: Controller의 charge 메서드를 호출하면
      await controller.charge(TEST_USER_ID, pointDto);

      // Then: DTO의 amount가 Service에 전달되어야 함
      expect(service.chargePoint).toHaveBeenCalledWith(1, 5000);
    });

    it('Service에서_예외가_발생하면_Controller도_예외를_전파해야_한다', async () => {
      // Given: Service가 예외를 발생시키도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 충전 실패 시나리오(잘못된 금액, 잘못된 유저 ID 등)의 예외 처리
      const pointDto = { amount: -100 };
      const error = new BadRequestException('포인트 금액은 0보다 커야 합니다');
      jest.spyOn(service, 'chargePoint').mockRejectedValue(error);

      // When & Then: Controller 호출 시 동일한 예외가 발생해야 함
      await expect(controller.charge(TEST_USER_ID, pointDto)).rejects.toThrow(
        error,
      );
    });
  });

  describe('PATCH /point/:id/use - 포인트 사용', () => {
    it('유저_ID와_금액을_받아_Service의_usePoint를_호출하고_결과를_반환해야_한다', async () => {
      // Given: Service가 사용 결과를 반환하도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 포인트 사용 엔드포인트의 기본 동작 검증
      // - 파라미터 전달 및 응답 반환 확인
      const pointDto = { amount: 500 };
      const expectedPoint = createMockUserPoint(1, 500);
      jest.spyOn(service, 'usePoint').mockResolvedValue(expectedPoint);

      // When: Controller의 use 메서드를 호출하면
      const result = await controller.use(TEST_USER_ID, pointDto);

      // Then: Service가 올바른 파라미터로 호출되어야 함
      expect(service.usePoint).toHaveBeenCalledWith(1, 500);
      expect(service.usePoint).toHaveBeenCalledTimes(1);

      // And: Service의 반환값이 그대로 반환되어야 함
      expect(result).toEqual(expectedPoint);
    });

    it('DTO의_amount를_정확히_추출하여_Service에_전달해야_한다', async () => {
      // Given: DTO에 특정 금액이 담겨있고
      // 왜 이 테스트가 필요한가?
      // - Request Body 파싱 검증
      const pointDto = { amount: 300 };
      const expectedPoint = createMockUserPoint(1, 700);
      jest.spyOn(service, 'usePoint').mockResolvedValue(expectedPoint);

      // When: Controller의 use 메서드를 호출하면
      await controller.use(TEST_USER_ID, pointDto);

      // Then: DTO의 amount가 Service에 전달되어야 함
      expect(service.usePoint).toHaveBeenCalledWith(1, 300);
    });

    it('Service에서_잔고_부족_예외가_발생하면_Controller도_예외를_전파해야_한다', async () => {
      // Given: Service가 잔고 부족 예외를 발생시키도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 핵심 비즈니스 예외(잔고 부족)의 올바른 전파 검증
      // - 클라이언트에게 적절한 에러 메시지 전달
      const pointDto = { amount: 1000 };
      const error = new BadRequestException(
        '포인트가 부족합니다. 현재 포인트: 500, 사용 요청: 1000',
      );
      jest.spyOn(service, 'usePoint').mockRejectedValue(error);

      // When & Then: Controller 호출 시 동일한 예외가 발생해야 함
      await expect(controller.use(TEST_USER_ID, pointDto)).rejects.toThrow(
        error,
      );
      await expect(controller.use(TEST_USER_ID, pointDto)).rejects.toThrow(
        '포인트가 부족합니다',
      );
    });

    it('Service에서_예외가_발생하면_Controller도_예외를_전파해야_한다', async () => {
      // Given: Service가 예외를 발생시키도록 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 기타 예외 상황(잘못된 금액, 잘못된 유저 ID 등)의 예외 처리
      const pointDto = { amount: 0 };
      const error = new BadRequestException('포인트 금액은 0보다 커야 합니다');
      jest.spyOn(service, 'usePoint').mockRejectedValue(error);

      // When & Then: Controller 호출 시 동일한 예외가 발생해야 함
      await expect(controller.use(TEST_USER_ID, pointDto)).rejects.toThrow(
        error,
      );
    });
  });

  describe('통합 시나리오 - Controller 계층에서의 흐름', () => {
    it('충전_후_조회하는_흐름이_정상적으로_동작해야_한다', async () => {
      // Given: 충전과 조회 시나리오를 위한 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 실제 사용자 시나리오에 가까운 흐름 검증
      // - 여러 엔드포인트가 순차적으로 호출될 때의 동작 확인
      const chargeDto = { amount: TEST_AMOUNT };
      const chargedPoint = createMockUserPoint(1, TEST_AMOUNT);
      jest.spyOn(service, 'chargePoint').mockResolvedValue(chargedPoint);
      jest.spyOn(service, 'getPoint').mockResolvedValue(chargedPoint);

      // When: 충전 후 조회하면
      await controller.charge(TEST_USER_ID, chargeDto);
      const result = await controller.point(TEST_USER_ID);

      // Then: 각 Service 메서드가 올바르게 호출되어야 함
      expect(service.chargePoint).toHaveBeenCalledWith(1, TEST_AMOUNT);
      expect(service.getPoint).toHaveBeenCalledWith(1);

      // And: 조회 결과가 충전된 금액을 반영해야 함
      expect(result.point).toBe(TEST_AMOUNT);
    });

    it('충전_사용_히스토리_조회_흐름이_정상적으로_동작해야_한다', async () => {
      // Given: 복잡한 시나리오를 위한 Mock 설정
      // 왜 이 테스트가 필요한가?
      // - 전체 비즈니스 플로우의 Controller 레벨 검증
      // - 여러 작업 후 히스토리가 올바르게 조회되는지 확인
      const chargeDto = { amount: 1000 };
      const useDto = { amount: 300 };
      const chargedPoint = createMockUserPoint(1, 1000);
      const usedPoint = createMockUserPoint(1, 700);
      const histories = [
        createMockHistory(1, 1, 1000, TransactionType.CHARGE),
        createMockHistory(2, 1, 300, TransactionType.USE),
      ];

      jest.spyOn(service, 'chargePoint').mockResolvedValue(chargedPoint);
      jest.spyOn(service, 'usePoint').mockResolvedValue(usedPoint);
      jest.spyOn(service, 'getPointHistories').mockResolvedValue(histories);

      // When: 충전, 사용, 히스토리 조회를 순차적으로 수행하면
      await controller.charge(TEST_USER_ID, chargeDto);
      await controller.use(TEST_USER_ID, useDto);
      const result = await controller.history(TEST_USER_ID);

      // Then: 모든 작업이 올바르게 Service에 전달되어야 함
      expect(service.chargePoint).toHaveBeenCalledWith(1, 1000);
      expect(service.usePoint).toHaveBeenCalledWith(1, 300);
      expect(service.getPointHistories).toHaveBeenCalledWith(1);

      // And: 히스토리가 올바르게 반환되어야 함
      expect(result).toHaveLength(2);
      expect(result[0].type).toBe(TransactionType.CHARGE);
      expect(result[1].type).toBe(TransactionType.USE);
    });
  });
});
