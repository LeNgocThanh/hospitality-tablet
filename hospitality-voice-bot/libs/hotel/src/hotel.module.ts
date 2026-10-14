import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Hotel } from './entities/hotel.entity';
import { ApiKey } from './entities/api-key.entity';
import { LiveApiRuleEntity } from './entities/live-api-rule.entity';
import { ServiceRegistry } from './entities/service-registry.entity';
import { ServiceCatalog } from './entities/service-catalog.entity';
import { StatusCatalog } from './entities/status-catalog.entity';
import { DepartmentCatalog } from './entities/department-catalog.entity';
import { MiniAppCatalog } from './entities/mini-app-catalog.entity';
import { HotelDepartment } from './entities/hotel-department.entity';
import { ServiceSubmission } from './entities/service-submission.entity';
import { ServiceSubmissionEvent } from './entities/service-submission-event.entity';
import { HotelService } from './hotel.service';

@Module({
  imports:   [TypeOrmModule.forFeature([Hotel, ApiKey, LiveApiRuleEntity, ServiceRegistry, ServiceCatalog, StatusCatalog, DepartmentCatalog, MiniAppCatalog, HotelDepartment, ServiceSubmission, ServiceSubmissionEvent])],
  providers: [HotelService],
  exports:   [HotelService],
})
export class HotelModule {}
