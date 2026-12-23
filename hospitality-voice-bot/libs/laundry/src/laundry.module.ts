import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillingModule } from '@app/billing';
import { LaundryCategory, LaundryIncident, LaundryItem, LaundryOrder, LaundryOrderLine, LaundryPrice, LaundryStatusLog } from './entities/laundry.entity';
import { LaundryInspectionService } from './laundry-inspection.service';
import { LaundryService } from './laundry.service';

@Module({
  imports: [TypeOrmModule.forFeature([LaundryCategory, LaundryItem, LaundryPrice, LaundryOrder, LaundryOrderLine, LaundryStatusLog, LaundryIncident]), BillingModule],
  providers: [LaundryService, LaundryInspectionService],
  exports: [LaundryService, LaundryInspectionService],
})
export class LaundryModule {}
