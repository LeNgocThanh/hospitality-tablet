import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Webhook } from './entities/webhook.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { WebhookService } from './webhook.service';

@Module({
  imports:   [TypeOrmModule.forFeature([Webhook, WebhookDelivery])],
  providers: [WebhookService],
  exports:   [WebhookService],
})
export class WebhookModule {}
