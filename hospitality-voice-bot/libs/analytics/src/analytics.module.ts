import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Conversation } from './entities/conversation.entity';
import { ConversationSession, ConversationSurvey } from './entities/conversation-session.entity';
import { AnalyticsService } from './analytics.service';
import { ConversationRealtimeService } from './conversation-realtime.service';

@Module({
  imports:   [TypeOrmModule.forFeature([Conversation, ConversationSession, ConversationSurvey])],
  providers: [AnalyticsService, ConversationRealtimeService],
  exports:   [AnalyticsService, ConversationRealtimeService],
})
export class AnalyticsModule {}
