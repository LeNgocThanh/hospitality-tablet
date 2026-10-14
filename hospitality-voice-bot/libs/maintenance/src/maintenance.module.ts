import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExpenseModule } from '@app/expense';
import { HotelModule } from '@app/hotel';
import { RagModule } from '@app/rag';
import {
  MaintenanceCategory,
  MaintenanceKnowledgeCase,
  MaintenanceKnowledgePublication,
  MaintenanceTicket,
  MaintenanceTicketEvent,
} from './entities/maintenance.entity';
import { MaintenanceGoogleSheetsService } from './maintenance-google-sheets.service';
import { MaintenanceService } from './maintenance.service';

@Module({
  imports: [TypeOrmModule.forFeature([
    MaintenanceCategory,
    MaintenanceTicket,
    MaintenanceTicketEvent,
    MaintenanceKnowledgeCase,
    MaintenanceKnowledgePublication,
  ]), ExpenseModule, HotelModule, RagModule],
  providers: [MaintenanceService, MaintenanceGoogleSheetsService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
