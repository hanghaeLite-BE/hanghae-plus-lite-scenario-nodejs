/**
 * Concert Controller (레이어드)
 */
import { Controller, Get, Param, NotFoundException } from '@nestjs/common';
import { ConcertService } from '../services/concert.service';

@Controller('concerts')
export class ConcertController {
  constructor(private readonly concertService: ConcertService) {}

  @Get()
  async getAllConcerts() {
    const concerts = await this.concertService.getAllConcerts();
    return {
      success: true,
      data: concerts,
    };
  }

  @Get(':id')
  async getConcertById(@Param('id') id: string) {
    try {
      const concert = await this.concertService.getConcertById(
        parseInt(id, 10),
      );
      return {
        success: true,
        data: concert,
      };
    } catch (error) {
      throw new NotFoundException({
        success: false,
        message: error.message,
      });
    }
  }
}
