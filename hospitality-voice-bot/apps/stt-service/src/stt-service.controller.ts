import { Controller, Get } from '@nestjs/common';
import { SttServiceService } from './stt-service.service';

@Controller()
export class SttServiceController {
  constructor(private readonly sttServiceService: SttServiceService) {}

  @Get()
  getHello(): string {
    return this.sttServiceService.getHello();
  }
}
