import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { RedisService } from 'src/common/services/redis/redis.service';
import {
	ConcertSchduleResponseDto,
	ConcertSeatResponseDto,
} from '../../controllers/dtos/response.dto';
import { Concert } from '../domain/models/concert';
import { ConcertSchedule } from '../domain/models/concert-schedule';
import { IConcertRepository } from '../domain/repositories/iconcert.repository';
import { Seat } from '../domain/models/seat';
import { ITokenService } from './interfaces/itoken.service';

@Injectable()
export class EventSearchService {
	constructor(
		@Inject('IConcertRepository')
		private readonly concertRepository: IConcertRepository,
		@Inject('QueueTokenService')
		private readonly tokenService: ITokenService,
		private readonly redisService: RedisService,
	) {}

	async getConcerts(): Promise<Concert[]> {
		return this.concertRepository.findConcerts();
	}

	async getSchedules(
		userId: number,
		concertId: number,
		queueToken: string,
	): Promise<ConcertSchduleResponseDto> {
		const isValidToken = await this.tokenService.verifyToken(
			userId,
			queueToken,
		);
		if (!isValidToken) {
			throw new BadRequestException('Invalid token');
		}

		const cacheKey = `schedule:${concertId}`;
		const cached = await this.redisService.get(cacheKey);

		if (cached) {
			return JSON.parse(cached);
		}

		const schedules = await this.concertRepository.findSchedules(concertId);
		const response = {
			schedules: schedules.map((schedule) => ({
				id: schedule.id,
				basePrice: schedule.basePrice,
				startTime: schedule.startAt,
				endTime: schedule.endAt,
				isSoldOut: schedule.isSoldOut,
			})),
		};

		// TTL 5분으로 캐싱
		await this.redisService.set(cacheKey, JSON.stringify(response), 300);

		return response;
	}

	async getSeats(
		userId: number,
		scheduleId: number,
		queueToken: string,
	): Promise<ConcertSeatResponseDto> {
		const isValidToken = await this.tokenService.verifyToken(
			userId,
			queueToken,
		);
		if (!isValidToken) {
			throw new BadRequestException('Invalid token');
		}

		const cacheKey = `seat:${scheduleId}`;
		const cached = await this.redisService.get(cacheKey);

		if (cached) {
			return JSON.parse(cached);
		}

		const seats = await this.concertRepository.findSeats(scheduleId);
		const response = {
			seats: seats.map((seat) => ({
				id: seat.id,
				number: seat.number,
				className: seat.className,
				price: seat.price,
				status: seat.status,
			})),
		};

		// TTL 5분으로 캐싱
		await this.redisService.set(cacheKey, JSON.stringify(response), 300);

		return response;
	}
}
