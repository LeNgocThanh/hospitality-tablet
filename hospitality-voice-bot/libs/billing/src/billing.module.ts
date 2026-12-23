import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServicePayment } from './entities/service-payment.entity';
import { ServiceLedgerService } from './service-ledger.service';

@Module({
  imports: [TypeOrmModule.forFeature([ServicePayment])],
  providers: [ServiceLedgerService],
  exports: [ServiceLedgerService, TypeOrmModule],
})
export class BillingModule {}
