import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HotelModule } from '@app/hotel';
import { ExpenseApprovalRequest, ExpenseRecord } from './entities/expense.entity';
import { ExpenseService } from './expense.service';

@Module({
  imports: [TypeOrmModule.forFeature([ExpenseRecord, ExpenseApprovalRequest]), HotelModule],
  providers: [ExpenseService],
  exports: [ExpenseService],
})
export class ExpenseModule {}
