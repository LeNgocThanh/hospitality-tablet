import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RagService } from './rag.service';
import { IngestionService } from './ingestion/ingestion.service';

@Module({
  imports: [ConfigModule],
  providers: [RagService, IngestionService],
  exports: [RagService, IngestionService],
})
export class RagModule {}
