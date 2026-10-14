import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Notification } from './entities/notification.entity';
import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationRule } from './entities/notification-rule.entity';
import { ServiceSubmission, ServiceSubmissionEvent } from '@app/hotel';
import { MaintenanceTicket, MaintenanceTicketEvent } from '@app/maintenance';
import { ExpenseApprovalRequest } from '@app/expense';
import { StaffAvailabilitySetting } from '../staff-availability/entities/staff-availability-setting.entity';
import { StaffAvailabilityOverride } from '../staff-availability/entities/staff-availability-override.entity';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, NotificationRule, NotificationDelivery, ServiceSubmission, ServiceSubmissionEvent, MaintenanceTicket, MaintenanceTicketEvent, ExpenseApprovalRequest, StaffAvailabilitySetting, StaffAvailabilityOverride])],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
