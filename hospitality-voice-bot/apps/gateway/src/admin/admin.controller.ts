import {
  Controller, Post, Get, Put, Patch, Delete,
  Body, Param, Query, UseGuards, Request,
  HttpCode, HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags, ApiOperation, ApiBearerAuth,
  ApiBody, ApiResponse, ApiQuery,
} from '@nestjs/swagger';
import { IsString, MinLength, IsOptional, IsArray, IsIn } from 'class-validator';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/auth.guard';
import { Public } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { HotelService } from '@app/hotel';
import { RestaurantService } from '@app/restaurant';
import { LaundryService } from '@app/laundry';
import { TransportService } from '@app/transport';
import { MaintenanceService } from '@app/maintenance';
import { LlmService } from '@app/llm';
import { AnalyticsService } from '@app/analytics';
import { WebhookService, WebhookEvent } from '@app/webhook';
import { OrchestratorService } from '../orchestrator/orchestrator.service';
import { RoutingTestService } from '../routing-test/routing-test.service';
import { buildAuditActor } from './audit-actor';
import { NotificationsService } from '../notifications/notifications.service';
import { StaffAvailabilityService } from '../staff-availability/staff-availability.service';
import { BotQualityService } from '../bot-quality/bot-quality.service';
import {
  miniAppAdapterByAppKey,
  miniAppCatalogByAppKey,
  miniAppToOperationRow,
} from '../mini-apps/mini-app-adapters';

function parseDateStart(value?: string) {
  if (!value) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000`) : new Date(value);
}

function parseDateEnd(value?: string) {
  if (!value) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T23:59:59.999`) : new Date(value);
}

// â”€â”€â”€ DTOs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export class LoginDto {
  @IsString() username: string;
  @IsString() @MinLength(4) password: string;
}

export class CreateHotelDto {
  @IsString() slug: string;
  @IsString() name: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
}

export class UpdateSettingsDto {
  @IsOptional() saveConversations?: boolean;
  @IsOptional() ragScoreThreshold?: number;
  @IsOptional() ttsSpeed?: number;
  @IsOptional() @IsIn(['ai_full', 'human_full', 'hybrid_forms_auto', 'ai_suggest_human_approve']) botOperationMode?: string;
  @IsOptional() @IsString() llmSystemPrompt?: string;
  @IsOptional() surveyEnabled?: boolean;
  @IsOptional() surveyDelaySec?: number;
  @IsOptional() @IsString() surveyType?: string;
  @IsOptional() surveyLowScoreThreshold?: number;
  @IsOptional() @IsString() surveyLowScoreDepartment?: string;
  @IsOptional() serviceNotifications?: Record<string, any>;
  @IsOptional() restaurant?: Record<string, any>;
  @IsOptional() laundry?: Record<string, any>;
  @IsOptional() attendance?: Record<string, any>;
  @IsOptional() fxRates?: Record<string, any>;
  @IsOptional() customConfigBlocks?: Array<Record<string, any>>;
  @IsOptional() expenseApprovalPolicy?: Record<string, any>;
  @IsOptional() maintenance?: Record<string, any>;
  @IsOptional() llmContext?: Record<string, any>;
  @IsOptional() @IsString() timezone?: string;
  @IsOptional() @IsString() weatherLocation?: string;
  @IsOptional() weatherLat?: number;
  @IsOptional() weatherLng?: number;
  @IsOptional() @IsString() weatherSummary?: string;
}

export class RoutingDryRunDto {
  @IsString() hotelSlug: string;
  @IsString() text: string;
  @IsOptional() @IsString() lang?: string;
}

export class AdminInsightAskDto {
  @IsString() question: string;
  @IsOptional() @IsString() hotelSlug?: string;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
  @IsOptional() @IsString() lang?: string;
}

export class BotTestCaseDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() sourceId?: string;
  @IsOptional() @IsString() lang?: string;
  @IsString() question: string;
  @IsOptional() @IsString() expectedSource?: string;
  @IsOptional() @IsString() expectedAnswer?: string;
  @IsOptional() @IsArray() expectedKeywords?: string[];
  @IsOptional() metadata?: Record<string, any>;
  @IsOptional() enabled?: boolean;
}

export class SubmitSurveyDto {
  @IsOptional() score?: number;
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsString() comment?: string;
}

export class LiveApiRuleDto {
  @IsOptional() @IsString() id?: string;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() kind?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() provider?: string;
  @IsOptional() config?: Record<string, any>;
  @IsOptional() fallbackTo?: string[];
  @IsOptional() @IsString() defaultValue?: string;
  @IsOptional() noDataMessage?: string | Record<string, string>;
}

export class ServiceFieldDto {
  @IsString() key: string;
  @IsOptional() label?: string | Record<string, string>;
  @IsString() type: string;
  @IsOptional() required?: boolean;
  @IsOptional() placeholder?: string | Record<string, string>;
  @IsOptional() defaultValue?: any;
  @IsOptional() options?: any[];
  @IsOptional() validation?: Record<string, any>;
  @IsOptional() order?: number;
  @IsOptional() @IsString() role?: string;
  @IsOptional() helpText?: string | Record<string, string>;
}

export class ServiceRegistryDto {
  @IsOptional() @IsString() id?: string;
  @IsString() serviceKey: string;
  @IsOptional() @IsString() catalogKey?: string;
  @IsOptional() @IsString() statusWorkflowKey?: string;
  @IsOptional() @IsString() departmentKey?: string;
  @IsOptional() @IsArray() departmentKeys?: string[];
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() enabled?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() triggers?: string[];
  @IsOptional() cta?: Record<string, any>;
  @IsOptional() formSchema?: ServiceFieldDto[];
  @IsOptional() endpoint?: Record<string, any>;
  @IsOptional() fallbackText?: string | Record<string, string>;
  @IsOptional() metadata?: Record<string, any>;
}

export class ServiceCatalogDto {
  @IsString() serviceKey: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() @IsString() groupKey?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() defaultTriggers?: string[];
  @IsOptional() defaultCta?: Record<string, any>;
  @IsOptional() defaultFormSchema?: ServiceFieldDto[];
  @IsOptional() defaultMetadata?: Record<string, any>;
  @IsOptional() @IsString() statusDomain?: string;
  @IsOptional() @IsString() statusWorkflowKey?: string;
  @IsOptional() @IsString() departmentKey?: string;
  @IsOptional() @IsArray() departmentKeys?: string[];
}

export class StatusCatalogDto {
  @IsString() domain: string;
  @IsString() value: string;
  @IsOptional() label?: string | Record<string, string>;
  @IsOptional() @IsString() group?: string;
  @IsOptional() terminal?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() @IsString() color?: string;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() metadata?: Record<string, any>;
}

export class DepartmentCatalogDto {
  @IsString() departmentKey: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() @IsString() color?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() metadata?: Record<string, any>;
}

export class MiniAppCatalogDto {
  @IsString() appKey: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() @IsString() route?: string;
  @IsOptional() @IsString() url?: string;
  @IsOptional() @IsString() launchMode?: 'iframe' | 'micro_frontend' | 'external';
  @IsOptional() @IsString() openMode?: 'modal' | 'full_screen' | 'new_tab' | 'inline';
  @IsOptional() supportsIframe?: boolean;
  @IsOptional() @IsArray() allowedOrigins?: string[];
  @IsOptional() @IsString() groupKey?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() @IsArray() triggerKeywords?: string[];
  @IsOptional() @IsArray() intentKeys?: string[];
  @IsOptional() fallbackText?: string | Record<string, string>;
  @IsOptional() routingPriority?: number;
  @IsOptional() @IsString() statusDomain?: string;
  @IsOptional() @IsString() statusWorkflowKey?: string;
  @IsOptional() @IsString() departmentKey?: string;
  @IsOptional() @IsArray() departmentKeys?: string[];
  @IsOptional() @IsString() assignmentMode?: 'pool' | 'manual' | 'auto_suggest' | 'auto_assign';
  @IsOptional() defaultAssigneePolicy?: Record<string, any>;
  @IsOptional() @IsArray() terminalStatuses?: string[];
  @IsOptional() @IsArray() cancelableStatuses?: string[];
  @IsOptional() @IsArray() paymentStatuses?: string[];
  @IsOptional() sla?: Record<string, any>;
  @IsOptional() notificationRules?: Record<string, any>;
  @IsOptional() escalationRules?: Record<string, any>;
  @IsOptional() permissions?: Record<string, any>;
  @IsOptional() requiredScopes?: Record<string, any>;
  @IsOptional() contextSchema?: Record<string, any>;
  @IsOptional() eventSchema?: Record<string, any>;
  @IsOptional() inboxMapping?: Record<string, any>;
  @IsOptional() payment?: Record<string, any>;
  @IsOptional() ui?: Record<string, any>;
  @IsOptional() metadata?: Record<string, any>;
}

export class HotelDepartmentDto {
  @IsString() departmentKey: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() icon?: string;
  @IsOptional() @IsString() color?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() priority?: number;
  @IsOptional() metadata?: Record<string, any>;
}

export class ReorderServicesDto {
  @IsArray() items: { id: string; priority: number }[];
}

export class UpdateServiceSubmissionStatusDto {
  @IsString()
  @IsIn(['submitted', 'acknowledged', 'processing', 'completed', 'cancelled', 'sent', 'failed'])
  status: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class AssignServiceSubmissionDto {
  @IsOptional()
  @IsString()
  assignedUserId?: string;

  @IsOptional()
  @IsString()
  assignedUserName?: string;

  @IsOptional()
  @IsString()
  assignedDepartmentKey?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class BulkAssignServiceSubmissionDto extends AssignServiceSubmissionDto {
  @IsArray()
  @IsString({ each: true })
  submissionIds!: string[];
}

export class CreateApiKeyDto {
  @IsString() label: string;
  @IsOptional()
  @IsString()
  @IsIn(['tablet', 'staff_device', 'integration', 'readonly'])
  type?: string;
  @IsOptional()
  @IsString()
  department?: string;
  @IsOptional() @IsArray() scopes?: string[];
  @IsOptional() context?: Record<string, any>;
}

export class UpdateApiKeyDto {
  @IsOptional() @IsString() label?: string;
  @IsOptional()
  @IsString()
  @IsIn(['tablet', 'staff_device', 'integration', 'readonly'])
  type?: string;
  @IsOptional()
  @IsString()
  department?: string;
  @IsOptional() @IsArray() scopes?: string[];
  @IsOptional() context?: Record<string, any>;
}

export class CreateWebhookDto {
  @IsString() url: string;
  @IsArray()
  @IsIn(['conversation.created', 'conversation.error'], { each: true })
  events: WebhookEvent[];
}

// â”€â”€â”€ Controller â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('v1/admin')
export class AdminController {
  constructor(
    private readonly auth:      AuthService,
    private readonly hotel:     HotelService,
    private readonly analytics: AnalyticsService,
    private readonly webhook:   WebhookService,
    private readonly orchestrator: OrchestratorService,
    private readonly routingTests: RoutingTestService,
    private readonly notifications: NotificationsService,
    private readonly availability: StaffAvailabilityService,
    private readonly botQuality: BotQualityService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly transport: TransportService,
    private readonly maintenance: MaintenanceService,
    private readonly llm: LlmService,
  ) {}

  // â”€â”€ Auth â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin login' })
  async login(@Body() dto: LoginDto) {
    return this.auth.loginAdmin(dto.username, dto.password);
  }

  @Get('me')
  @ApiOperation({ summary: 'Thông tin admin' })
  getMe(@Request() req: any) {
    return { username: req.user.username, role: req.user.role };
  }

  @Post('api-key/generate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate API key mới' })
  generateApiKey() {
    const apiKey = this.auth.generateApiKey();
    return { apiKey, note: `Add to .env.prod: API_KEYS=${apiKey}:your-hotel-id` };
  }

  // â”€â”€ Hotels â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Get('hotels')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Danh sách hotels' })
  async listHotels(@Request() req: any) {
    const hotels = await this.hotel.findAll();
    return this.filterHotelsForActor(hotels, req.user);
  }

  @Post('hotels')
  @RequirePermissions('hotel:manage')
  @ApiOperation({ summary: 'Tạo hotel mới' })
  createHotel(@Body() dto: CreateHotelDto) {
    throw new ForbiddenException('Hotel CRUD is managed by Platform App');
  }

  @Get('hotels/:slug')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Chi tiết hotel' })
  getHotel(@Param('slug') slug: string, @Request() req: any) {
    this.assertHotelScope(slug, req.user);
    return this.hotel.findBySlug(slug);
  }

  @Patch('hotels/:slug/settings')
  @RequirePermissions('hotel:manage')
  @ApiOperation({ summary: 'Cập nhật settings' })
  updateSettings(@Param('slug') slug: string, @Body() dto: UpdateSettingsDto) {
    // Version QR khách ngoài chỉ đổi qua `laundry/public-qr/rotate`: trang cài đặt mở từ trước
    // gửi lại version cũ thì không được làm QR đã thu hồi dùng lại được.
    const external = (dto as any)?.laundry?.externalGuests;
    if (external && typeof external === 'object') delete external.qrVersion;
    return this.hotel.updateSettings(slug, dto);
  }

  @Get('hotels/:slug/live-apis')
  @RequirePermissions('live_api:read')
  @ApiOperation({ summary: 'Danh sách Live APIs' })
  listLiveApis(@Param('slug') slug: string) {
    return this.hotel.listLiveApis(slug);
  }

  @Put('hotels/:slug/live-apis')
  @RequirePermissions('live_api:manage')
  @ApiOperation({ summary: 'Ghi đè Live APIs cho hotel' })
  replaceLiveApis(@Param('slug') slug: string, @Body() dto: { rules: LiveApiRuleDto[] }) {
    return this.hotel.replaceLiveApis(slug, dto.rules ?? []);
  }

  @Get('hotels/:slug/services')
  @RequirePermissions('service:read')
  @ApiOperation({ summary: 'Danh sách dịch vụ của hotel' })
  listServices(@Param('slug') slug: string) {
    return this.hotel.listServices(slug);
  }

  @Get('service-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Danh mục dịch vụ chuẩn toàn hệ thống' })
  listServiceCatalogs() {
    return this.hotel.listServiceCatalogs();
  }

  @Post('service-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Tạo dịch vụ gốc' })
  createServiceCatalog(@Body() dto: ServiceCatalogDto) {
    return this.hotel.createServiceCatalog(dto);
  }

  @Put('service-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Cập nhật dịch vụ gốc' })
  updateServiceCatalog(@Param('id') id: string, @Body() dto: ServiceCatalogDto) {
    return this.hotel.updateServiceCatalog(id, dto);
  }

  @Delete('service-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa dịch vụ gốc' })
  deleteServiceCatalog(@Param('id') id: string) {
    return this.hotel.deleteServiceCatalog(id);
  }

  @Get('status-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Danh mục trạng thái chuẩn theo domain' })
  listStatusCatalogs(@Query('domain') domain?: string) {
    return this.hotel.listStatusCatalogs(domain);
  }

  @Post('status-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Tạo trạng thái gốc' })
  createStatusCatalog(@Body() dto: StatusCatalogDto) {
    return this.hotel.createStatusCatalog(dto);
  }

  @Put('status-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Cập nhật trạng thái gốc' })
  updateStatusCatalog(@Param('id') id: string, @Body() dto: StatusCatalogDto) {
    return this.hotel.updateStatusCatalog(id, dto);
  }

  @Delete('status-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa trạng thái gốc' })
  deleteStatusCatalog(@Param('id') id: string) {
    return this.hotel.deleteStatusCatalog(id);
  }

  @Get('department-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Danh mục bộ phận gốc toàn hệ thống' })
  listDepartmentCatalogs() {
    return this.hotel.listDepartmentCatalogs();
  }

  @Post('department-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Tạo bộ phận gốc' })
  createDepartmentCatalog(@Body() dto: DepartmentCatalogDto) {
    return this.hotel.createDepartmentCatalog(dto);
  }

  @Put('department-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Cập nhật bộ phận gốc' })
  updateDepartmentCatalog(@Param('id') id: string, @Body() dto: DepartmentCatalogDto) {
    return this.hotel.updateDepartmentCatalog(id, dto);
  }

  @Delete('department-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa bộ phận gốc' })
  deleteDepartmentCatalog(@Param('id') id: string) {
    return this.hotel.deleteDepartmentCatalog(id);
  }

  @Get('mini-app-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Danh mục mini app gốc toàn hệ thống' })
  listMiniAppCatalogs() {
    return this.hotel.listMiniAppCatalogs();
  }

  @Post('mini-app-catalogs')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Tạo mini app gốc' })
  createMiniAppCatalog(@Body() dto: MiniAppCatalogDto) {
    return this.hotel.createMiniAppCatalog(dto);
  }

  @Put('mini-app-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @ApiOperation({ summary: 'Cập nhật mini app gốc' })
  updateMiniAppCatalog(@Param('id') id: string, @Body() dto: MiniAppCatalogDto) {
    return this.hotel.updateMiniAppCatalog(id, dto);
  }

  @Delete('mini-app-catalogs/:id')
  @RequirePermissions('catalog:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa mini app gốc' })
  deleteMiniAppCatalog(@Param('id') id: string) {
    return this.hotel.deleteMiniAppCatalog(id);
  }

  @Get('hotels/:slug/departments')
  @RequirePermissions('hotel:read')
  @ApiOperation({ summary: 'Danh sách bộ phận áp dụng cho hotel' })
  listHotelDepartments(@Param('slug') slug: string) {
    return this.hotel.listHotelDepartments(slug);
  }

  @Put('hotels/:slug/departments')
  @RequirePermissions('hotel:manage')
  @ApiOperation({ summary: 'Ghi đè danh sách bộ phận của hotel' })
  replaceHotelDepartments(@Param('slug') slug: string, @Body() dto: { departments: HotelDepartmentDto[] }) {
    return this.hotel.replaceHotelDepartments(slug, dto.departments ?? []);
  }

  @Get('hotels/:slug/services/:id')
  @RequirePermissions('service:read')
  @ApiOperation({ summary: 'Chi tiết dịch vụ' })
  getService(@Param('slug') slug: string, @Param('id') id: string) {
    return this.hotel.getService(slug, id);
  }

  @Post('hotels/:slug/services')
  @RequirePermissions('service:manage')
  @ApiOperation({ summary: 'Tạo dịch vụ mới' })
  createService(@Param('slug') slug: string, @Body() dto: ServiceRegistryDto) {
    return this.hotel.createService(slug, dto);
  }

  @Put('hotels/:slug/services/:id')
  @RequirePermissions('service:manage')
  @ApiOperation({ summary: 'Cập nhật dịch vụ' })
  updateService(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: ServiceRegistryDto) {
    return this.hotel.updateService(slug, id, dto);
  }

  @Delete('hotels/:slug/services/:id')
  @RequirePermissions('service:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa dịch vụ' })
  deleteService(@Param('slug') slug: string, @Param('id') id: string) {
    return this.hotel.deleteService(slug, id);
  }

  @Post('hotels/:slug/services/reorder')
  @RequirePermissions('service:manage')
  @ApiOperation({ summary: 'Sắp xếp thứ tự dịch vụ' })
  reorderServices(@Param('slug') slug: string, @Body() dto: ReorderServicesDto) {
    return this.hotel.reorderServices(slug, dto.items ?? []);
  }

  @Get('hotels/:slug/service-submissions')
  @RequirePermissions('service:read')
  @ApiOperation({ summary: 'Danh sách submissions dịch vụ' })
  listServiceSubmissions(
    @Param('slug') slug: string,
    @Query('serviceId') serviceId?: string,
    @Query('sessionId') sessionId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.hotel.listServiceSubmissions(slug, serviceId, sessionId, from ? new Date(from) : undefined, to ? new Date(to) : undefined);
  }

  @Get('service-submissions/meta')
  @RequirePermissions('service:read')
  @ApiOperation({ summary: 'Metadata filter cho submissions dịch vụ' })
  listServiceSubmissionMeta(@Query('hotelSlug') hotelSlug?: string) {
    return this.hotel.getServiceSubmissionFilters(hotelSlug);
  }

  @Get('service-audit')
  @RequirePermissions('service:read')
  @ApiOperation({ summary: 'Service submission timeline / audit' })
  listServiceAudit(
    @Query('hotelSlug') hotelSlug?: string,
    @Query('serviceId') serviceId?: string,
    @Query('status') status?: string,
    @Query('eventType') eventType?: string,
    @Query('source') source?: string,
    @Query('search') search?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.hotel.listServiceSubmissionEvents({
      hotelSlug,
      serviceId,
      status: status as any,
      eventType,
      source,
      search,
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      page: Number(page ?? 1),
      limit: Number(limit ?? 50),
    });
  }

  @Get('operations/reports/service')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Operations report for service submissions' })
  async getServiceOperationsReport(
    @Query('hotelSlug') hotelSlug?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('groupBy') groupBy?: 'day' | 'month' | 'quarter',
    @Query('departmentKey') departmentKey?: string,
    @Query('userId') userId?: string,
    @Query('serviceId') serviceId?: string,
  ) {
    const fromDate = parseDateStart(from);
    const toDate = parseDateEnd(to);
    const baseReport = await this.hotel.getServiceOperationsReport({
      hotelSlug,
      from: fromDate,
      to: toDate,
      groupBy,
      departmentKey,
      userId,
      serviceId: serviceId?.startsWith('miniapp:') ? '__miniapp_only__' : serviceId,
    });
    const miniAppRows = await this.getMiniAppOperationRows({
      hotelSlug,
      from: fromDate,
      to: toDate,
      departmentKey,
      userId,
      serviceId,
    });
    return this.mergeMiniAppOperationRows(baseReport, miniAppRows, groupBy ?? 'day');
  }

  @Post('insights/ask')
  @RequirePermissions('analytics:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Hỏi Bot Admin phân tích dữ liệu vận hành' })
  async askAdminInsight(@Body() dto: AdminInsightAskDto, @Request() req: any) {
    const requestedHotelSlug = dto.hotelSlug && dto.hotelSlug !== 'all' ? dto.hotelSlug : undefined;
    if (requestedHotelSlug) this.assertHotelScope(requestedHotelSlug, req.user);
    const scopedHotelSlug = requestedHotelSlug ?? (this.isPlatformActor(req.user) ? undefined : req.user?.hotelIds?.[0]);
    const toDate = parseDateEnd(dto.to) ?? new Date();
    const fromDate = parseDateStart(dto.from) ?? new Date(toDate.getTime() - 6 * 24 * 60 * 60 * 1000);
    const baseReport = await this.hotel.getServiceOperationsReport({
      hotelSlug: scopedHotelSlug,
      from: fromDate,
      to: toDate,
      groupBy: 'day',
    });
    const miniAppRows = await this.getMiniAppOperationRows({
      hotelSlug: scopedHotelSlug,
      from: fromDate,
      to: toDate,
    });
    const operationsReport = this.mergeMiniAppOperationRows(baseReport, miniAppRows, 'day');
    const moduleReports = await this.buildAdminInsightModuleReports(scopedHotelSlug, fromDate, toDate);
    const dataset = {
      timeframe: { from: fromDate.toISOString(), to: toDate.toISOString() },
      hotelSlug: scopedHotelSlug ?? 'all',
      operations: {
        summary: this.compactAdminInsightMetric(operationsReport.summary),
        topServices: this.compactAdminInsightMetrics(operationsReport.byService, 'sla'),
        topDepartments: this.compactAdminInsightMetrics(operationsReport.byDepartment, 'sla'),
        topUsers: this.compactAdminInsightMetrics(operationsReport.byUser, 'sla'),
        recentPeriods: this.compactAdminInsightMetrics(operationsReport.byPeriod, 'period'),
      },
      modules: moduleReports,
    };
    const systemPrompt = [
      'Bạn là Bot Admin phân tích dữ liệu vận hành khách sạn.',
      'Chỉ dùng dữ liệu trong OPERATIONS_DATA_JSON, không bịa số liệu.',
      'Nếu dữ liệu chưa có trường phàn nàn/sentiment, hãy nói rõ và dùng proxy như SLA, hủy, lỗi, quá hạn.',
      'Nếu nêu nguyên nhân mà dataset chưa chứng minh được, phải ghi là giả thuyết cần kiểm chứng.',
      'Trả lời bằng tiếng Việt, ngắn gọn theo 3 phần: Kết luận, Dữ liệu chính, Gợi ý hành động.',
    ].join('\n');
    const result = await this.llm.chat(dto.question, (dto.lang as any) ?? 'vi', [], [], {
      systemPrompt,
      contextText: `OPERATIONS_DATA_JSON:\n${JSON.stringify(dataset).slice(0, 18000)}`,
      maxHistoryMessages: 0,
    });
    return {
      success: true,
      answer: result.text,
      provider: result.provider,
      hotelSlug: scopedHotelSlug ?? 'all',
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
      evidence: dataset,
    };
  }

  private async buildAdminInsightModuleReports(hotelSlug: string | undefined, fromDate: Date, toDate: Date) {
    const hotels = hotelSlug ? [await this.hotel.findBySlug(hotelSlug)] : await this.hotel.findAll();
    const from = fromDate.toISOString();
    const to = toDate.toISOString();
    const rows = [];
    for (const hotel of hotels.slice(0, 10)) {
      rows.push({
        hotelSlug: hotel.slug,
        hotelName: hotel.name,
        restaurant: await this.readAdminInsightModule(() => this.restaurant.getReport(hotel.slug, from, to)),
        laundry: await this.readAdminInsightModule(() => this.laundry.getReport(hotel.slug, from, to)),
        transport: await this.readAdminInsightModule(() => this.transport.getReport(hotel.slug, from, to)),
        maintenance: await this.readAdminInsightModule(() => this.maintenance.getReport(hotel.slug, from, to)),
      });
    }
    return rows;
  }

  private async readAdminInsightModule(reader: () => Promise<any>) {
    try {
      return this.compactAdminInsightModule(await reader());
    } catch (error: any) {
      return { error: error?.message ?? 'Không đọc được dữ liệu module' };
    }
  }

  private compactAdminInsightModule(report: any) {
    if (!report || typeof report !== 'object') return report;
    const result: Record<string, any> = {};
    for (const key of ['summary', 'totals', 'revenue', 'byStatus', 'byPaymentStatus', 'bySeverity', 'byCategory', 'byPartner']) {
      if (report[key] !== undefined) result[key] = report[key];
    }
    for (const key of ['topItems', 'topServices', 'topCategories', 'topRoutes', 'topLocations']) {
      if (Array.isArray(report[key])) result[key] = report[key].slice(0, 10);
    }
    return Object.keys(result).length ? result : JSON.parse(JSON.stringify(report).slice(0, 4000));
  }

  private compactAdminInsightMetrics(rows: any[] = [], mode: 'sla' | 'period') {
    const sorted = [...rows].sort((a, b) => {
      if (mode === 'period') return String(b.key).localeCompare(String(a.key));
      const scoreA = Number(a.openSlaOverdue ?? 0) * 4 + Number(a.slaBreached ?? 0) * 3 + Number(a.openSlaWarning ?? 0) * 2 + Number(a.total ?? 0);
      const scoreB = Number(b.openSlaOverdue ?? 0) * 4 + Number(b.slaBreached ?? 0) * 3 + Number(b.openSlaWarning ?? 0) * 2 + Number(b.total ?? 0);
      return scoreB - scoreA;
    });
    return sorted.slice(0, 10).map(row => this.compactAdminInsightMetric(row));
  }

  private compactAdminInsightMetric(row: any) {
    if (!row) return row;
    return {
      key: row.key,
      label: row.label,
      total: row.total,
      open: row.open,
      completed: row.completed,
      cancelled: row.cancelled,
      failed: row.failed,
      slaBreached: row.slaBreached,
      openSlaWarning: row.openSlaWarning,
      openSlaOverdue: row.openSlaOverdue,
      completionRate: row.completionRate,
      cancelRate: row.cancelRate,
      failureRate: row.failureRate,
      avgFirstResponseMinutes: row.avgFirstResponseMinutes,
      avgCompletionMinutes: row.avgCompletionMinutes,
    };
  }

  private async getMiniAppOperationRows(filter: {
    hotelSlug?: string;
    from?: Date;
    to?: Date;
    departmentKey?: string;
    userId?: string;
    serviceId?: string;
  }) {
    if (filter.serviceId && !filter.serviceId.startsWith('miniapp:')) return [];
    const requestedAppKey = filter.serviceId?.startsWith('miniapp:') ? filter.serviceId.slice('miniapp:'.length) : undefined;
    const appKeys = ['food_order', 'laundry', 'transport', 'maintenance'];
    const shouldInclude = (appKey: string) => !requestedAppKey || requestedAppKey === appKey;
    if (!appKeys.some(shouldInclude)) return [];

    const hotels = filter.hotelSlug && filter.hotelSlug !== 'all'
      ? [await this.hotel.findBySlug(filter.hotelSlug)]
      : await this.hotel.findAll();
    const miniApps = await this.hotel.listMiniAppCatalogs();
    const rows: any[] = [];
    const from = filter.from?.toISOString();
    const to = filter.to?.toISOString();

    for (const hotel of hotels) {
      if (shouldInclude('food_order')) {
        const adapter = miniAppAdapterByAppKey('food_order');
        const catalog = miniAppCatalogByAppKey(miniApps, 'food_order');
        const orders = await this.restaurant.listOrders(hotel.slug, { from, to });
        if (adapter) rows.push(...orders.map(order => miniAppToOperationRow(order, adapter, { catalog })));
      }
      if (shouldInclude('laundry')) {
        const adapter = miniAppAdapterByAppKey('laundry');
        const catalog = miniAppCatalogByAppKey(miniApps, 'laundry');
        const orders = await this.laundry.listOrders(hotel.slug, { from, to });
        if (adapter) rows.push(...orders.map(order => miniAppToOperationRow(order, adapter, { catalog })));
      }
      if (shouldInclude('transport')) {
        const adapter = miniAppAdapterByAppKey('transport');
        const catalog = miniAppCatalogByAppKey(miniApps, 'transport');
        const requests = await this.transport.listRequests(hotel.slug, { from, to });
        if (adapter) rows.push(...requests.map(request => miniAppToOperationRow(request, adapter, { catalog })));
      }
      if (shouldInclude('maintenance')) {
        const adapter = miniAppAdapterByAppKey('maintenance');
        const catalog = miniAppCatalogByAppKey(miniApps, 'maintenance');
        const tickets = await this.maintenance.listTickets(hotel.slug, { from, to });
        if (adapter) rows.push(...tickets.map(ticket => miniAppToOperationRow(ticket, adapter, { catalog })));
      }
    }

    return rows.filter(row => {
      if (filter.departmentKey && filter.departmentKey !== 'all' && !row.departments.includes(filter.departmentKey)) return false;
      if (filter.userId && row.assignedUserId !== filter.userId) return false;
      return true;
    });
  }

  private mergeMiniAppOperationRows(report: any, rows: any[], groupBy: 'day' | 'month' | 'quarter') {
    if (!rows.length) return report;
    const byPeriod = new Map<string, any>((report.byPeriod ?? []).map((item: any) => [item.key, item]));
    const byDepartment = new Map<string, any>((report.byDepartment ?? []).map((item: any) => [item.key, item]));
    const byUser = new Map<string, any>((report.byUser ?? []).map((item: any) => [item.key, item]));
    const byService = new Map<string, any>((report.byService ?? []).map((item: any) => [item.key, item]));

    for (const row of rows) {
      const periodKey = this.operationReportPeriodKey(row.submittedAt, groupBy);
      const userKey = row.assignedUserId || 'unassigned';
      const userLabel = row.assignedUserName || row.assignedUserId || 'Chưa gán user';
      const touchedMetrics = [
        report.summary,
        this.ensureOperationMetric(byPeriod, periodKey, periodKey),
        this.ensureOperationMetric(byUser, userKey, userLabel),
        this.ensureOperationMetric(byService, row.serviceKey, row.serviceLabel),
      ];
      this.applyMiniAppOperationMetric(report.summary, row);
      this.applyMiniAppOperationMetric(touchedMetrics[1], row);
      this.applyMiniAppOperationMetric(touchedMetrics[2], row);
      this.applyMiniAppOperationMetric(touchedMetrics[3], row);
      for (const department of row.departments) {
        const departmentMetric = this.ensureOperationMetric(byDepartment, department, department);
        touchedMetrics.push(departmentMetric);
        this.applyMiniAppOperationMetric(departmentMetric, row);
      }
      this.applyMiniAppOperationTiming(touchedMetrics, row);
    }

    return {
      ...report,
      summary: this.finalizeOperationMetric(report.summary),
      byPeriod: Array.from(byPeriod.values()).map(item => this.finalizeOperationMetric(item)).sort((a, b) => String(a.key).localeCompare(String(b.key))),
      byDepartment: Array.from(byDepartment.values()).map(item => this.finalizeOperationMetric(item)).sort((a, b) => b.total - a.total),
      byUser: Array.from(byUser.values()).map(item => this.finalizeOperationMetric(item)).sort((a, b) => b.total - a.total),
      byService: Array.from(byService.values()).map(item => this.finalizeOperationMetric(item)).sort((a, b) => b.total - a.total),
    };
  }

  private ensureOperationMetric(map: Map<string, any>, key: string, label: string) {
    const current = map.get(key);
    if (current) return current;
    const metric = {
      key,
      label,
      total: 0,
      submitted: 0,
      assigned: 0,
      unassigned: 0,
      open: 0,
      acknowledged: 0,
      processing: 0,
      completed: 0,
      cancelled: 0,
      failed: 0,
      slaBreached: 0,
      openSlaWarning: 0,
      openSlaOverdue: 0,
      responseTotalMs: 0,
      responseCount: 0,
      completionTotalMs: 0,
      completionCount: 0,
    };
    map.set(key, metric);
    return metric;
  }

  private applyMiniAppOperationMetric(metric: any, row: any) {
    metric.total += 1;
    if (row.status === 'submitted') metric.submitted += 1;
    if (row.assignedUserId || row.assignedDepartmentKey) metric.assigned += 1;
    else metric.unassigned += 1;
    if (row.statusGroup !== 'ended') metric.open += 1;
    if (['accepted', 'acknowledged'].includes(row.status)) metric.acknowledged += 1;
    if (['inspected', 'processing', 'preparing', 'ready', 'served', 'delivered'].includes(row.status)) metric.processing += 1;
    if (row.status === 'completed') metric.completed += 1;
    if (row.status === 'cancelled') metric.cancelled += 1;
    if (row.status === 'failed') metric.failed += 1;
    const slaState = this.miniAppOperationSlaState(row);
    if (slaState === 'warning') metric.openSlaWarning += 1;
    if (slaState === 'overdue') {
      metric.openSlaOverdue += 1;
      metric.slaBreached += 1;
    }
  }

  private applyMiniAppOperationTiming(metrics: any[], row: any) {
    const submittedAt = new Date(row.submittedAt);
    const firstHandledAt = this.miniAppFirstHandledAt(row);
    if (firstHandledAt) {
      const responseMs = Math.max(0, firstHandledAt.getTime() - submittedAt.getTime());
      metrics.forEach(metric => {
        metric.responseTotalMs += responseMs;
        metric.responseCount += 1;
      });
    }
    if (row.statusGroup === 'ended') {
      const completionMs = Math.max(0, new Date(row.updatedAt).getTime() - submittedAt.getTime());
      metrics.forEach(metric => {
        metric.completionTotalMs += completionMs;
        metric.completionCount += 1;
      });
    }
  }

  private miniAppFirstHandledAt(row: any): Date | null {
    if (row.assignedAt) return new Date(row.assignedAt);
    if (row.status !== 'submitted') return new Date(row.updatedAt);
    return null;
  }

  private miniAppOperationSlaState(row: any): 'none' | 'ok' | 'warning' | 'overdue' {
    if (row.statusGroup === 'ended') return 'none';
    const dueAt = row.completionDueAt || row.responseDueAt;
    if (!dueAt) return 'none';
    const minutesLeft = Math.round((new Date(dueAt).getTime() - Date.now()) / 60000);
    if (minutesLeft < 0) return 'overdue';
    return minutesLeft <= 30 ? 'warning' : 'ok';
  }

  private finalizeOperationMetric(metric: any) {
    return {
      ...metric,
      completionRate: metric.total ? Math.round((metric.completed / metric.total) * 1000) / 10 : 0,
      cancelRate: metric.total ? Math.round((metric.cancelled / metric.total) * 1000) / 10 : 0,
      failureRate: metric.total ? Math.round((metric.failed / metric.total) * 1000) / 10 : 0,
      avgFirstResponseMinutes: metric.responseCount ? Math.round(metric.responseTotalMs / metric.responseCount / 60000) : 0,
      avgCompletionMinutes: metric.completionCount ? Math.round(metric.completionTotalMs / metric.completionCount / 60000) : 0,
    };
  }

  private operationReportPeriodKey(date: Date, groupBy: 'day' | 'month' | 'quarter') {
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    if (groupBy === 'month') return `${year}-${String(month).padStart(2, '0')}`;
    if (groupBy === 'quarter') return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
    return date.toISOString().slice(0, 10);
  }

  private catalogDepartments(catalog: any, fallback: string) {
    const departments = [catalog?.departmentKey, ...(catalog?.departmentKeys ?? [])].filter(Boolean);
    return departments.length ? departments : [fallback];
  }

  private pickCatalogName(value: any, fallback: string) {
    if (!value) return fallback;
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? fallback;
  }

  @Patch('hotels/:slug/service-submissions/:id/status')
  @RequirePermissions('service:status:update')
  @ApiOperation({ summary: 'Cập nhật trạng thái submission dịch vụ' })
  async updateServiceSubmissionStatus(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body() dto: UpdateServiceSubmissionStatusDto,
    @Request() req: any,
  ) {
    const submission = await this.hotel.updateServiceSubmissionStatus(slug, id, dto.status as any, dto.note, buildAuditActor(req.user));
    this.notifications.notifyServiceSubmissionEvent({
      eventType: `service.status.${dto.status}`,
      submission,
      service: submission.service,
      status: dto.status as any,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return submission;
  }

  @Patch('hotels/:slug/service-submissions/:id/assignment')
  @RequirePermissions('service:assign')
  @ApiOperation({ summary: 'Assign service submission to user or department' })
  assignServiceSubmission(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body() dto: AssignServiceSubmissionDto,
    @Request() req: any,
  ) {
    return this.hotel.assignServiceSubmission(slug, id, dto, buildAuditActor(req.user));
  }

  @Post('hotels/:slug/service-submissions/bulk-assign')
  @RequirePermissions('service:assign')
  @ApiOperation({ summary: 'Bulk assign service submissions to user or department' })
  bulkAssignServiceSubmissions(
    @Param('slug') slug: string,
    @Body() dto: BulkAssignServiceSubmissionDto,
    @Request() req: any,
  ) {
    return this.hotel.bulkAssignServiceSubmissions(slug, dto.submissionIds, dto, buildAuditActor(req.user));
  }

  @Get('hotels/:slug/staff-availability')
  @RequirePermissions('staff_availability:read')
  @ApiOperation({ summary: 'List staff availability for supervisor' })
  listStaffAvailability(
    @Param('slug') slug: string,
    @Query('department') department: string | undefined,
  ) {
    return this.availability.listHotelAvailability(slug, department);
  }

  @Get('hotels/:slug/staff-workload')
  @RequirePermissions('staff_availability:read')
  @ApiOperation({ summary: 'List staff workload and assignment recommendations' })
  listStaffWorkload(
    @Param('slug') slug: string,
    @Query('department') department: string | undefined,
  ) {
    return this.availability.listHotelWorkload(slug, department);
  }

  @Patch('hotels/:slug/staff-availability/:userId/status')
  @RequirePermissions('staff_availability:manage')
  @ApiOperation({ summary: 'Supervisor update staff availability status' })
  updateStaffAvailabilityStatus(
    @Param('slug') slug: string,
    @Param('userId') userId: string,
    @Body() body: { department?: string; status?: any; overrideOnTime?: string; overrideOffTime?: string; startsAt?: string; expiresAt?: string; reason?: string; metadata?: Record<string, any> },
    @Request() req: any,
  ) {
    return this.availability.updateStatus({
      hotelId: slug,
      userId,
      departmentKey: body.department || 'all',
      status: body.status,
      overrideOnTime: body.overrideOnTime,
      overrideOffTime: body.overrideOffTime,
      startsAt: body.startsAt,
      expiresAt: body.expiresAt,
      reason: body.reason,
      metadata: body.metadata,
    }, buildAuditActor(req.user));
  }

  @Patch('hotels/:slug/staff-availability/:userId/offwork-requests/:requestId')
  @RequirePermissions('staff_handover:approve')
  @ApiOperation({ summary: 'Approve or reject staff offwork request' })
  decideStaffOffworkRequest(
    @Param('slug') slug: string,
    @Param('userId') userId: string,
    @Param('requestId') requestId: string,
    @Body() body: { department?: string; decision?: 'approved' | 'rejected'; managerNote?: string },
    @Request() req: any,
  ) {
    return this.availability.decideOffworkRequest({
      hotelId: slug,
      userId,
      departmentKey: body.department || 'all',
      requestId,
      decision: body.decision === 'rejected' ? 'rejected' : 'approved',
      managerNote: body.managerNote,
    }, buildAuditActor(req.user));
  }

  @Patch('hotels/:slug/staff-availability/:userId/settings')
  @RequirePermissions('staff_availability:manage')
  @ApiOperation({ summary: 'Supervisor update staff default availability schedule' })
  updateStaffAvailabilitySettings(
    @Param('slug') slug: string,
    @Param('userId') userId: string,
    @Body() body: { department?: string; defaultOnTime?: string; defaultOffTime?: string; workDays?: number[]; timezone?: string; offSoonMinutes?: number; autoStatusEnabled?: boolean; metadata?: Record<string, any> },
    @Request() req: any,
  ) {
    return this.availability.updateSetting({
      hotelId: slug,
      userId,
      departmentKey: body.department || 'all',
      defaultOnTime: body.defaultOnTime,
      defaultOffTime: body.defaultOffTime,
      workDays: body.workDays,
      timezone: body.timezone,
      offSoonMinutes: body.offSoonMinutes,
      autoStatusEnabled: body.autoStatusEnabled,
      metadata: body.metadata,
    }, buildAuditActor(req.user));
  }

  @Delete('hotels/:slug')
  @RequirePermissions('hotel:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deactivate hotel' })
  deactivateHotel(@Param('slug') slug: string) {
    throw new ForbiddenException('Hotel CRUD is managed by Platform App');
  }

  // â”€â”€ API Keys â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Get('hotels/:slug/api-keys')
  @RequirePermissions('api_key:manage')
  @ApiOperation({ summary: 'Danh sách API keys' })
  listApiKeys(@Param('slug') slug: string) { return this.hotel.listApiKeys(slug); }

  @Post('hotels/:slug/api-keys')
  @RequirePermissions('api_key:manage')
  @ApiOperation({ summary: 'Tạo API key mới' })
  createApiKey(@Param('slug') slug: string, @Body() dto: CreateApiKeyDto) {
    return this.hotel.createApiKey(slug, dto.label, (dto.type as any) ?? 'tablet', dto.scopes, dto.department as any, dto.context);
  }

  @Put('api-keys/:id')
  @RequirePermissions('api_key:manage')
  @ApiOperation({ summary: 'Cập nhật API key' })
  updateApiKey(@Param('id') id: string, @Body() dto: UpdateApiKeyDto) {
    return this.hotel.updateApiKey(id, {
      label: dto.label,
      type: dto.type as any,
      scopes: dto.scopes,
      department: dto.department as any,
      context: dto.context,
    });
  }

  @Delete('api-keys/:id')
  @RequirePermissions('api_key:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Thu hồi API key' })
  revokeApiKey(@Param('id') id: string) { return this.hotel.revokeApiKey(id); }

  // â”€â”€ Analytics â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Get('hotels/:slug/stats')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Thống kê' })
  getStats(
    @Param('slug') slug: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.getStats({
      hotelId:  slug,
      fromDate: from ? new Date(from) : undefined,
      toDate:   to   ? new Date(to)   : undefined,
    });
  }

  @Get('hotels/:slug/conversations')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Lịch sử hội thoại với filter đầy đủ' })
  getConversations(
    @Param('slug') slug: string,
    @Query('page')      page?: string,
    @Query('limit')     limit?: string,
    @Query('lang')      lang?: string,
    @Query('from')      from?: string,
    @Query('to')        to?: string,
    @Query('search')    search?: string,
    @Query('ragHit')    ragHit?: string,
    @Query('hadError')  hadError?: string,
    @Query('sessionId') sessionId?: string,
  ) {
    return this.analytics.getConversations(
      {
        hotelId:   slug,
        fromDate:  from      ? new Date(from)           : undefined,
        toDate:    to        ? new Date(to)             : undefined,
        lang:      lang      || undefined,
        search:    search    || undefined,
        sessionId: sessionId || undefined,
        ragHit:    ragHit    !== undefined ? ragHit === 'true'   : undefined,
        hadError:  hadError  !== undefined ? hadError === 'true' : undefined,
      },
      Number(page  ?? 1),
      Number(limit ?? 20),
    );
  }

  @Get('hotels/:slug/errors')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Lỗi gần đây' })
  getErrors(@Param('slug') slug: string) {
    return this.analytics.getRecentErrors(slug);
  }

  @Get('hotels/:slug/lifecycle')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Danh sách session lifecycle' })
  getLifecycle(
    @Param('slug') slug: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.analytics.listLifecycle(slug, Number(page ?? 1), Number(limit ?? 20));
  }

  @Get('hotels/:slug/surveys')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Danh sách survey hài lòng' })
  getSurveys(
    @Param('slug') slug: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.analytics.listSurveys(slug, Number(page ?? 1), Number(limit ?? 20));
  }

  @Post('hotels/:slug/sessions/:sessionId/survey')
  @RequirePermissions('analytics:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Gửi survey hài lòng cho một session' })
  submitSurvey(
    @Param('slug') slug: string,
    @Param('sessionId') sessionId: string,
    @Body() dto: SubmitSurveyDto,
  ) {
    return this.analytics.submitSurvey(slug, sessionId, dto.score ?? 0, dto.label, dto.comment);
  }

  @Post('hotels/:slug/sessions/:sessionId/replay-test')
  @RequirePermissions('analytics:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Dry-run replay lifecycle không ghi log thật' })
  async replayLifecycleTest(
    @Param('slug') slug: string,
    @Param('sessionId') sessionId: string,
  ) {
    const rows = await this.analytics.getConversations({ hotelId: slug, sessionId }, 1, 200);
    const turns = (rows.items ?? [])
      .filter(item => item.userText && !item.meta?.eventType)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    const results = [];

    for (let index = 0; index < turns.length; index += 1) {
      const turn = turns[index];
      const startedAt = Date.now();
      const replay = await this.orchestrator.handleVoiceChatDryRun({
        hotelId: slug,
        sessionId: `dry-run-${sessionId}`,
        text: turn.userText,
        preferredLang: turn.lang as any,
      }, history);
      const oldBotText = turn.botText ?? '';
      results.push({
        index,
        conversationId: turn.id,
        createdAt: turn.createdAt,
        userText: turn.userText,
        oldBotText,
        newBotText: replay.text,
        changed: oldBotText.trim() !== replay.text.trim(),
        oldMeta: {
          ragHit: turn.ragHit,
          ragChunks: turn.ragChunks,
          hadError: turn.hadError,
          llmProvider: turn.llmProvider,
          totalDurationMs: turn.totalDurationMs,
        },
        newMeta: replay.meta,
        durationMs: Date.now() - startedAt,
      });
      history.push({ role: 'user', content: turn.userText ?? '' });
      history.push({ role: 'assistant', content: replay.text });
    }

    return {
      success: true,
      dryRun: true,
      hotelId: slug,
      sessionId,
      turns: results.length,
      results,
    };
  }

  @Get('routing-tests/analyze')
  @RequirePermissions('scenario:read')
  @ApiOperation({ summary: 'Phân tích cảnh báo routing/trigger theo hotel' })
  analyzeRouting(@Query('hotelSlug') hotelSlug: string) {
    return this.routingTests.analyzeHotel(hotelSlug);
  }

  @Post('routing-tests/dry-run')
  @RequirePermissions('scenario:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Dry-run route câu hỏi không ghi conversation thật' })
  dryRunRouting(@Body() dto: RoutingDryRunDto) {
    return this.routingTests.dryRun(dto.hotelSlug, dto.text, dto.lang ?? 'vi');
  }

  @Get('hotels/:slug/bot-test-cases')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Danh sách bot quality test cases' })
  listBotTestCases(
    @Param('slug') slug: string,
    @Query('enabled') enabled: string | undefined,
    @Query('source') source: string | undefined,
    @Query('search') search: string | undefined,
    @Request() req: any,
  ) {
    this.assertHotelScope(slug, req.user);
    return this.botQuality.list(slug, { enabled, source, search });
  }

  @Post('hotels/:slug/bot-test-cases')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Tạo bot quality test case' })
  createBotTestCase(@Param('slug') slug: string, @Body() dto: BotTestCaseDto, @Request() req: any) {
    this.assertHotelScope(slug, req.user);
    return this.botQuality.create({ ...dto, hotelId: slug });
  }

  @Patch('hotels/:slug/bot-test-cases/:id')
  @RequirePermissions('analytics:read')
  @ApiOperation({ summary: 'Cập nhật bot quality test case' })
  updateBotTestCase(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body() dto: BotTestCaseDto,
    @Request() req: any,
  ) {
    this.assertHotelScope(slug, req.user);
    return this.botQuality.update(id, { ...dto, hotelId: slug });
  }

  @Delete('hotels/:slug/bot-test-cases/:id')
  @RequirePermissions('analytics:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa bot quality test case' })
  deleteBotTestCase(@Param('slug') slug: string, @Param('id') id: string, @Request() req: any) {
    this.assertHotelScope(slug, req.user);
    return this.botQuality.delete(id);
  }

  @Post('hotels/:slug/bot-test-cases/:id/run')
  @RequirePermissions('analytics:read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run một bot quality test case bằng dry-run' })
  runBotTestCase(@Param('slug') slug: string, @Param('id') id: string, @Request() req: any) {
    this.assertHotelScope(slug, req.user);
    return this.botQuality.run(slug, id);
  }

  // â”€â”€ Webhooks â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  @Get('hotels/:slug/webhooks')
  @RequirePermissions('webhook:read')
  @ApiOperation({ summary: 'Danh sách webhooks' })
  listWebhooks(@Param('slug') slug: string) { return this.webhook.list(slug); }

  @Post('hotels/:slug/webhooks')
  @RequirePermissions('webhook:manage')
  @ApiOperation({ summary: 'Tạo webhook' })
  createWebhook(@Param('slug') slug: string, @Body() dto: CreateWebhookDto) {
    return this.webhook.create(slug, dto.url, dto.events);
  }

  @Delete('webhooks/:id')
  @RequirePermissions('webhook:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa webhook' })
  deleteWebhook(@Param('id') id: string, @Request() req: any) {
    return this.webhook.delete(id, req.user.hotelId);
  }

  @Post('webhooks/:id/rotate-secret')
  @RequirePermissions('webhook:manage')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate webhook secret' })
  rotateSecret(@Param('id') id: string) { return this.webhook.rotateSecret(id); }

  @Get('webhooks/:id/deliveries')
  @RequirePermissions('webhook:read')
  @ApiOperation({ summary: 'Delivery history' })
  getDeliveries(@Param('id') id: string) { return this.webhook.getDeliveries(id); }

  private filterHotelsForActor(hotels: any[], actor: any) {
    if (this.isPlatformActor(actor)) return hotels;
    const hotelIds = new Set(actor?.hotelIds ?? []);
    return hotels.filter(hotel => hotelIds.has(hotel.slug));
  }

  private assertHotelScope(slug: string, actor: any) {
    if (this.isPlatformActor(actor)) return;
    if (!actor?.hotelIds?.includes(slug)) throw new ForbiddenException('Hotel is outside actor scope');
  }

  private isPlatformActor(actor: any) {
    return actor?.type === 'env_admin' || actor?.role === 'admin' || actor?.hotelIds?.includes('*');
  }
}

