import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LaundryCategory, LaundryItem, LaundryOrder, LaundryOrderLine, LaundryPrice, LaundryStatusLog } from './entities/laundry.entity';
import { LaundryService } from './laundry.service';

@Module({
  imports: [TypeOrmModule.forFeature([LaundryCategory, LaundryItem, LaundryPrice, LaundryOrder, LaundryOrderLine, LaundryStatusLog])],
  providers: [LaundryService],
  exports: [LaundryService],
})
export class LaundryModule {}
