import { Module } from '@nestjs/common';
import { SttServiceController } from './stt-service.controller';
import { SttServiceService } from './stt-service.service';

@Module({
  imports: [],
  controllers: [SttServiceController],
  providers: [SttServiceService],
})
export class SttServiceModule {}
