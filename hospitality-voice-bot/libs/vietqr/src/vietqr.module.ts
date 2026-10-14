import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { VietqrWebhookLog } from './entities/vietqr-webhook-log.entity';
import { VietqrService } from './vietqr.service';

@Module({
  imports: [TypeOrmModule.forFeature([VietqrWebhookLog, PaymentTransaction])],
  providers: [VietqrService],
  exports: [VietqrService],
})
export class VietqrModule {}
