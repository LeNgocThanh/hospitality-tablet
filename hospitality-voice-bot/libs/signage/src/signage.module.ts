import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Conversation } from '@app/analytics';
import { SignageContent } from './entities/signage-content.entity';
import { SignageService } from './signage.service';

@Module({
  imports: [TypeOrmModule.forFeature([SignageContent, Conversation])],
  providers: [SignageService],
  exports: [SignageService],
})
export class SignageModule {}
