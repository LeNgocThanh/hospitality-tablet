import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MulterModule } from '@nestjs/platform-express';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { APP_GUARD } from '@nestjs/core';

import { SttModule } from '@app/stt';
import { TtsModule } from '@app/tts';
import { LlmModule } from '@app/llm';
import { RagModule } from '@app/rag';
import { aiConfig, appConfig, sessionConfig, authConfig, SessionModule } from '@app/shared';
import { HotelModule, Hotel, ApiKey, LiveApiRuleEntity, ServiceRegistry, ServiceCatalog, StatusCatalog, DepartmentCatalog, MiniAppCatalog, HotelDepartment, ServiceSubmission, ServiceSubmissionEvent } from '@app/hotel';
import { AnalyticsModule, Conversation, ConversationSession, ConversationSurvey } from '@app/analytics';
import { WebhookModule, Webhook, WebhookDelivery } from '@app/webhook';
import { ScenarioModule, Scenario, ScenarioVersion } from '@app/scenario';
import {
  RestaurantModule,
  FoodCategory,
  FoodItem,
  FoodMenu,
  FoodMenuEntry,
  RestaurantTable,
  FoodOrder,
  FoodOrderItem,
  FoodOrderStatusLog,
  FoodPromotionRule,
  DiningSession,
  DiningPayment,
  DiningSessionEvent,
} from '@app/restaurant';
import {
  LaundryModule,
  LaundryCategory,
  LaundryItem,
  LaundryPrice,
  LaundryOrder,
  LaundryOrderLine,
  LaundryStatusLog,
  LaundryIncident,
} from '@app/laundry';
import {
  TransportModule,
  TransportPartner,
  TransportRequest,
  TransportRequestEvent,
} from '@app/transport';
import {
  MaintenanceModule,
  MaintenanceCategory,
  MaintenanceKnowledgeCase,
  MaintenanceKnowledgePublication,
  MaintenanceTicket,
  MaintenanceTicketEvent,
} from '@app/maintenance';
import {
  LostFoundModule,
  LostFoundCase,
  LostFoundEvent,
  LostFoundStorageLocation,
  LostFoundTask,
} from '@app/lost-found';
import { ExpenseModule, ExpenseApprovalRequest, ExpenseRecord } from '@app/expense';
import { VietqrModule } from '@app/vietqr';
import { PaymentTransaction } from '@app/vietqr/entities/payment-transaction.entity';
import { VietqrWebhookLog } from '@app/vietqr/entities/vietqr-webhook-log.entity';
import { SignageModule, SignageContent } from '@app/signage';
import { AuthModule } from './auth/auth.module';
import { IdentityModule } from './identity/identity.module';
import { IdentityUser } from './identity/entities/identity-user.entity';
import { IdentityRole } from './identity/entities/identity-role.entity';
import { HotelUserMembership } from './identity/entities/hotel-user-membership.entity';
import { IdentityRefreshToken } from './identity/entities/refresh-token.entity';
import { IdentityUserProfile } from './identity/entities/identity-user-profile.entity';
import { IdentityUserProfileEvent } from './identity/entities/identity-user-profile-event.entity';
import { NotificationsModule } from './notifications/notifications.module';
import { Notification } from './notifications/entities/notification.entity';
import { NotificationRule } from './notifications/entities/notification-rule.entity';
import { NotificationDelivery } from './notifications/entities/notification-delivery.entity';
import { OrchestratorService } from './orchestrator/orchestrator.service';
import { VoiceChatController } from './controllers/voice-chat.controller';
import { AdminController } from './admin/admin.controller';
import { ScenarioController } from './admin/scenario.controller';
import { RestaurantAdminController } from './admin/restaurant-admin.controller';
import { LaundryAdminController } from './admin/laundry-admin.controller';
import { RoomChargesAdminController } from './admin/room-charges-admin.controller';
import { BillingModule, ServicePayment } from '@app/billing';
import { TransportAdminController } from './admin/transport-admin.controller';
import { MaintenanceAdminController } from './admin/maintenance-admin.controller';
import { LostFoundAdminController } from './admin/lost-found-admin.controller';
import { ExpenseAdminController } from './admin/expense-admin.controller';
import { RestaurantController } from './controllers/restaurant.controller';
import { LaundryController } from './controllers/laundry.controller';
import { VietqrWebhookController } from './controllers/vietqr-webhook.controller';
import { VietqrPaymentWebhookService } from './controllers/vietqr-payment-webhook.service';
import { RestaurantIdleTableService } from './controllers/restaurant-idle-table.service';
import { LaundrySlaService } from './controllers/laundry-sla.service';
import { LaundryInspectionFacade } from './controllers/laundry-inspection.facade';
import { StaffLaundryController } from './controllers/staff-laundry.controller';
import { SignageController } from './controllers/signage.controller';
import { SignageAdminController } from './admin/signage-admin.controller';
import { ConversationRealtimeGateway } from './controllers/conversation-realtime.gateway';
import { TransportController } from './controllers/transport.controller';
import { MaintenanceController } from './controllers/maintenance.controller';
import { LostFoundController } from './controllers/lost-found.controller';
import { StaffController } from './controllers/staff.controller';
import { StaffQuickReportController } from './controllers/staff-quick-report.controller';
import { MonitorController } from './monitor/monitor.controller';
import { ApiKeyGuard } from './auth/auth.guard';
import { LifecycleService } from './lifecycle/lifecycle.service';
import { ServiceNotificationService } from './notifications/service-notification.service';
import { RoutingTestService } from './routing-test/routing-test.service';
import { StaffAvailabilitySetting } from './staff-availability/entities/staff-availability-setting.entity';
import { StaffAvailabilityOverride } from './staff-availability/entities/staff-availability-override.entity';
import { StaffAvailabilityEvent } from './staff-availability/entities/staff-availability-event.entity';
import { StaffAvailabilityService } from './staff-availability/staff-availability.service';
import { StaffAttendanceRecord } from './staff-attendance/entities/staff-attendance-record.entity';
import { StaffAttendanceService } from './staff-attendance/staff-attendance.service';
import { BotTestCase } from './bot-quality/entities/bot-test-case.entity';
import { BotQualityService } from './bot-quality/bot-quality.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [aiConfig, appConfig, sessionConfig, authConfig],
      envFilePath: ['.env.local', '.env'],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type:        'postgres',
        url:         config.get<string>('DATABASE_URL'),
        entities:    [
          Hotel, ApiKey, LiveApiRuleEntity, ServiceRegistry, ServiceCatalog, StatusCatalog, DepartmentCatalog, MiniAppCatalog, HotelDepartment, ServiceSubmission, ServiceSubmissionEvent,
          Conversation, ConversationSession, ConversationSurvey, Webhook, WebhookDelivery, Scenario, ScenarioVersion,
          FoodCategory, FoodItem, FoodMenu, FoodMenuEntry, RestaurantTable, FoodOrder, FoodOrderItem, FoodOrderStatusLog, FoodPromotionRule, DiningSession, DiningPayment, DiningSessionEvent, ServicePayment,
          LaundryCategory, LaundryItem, LaundryPrice, LaundryOrder, LaundryOrderLine, LaundryStatusLog, LaundryIncident,
          TransportPartner, TransportRequest, TransportRequestEvent,
          MaintenanceCategory, MaintenanceTicket, MaintenanceTicketEvent, MaintenanceKnowledgeCase, MaintenanceKnowledgePublication,
          LostFoundCase, LostFoundTask, LostFoundEvent, LostFoundStorageLocation,
          ExpenseRecord, ExpenseApprovalRequest,
          IdentityUser, IdentityRole, HotelUserMembership, IdentityRefreshToken, IdentityUserProfile, IdentityUserProfileEvent,
          StaffAvailabilitySetting, StaffAvailabilityOverride, StaffAvailabilityEvent, StaffAttendanceRecord,
          Notification, NotificationRule, NotificationDelivery,
          BotTestCase,
          VietqrWebhookLog, PaymentTransaction,
          SignageContent,
        ],
        synchronize: config.get<string>('NODE_ENV') !== 'production',
        logging:     config.get<string>('NODE_ENV') === 'development',
      }),
    }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 60 }]),
    MulterModule.register({ storage: undefined }),
    SttModule, TtsModule, LlmModule, RagModule,
    SessionModule, HotelModule, AnalyticsModule, WebhookModule, ScenarioModule, RestaurantModule, BillingModule, LaundryModule, TransportModule, MaintenanceModule, LostFoundModule, ExpenseModule, VietqrModule, SignageModule,
    TypeOrmModule.forFeature([StaffAvailabilitySetting, StaffAvailabilityOverride, StaffAvailabilityEvent, StaffAttendanceRecord, HotelUserMembership, IdentityUser, ServiceSubmission, FoodOrder, LaundryOrder, TransportRequest, MaintenanceTicket, BotTestCase]),
    AuthModule, IdentityModule, NotificationsModule,
  ],
  controllers: [VoiceChatController, AdminController, ScenarioController, RestaurantAdminController, LaundryAdminController, RoomChargesAdminController, TransportAdminController, MaintenanceAdminController, LostFoundAdminController, ExpenseAdminController, RestaurantController, LaundryController, VietqrWebhookController, SignageController, SignageAdminController, TransportController, MaintenanceController, LostFoundController, StaffController, StaffLaundryController, StaffQuickReportController, MonitorController],
  providers: [
    OrchestratorService,
    LifecycleService,
    ServiceNotificationService,
    VietqrPaymentWebhookService,
    RestaurantIdleTableService,
    LaundrySlaService,
    LaundryInspectionFacade,
    ConversationRealtimeGateway,
    RoutingTestService,
    StaffAvailabilityService,
    StaffAttendanceService,
    BotQualityService,
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
