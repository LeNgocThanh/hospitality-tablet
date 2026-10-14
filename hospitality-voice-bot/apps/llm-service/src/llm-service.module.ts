import { Module } from '@nestjs/common';
import { LlmServiceController } from './llm-service.controller';
import { LlmServiceService } from './llm-service.service';

@Module({
  imports: [],
  controllers: [LlmServiceController],
  providers: [LlmServiceService],
})
export class LlmServiceModule {}
