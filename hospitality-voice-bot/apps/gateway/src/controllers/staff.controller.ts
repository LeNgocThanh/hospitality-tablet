import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request, Sse, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { HotelService } from '@app/hotel';
import { AnalyticsService, ConversationRealtimeService } from '@app/analytics';
import { RestaurantService } from '@app/restaurant';
import { VietqrService } from '@app/vietqr';
import { diningSessionVietqr } from './dining-session-vietqr';
import { FoodOrderPaymentMethod, FoodOrderPaymentStatus, FoodOrderStatus } from '@app/restaurant/entities/food-order.entity';
import { LAUNDRY_MANUAL_STATUSES, LaundryOrderStatus, LaundryService } from '@app/laundry';
import { TransportRequestStatus, TransportService } from '@app/transport';
import { MaintenanceService, MaintenanceTicketStatus, MaintenanceWorkStage } from '@app/maintenance';
import { LostFoundCaseStatus, LostFoundService } from '@app/lost-found';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActor, buildAuditActorLabel } from '../admin/audit-actor';
import { NotificationsService } from '../notifications/notifications.service';
import { StaffAvailabilityService } from '../staff-availability/staff-availability.service';
import { StaffAttendanceService } from '../staff-attendance/staff-attendance.service';
import {
  miniAppAdapterByAppKey,
  miniAppCatalogByAppKey,
  miniAppToStaffInboxItem,
} from '../mini-apps/mini-app-adapters';

type StatusGroup = 'active' | 'ended' | 'all';
const MAINTENANCE_STATUSES: MaintenanceTicketStatus[] = ['submitted', 'triaged', 'inspection_started', 'inspected', 'approval_required', 'approved', 'rejected', 'accepted', 'inspecting', 'repair_started', 'waiting_parts', 'fixing', 'repaired', 'verification_required', 'resolved', 'verified', 'completed', 'cancelled', 'cannot_access_room', 'duplicate', 'external_vendor_required', 'on_hold'];
const CONVERSATION_ASSIST_PERMISSION = 'conversation:assist';


/** Nhãn thanh toán laundry (tính từ sổ giao dịch, đợt 2b). */
const LAUNDRY_PAYMENT_SUMMARY: Record<string, string> = {
  unpaid: 'Chưa thanh toán',
  partial: 'Trả một phần',
  paid: 'Đã thanh toán',
  room_charged: 'Ghi vào phòng',
  refund_due: 'Cần hoàn tiền',
  refunded: 'Đã hoàn tiền',
  voided: 'Không thu',
};
@ApiTags('Staff')
@Controller('v1/staff')
export class StaffController {
  constructor(
    private readonly hotels: HotelService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly transport: TransportService,
    private readonly maintenance: MaintenanceService,
    private readonly lostFound: LostFoundService,
    private readonly notifications: NotificationsService,
    private readonly availability: StaffAvailabilityService,
    private readonly attendance: StaffAttendanceService,
    private readonly analytics: AnalyticsService,
    private readonly conversationRealtime: ConversationRealtimeService,
    private readonly vietqr: VietqrService,
  ) {}

  @Get('me/inbox')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Staff inbox by logged-in user departments' })
  async myInbox(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('department') department: string | undefined,
    @Query('statusGroup') statusGroup: StatusGroup | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, ['service:read', 'miniapp:food_order:read', 'miniapp:laundry:read', 'miniapp:transport:read', 'miniapp:maintenance:read', 'miniapp:lost_found:read']);
    const context = this.resolveUserStaffContext(req.user, hotelSlug, department);
    const resolvedStatusGroup = this.normalizeStatusGroup(statusGroup);
    const resolvedLimit = Math.min(100, Math.max(1, Number(limit ?? 50)));

    const [serviceRows, orders, laundryOrders, transportRequests, maintenanceTickets, lostFoundCases] = await Promise.all([
      this.hasPermission(req.user, 'service:read')
        ? this.listServicesForDepartments(context.hotelId, context.selectedDepartments, resolvedStatusGroup, resolvedLimit)
        : Promise.resolve([]),
      this.hasPermission(req.user, 'miniapp:food_order:read') && this.canSeeRestaurant(context.selectedDepartments)
        ? this.restaurant.listStaffOrdersInbox(context.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasPermission(req.user, 'miniapp:laundry:read') && this.canSeeLaundry(context.selectedDepartments)
        ? this.laundry.listStaffOrdersInbox(context.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasPermission(req.user, 'miniapp:transport:read') && this.canSeeTransport(context.selectedDepartments)
        ? this.transport.listStaffRequestsInbox(context.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasPermission(req.user, 'miniapp:maintenance:read') && this.canSeeMaintenance(context.selectedDepartments)
        ? this.maintenance.listStaffTicketsInbox(context.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasPermission(req.user, 'miniapp:lost_found:read') && this.canSeeLostFound(context.selectedDepartments)
        ? this.listLostFoundForDepartments(context.hotelId, context.selectedDepartments, resolvedStatusGroup, resolvedLimit)
        : Promise.resolve([]),
    ]);
    const services = await this.withHandoverAlerts(context.hotelId, serviceRows, req.user);
    const miniAppCatalogs = await this.hotels.listMiniAppCatalogs();

    return this.buildInboxResponse({
      hotelId: context.hotelId,
      actor: {
        ...buildAuditActor(req.user),
        departments: context.allowedDepartments,
      },
      filters: {
        department: context.requestedDepartment,
        departments: context.selectedDepartments,
        allowedDepartments: context.allowedDepartments,
        statusGroup: resolvedStatusGroup,
        limit: resolvedLimit,
      },
      services,
      orders,
      laundryOrders,
      transportRequests,
      maintenanceTickets,
      lostFoundCases,
      miniAppCatalogs,
    });
  }

  @Get('me/status-catalogs')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Read status catalogs for staff UI' })
  async myStatusCatalogs(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('domain') domain: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, ['service:read', 'miniapp:food_order:read', 'miniapp:laundry:read', 'miniapp:transport:read', 'miniapp:maintenance:read', 'miniapp:lost_found:read']);
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    const rows = await this.hotels.listStatusCatalogs(domain);
    const updatedRows = rows
      .map(item => item.updatedAt?.toISOString?.() ?? '')
      .sort();
    const updatedAt = updatedRows[updatedRows.length - 1] || null;
    return {
      hotelId,
      domain: domain || null,
      updatedAt,
      items: rows,
    };
  }

  @Get('me/mini-app-catalogs')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Read mini app catalogs for staff UI' })
  async myMiniAppCatalogs(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    const rows = await this.hotels.listMiniAppCatalogs();
    return {
      hotelId,
      items: rows.filter(app => app.enabled !== false && this.canReadMiniApp(req.user, app.appKey)),
    };
  }

  @Get('me/conversations/handoff')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Staff list conversations that need human support' })
  async listHandoffConversations(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('page') page: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    return this.analytics.listHandoffSessions(hotelId, Number(page ?? 1), Number(limit ?? 20));
  }

  @Get('me/conversations')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Staff list recent tablet conversation sessions' })
  async listRecentConversations(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('page') page: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    return this.analytics.listRecentSessions(hotelId, Number(page ?? 1), Number(limit ?? 30));
  }

  @Get('me/conversations/:sessionId/messages')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Staff read messages in one guest conversation session' })
  async readConversationMessages(
    @Param('sessionId') sessionId: string,
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    await this.assertLiveConversation(hotelId, sessionId);
    return this.analytics.getConversations(
      { hotelId, sessionId },
      1,
      Math.min(200, Math.max(1, Number(limit ?? 100))),
    );
  }

  @Sse('me/conversations/stream')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @ApiOperation({ summary: 'Staff SSE stream conversation events theo khách sạn/session live' })
  async streamConversations(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('sessionId') sessionId: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    if (sessionId) await this.assertLiveConversation(hotelId, sessionId);
    return this.conversationRealtime.stream(hotelId, sessionId);
  }

  @Patch('me/conversations/:sessionId/drafts/:draftId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff approve, edit, or reject an AI draft message' })
  async decideAiDraft(
    @Param('sessionId') sessionId: string,
    @Param('draftId') draftId: string,
    @Body() body: { hotelSlug?: string; decision: 'approved' | 'edited' | 'rejected'; text?: string; lang?: string },
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    await this.assertLiveConversation(hotelId, sessionId);
    const actor = buildAuditActor(req.user);
    const currentDraft = await this.analytics.getConversationById(hotelId, draftId);
    if (!currentDraft || currentDraft.sessionId !== sessionId || currentDraft.meta?.senderType !== 'ai_draft') {
      throw new BadRequestException('AI_DRAFT_NOT_FOUND');
    }
    const draft = await this.analytics.updateConversationMeta(hotelId, draftId, {
      draftStatus: body.decision,
      draftReviewedAt: new Date().toISOString(),
      draftReviewedBy: actor,
    });
    if (body.decision === 'rejected') return { success: true, draft };
    const text = (body.text?.trim() || currentDraft.botText || '').trim();
    if (!text) throw new BadRequestException('text is required');
    await this.analytics.markActive(hotelId, sessionId, {
      lang: body.lang ?? draft.lang ?? 'vi',
      humanAssisted: true,
      lastStaffUserId: actor.userId,
      lastStaffUserName: actor.displayName ?? actor.username ?? actor.email,
    });
    await this.analytics.logConversationEvent({
      hotelId,
      sessionId,
      lang: body.lang ?? draft.lang ?? 'vi',
      botText: text,
      senderType: 'staff',
      botMode: 'ai_draft_approved',
      staffUserId: actor.userId,
      staffUserName: actor.displayName ?? actor.username ?? actor.email,
      meta: {
        source: 'staff_app',
        actor,
        draftId,
        draftDecision: body.decision,
      },
    });
    return { success: true, draft, message: { text, senderType: 'staff' } };
  }

  @Patch('me/conversations/:sessionId/bot-mode')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff override bot operation mode for one guest conversation' })
  async updateConversationBotMode(
    @Param('sessionId') sessionId: string,
    @Body() body: { hotelSlug?: string; mode?: 'ai_full' | 'human_full' | 'hybrid_forms_auto' | 'ai_suggest_human_approve' | 'inherit'; note?: string },
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    await this.assertLiveConversation(hotelId, sessionId);
    const actor = buildAuditActor(req.user);
    const requestedMode = body.mode ?? 'inherit';
    const mode = requestedMode === 'inherit' ? null : requestedMode;
    if (mode && !['ai_full', 'human_full', 'hybrid_forms_auto', 'ai_suggest_human_approve'].includes(mode)) {
      throw new BadRequestException('INVALID_BOT_MODE');
    }
    const contextPatch = {
      botOperationModeOverride: mode,
      botOperationModeOverrideUpdatedAt: new Date().toISOString(),
      botOperationModeOverrideUpdatedBy: actor,
      botOperationModeOverrideNote: body.note ?? null,
    };
    const session = await this.analytics.updateSessionContext(hotelId, sessionId, contextPatch);
    await this.analytics.logConversationEvent({
      hotelId,
      sessionId,
      lang: session.lang ?? 'vi',
      botText: mode
        ? `Nhân viên đã chuyển chế độ hội thoại sang ${mode}.`
        : 'Nhân viên đã đưa hội thoại về chế độ mặc định của khách sạn.',
      senderType: 'system',
      botMode: mode ?? 'inherit',
      staffUserId: actor.userId,
      staffUserName: actor.displayName ?? actor.username ?? actor.email,
      meta: {
        eventType: 'conversation.bot_mode.updated',
        botOperationModeOverride: mode,
        actor,
        note: body.note ?? null,
      },
    });
    return { success: true, session };
  }

  @Post('me/conversations/:sessionId/messages')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff gửi tin nhắn trực tiếp vào lifecycle/conversation của khách' })
  async sendConversationMessage(
    @Param('sessionId') sessionId: string,
    @Body() body: { hotelSlug?: string; department?: string; text: string; lang?: string },
    @Request() req: any,
  ) {
    this.assertAnyPermission(req.user, [CONVERSATION_ASSIST_PERMISSION]);
    const text = body.text?.trim();
    if (!text) throw new BadRequestException('text is required');
    const context = this.resolveUserStaffContext(req.user, body.hotelSlug, body.department || 'all');
    await this.assertLiveConversation(context.hotelId, sessionId);
    const actor = buildAuditActor(req.user);
    await this.analytics.markActive(context.hotelId, sessionId, {
      lang: body.lang ?? 'vi',
      humanAssisted: true,
      lastStaffUserId: actor.userId,
      lastStaffUserName: actor.displayName ?? actor.username ?? actor.email,
      lastStaffDepartmentKey: context.requestedDepartment,
    });
    await this.analytics.logConversationEvent({
      hotelId: context.hotelId,
      sessionId,
      lang: body.lang ?? 'vi',
      botText: text,
      senderType: 'staff',
      botMode: 'human_reply',
      staffUserId: actor.userId,
      staffUserName: actor.displayName ?? actor.username ?? actor.email,
      staffDepartmentKey: context.requestedDepartment,
      meta: {
        source: 'staff_app',
        actor,
      },
    });
    return {
      success: true,
      sessionId,
      message: {
        text,
        senderType: 'staff',
        staffUserId: actor.userId,
        staffUserName: actor.displayName ?? actor.username ?? actor.email,
        staffDepartmentKey: context.requestedDepartment,
      },
    };
  }

  @Get('inbox')
  @ApiOperation({ summary: 'Staff inbox by API key department' })
  async inbox(
    @Query('department') department: string | undefined,
    @Query('statusGroup') statusGroup: StatusGroup | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    this.assertAnyScope(req.user, ['service:read', 'miniapp:food_order:read', 'order:read', 'miniapp:laundry:read', 'miniapp:transport:read', 'miniapp:maintenance:read', 'miniapp:lost_found:read']);
    const resolvedDepartment = department || req.user.department || 'all';
    const resolvedStatusGroup = this.normalizeStatusGroup(statusGroup);
    const resolvedLimit = Math.min(100, Math.max(1, Number(limit ?? 50)));

    const [services, orders, laundryOrders, transportRequests, maintenanceTickets, lostFoundCases] = await Promise.all([
      this.hasScope(req.user, 'service:read')
        ? this.hotels.listStaffServiceInbox(req.user.hotelId, {
          department: resolvedDepartment,
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasAnyScope(req.user, ['miniapp:food_order:read', 'order:read']) && ['restaurant', 'all', 'frontdesk'].includes(resolvedDepartment)
        ? this.restaurant.listStaffOrdersInbox(req.user.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasScope(req.user, 'miniapp:laundry:read') && ['housekeeping', 'all', 'frontdesk'].includes(resolvedDepartment)
        ? this.laundry.listStaffOrdersInbox(req.user.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasScope(req.user, 'miniapp:transport:read') && ['frontdesk', 'bell', 'concierge', 'all'].includes(resolvedDepartment)
        ? this.transport.listStaffRequestsInbox(req.user.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasScope(req.user, 'miniapp:maintenance:read') && ['maintenance', 'all', 'frontdesk'].includes(resolvedDepartment)
        ? this.maintenance.listStaffTicketsInbox(req.user.hotelId, {
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
      this.hasScope(req.user, 'miniapp:lost_found:read') && ['frontdesk', 'housekeeping', 'all'].includes(resolvedDepartment)
        ? this.lostFound.listStaffCasesInbox(req.user.hotelId, {
          department: resolvedDepartment,
          statusGroup: resolvedStatusGroup,
          limit: resolvedLimit,
        })
        : Promise.resolve([]),
    ]);
    const miniAppCatalogs = await this.hotels.listMiniAppCatalogs();

    return this.buildInboxResponse({
      hotelId: req.user.hotelId,
      actor: {
        apiKeyId: req.user.keyId,
        apiKeyLabel: req.user.keyLabel,
        apiKeyType: req.user.keyType,
        department: req.user.department,
      },
      filters: { department: resolvedDepartment, statusGroup: resolvedStatusGroup, limit: resolvedLimit },
      services,
      orders,
      laundryOrders,
      transportRequests,
      maintenanceTickets,
      lostFoundCases,
      miniAppCatalogs,
    });
  }

  @Get('me/availability')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @ApiOperation({ summary: 'Logged-in staff availability' })
  availabilityMe(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('department') department: string | undefined,
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, hotelSlug, department || 'all');
    return this.availability.getAvailability({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
    });
  }

  @Get('me/attendance/today')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @ApiOperation({ summary: 'Logged-in staff attendance today' })
  myAttendanceToday(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('department') department: string | undefined,
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, hotelSlug, department || 'all');
    return this.attendance.today({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
    });
  }

  @Get('me/attendance/history')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @ApiOperation({ summary: 'Logged-in staff attendance history' })
  myAttendanceHistory(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('department') department: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('days') days: string | undefined,
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, hotelSlug, department || 'all');
    return this.attendance.history({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      limit: Number(limit ?? 30),
      days: Number(days ?? 14),
    });
  }

  @Post('me/attendance/check-in')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Logged-in staff check in with GPS and optional photo' })
  async checkInAttendance(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { hotelSlug?: string; department?: string; latitude?: string; longitude?: string; accuracyMeters?: string; note?: string },
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, body.hotelSlug, body.department || 'all');
    const photo = file ? await this.uploadAttendancePhoto(file, context.hotelId) : undefined;
    return this.attendance.check({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      type: 'check_in',
      latitude: Number(body.latitude),
      longitude: Number(body.longitude),
      accuracyMeters: Number(body.accuracyMeters ?? 0),
      note: body.note,
      photo,
      actor: buildAuditActor(req.user),
    });
  }

  @Post('me/attendance/check-out')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Logged-in staff check out with GPS and optional photo' })
  async checkOutAttendance(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { hotelSlug?: string; department?: string; latitude?: string; longitude?: string; accuracyMeters?: string; note?: string },
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, body.hotelSlug, body.department || 'all');
    const photo = file ? await this.uploadAttendancePhoto(file, context.hotelId) : undefined;
    return this.attendance.check({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      type: 'check_out',
      latitude: Number(body.latitude),
      longitude: Number(body.longitude),
      accuracyMeters: Number(body.accuracyMeters ?? 0),
      note: body.note,
      photo,
      actor: buildAuditActor(req.user),
    });
  }

  @Patch('me/availability/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update temporary availability status' })
  updateMyAvailabilityStatus(
    @Body() body: { hotelSlug?: string; department?: string; status?: any; overrideOnTime?: string; overrideOffTime?: string; startsAt?: string; expiresAt?: string; reason?: string; metadata?: Record<string, any> },
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, body.hotelSlug, body.department || 'all');
    return this.availability.updateStatus({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      status: body.status,
      overrideOnTime: body.overrideOnTime,
      overrideOffTime: body.overrideOffTime,
      startsAt: body.startsAt,
      expiresAt: body.expiresAt,
      reason: body.reason,
      metadata: body.metadata,
      requireApprovalForOffwork: true,
    }, buildAuditActor(req.user));
  }

  @Patch('me/availability/offwork-requests/:requestId/cancel')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff cancel pending offwork request' })
  cancelMyOffworkRequest(
    @Param('requestId') requestId: string,
    @Body() body: { hotelSlug?: string; department?: string; reason?: string },
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, body.hotelSlug, body.department || 'all');
    return this.availability.cancelOffworkRequest({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      requestId,
      reason: body.reason,
    }, buildAuditActor(req.user));
  }

  @Patch('me/availability/settings')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update default availability schedule' })
  updateMyAvailabilitySettings(
    @Body() body: { hotelSlug?: string; department?: string; defaultOnTime?: string; defaultOffTime?: string; workDays?: number[]; timezone?: string; offSoonMinutes?: number; autoStatusEnabled?: boolean; metadata?: Record<string, any> },
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, body.hotelSlug, body.department || 'all');
    return this.availability.updateSetting({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      defaultOnTime: body.defaultOnTime,
      defaultOffTime: body.defaultOffTime,
      workDays: body.workDays,
      timezone: body.timezone,
      offSoonMinutes: body.offSoonMinutes,
      autoStatusEnabled: body.autoStatusEnabled,
      metadata: body.metadata,
    }, buildAuditActor(req.user));
  }

  @Get('me/availability/events')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_availability:update_self')
  @ApiOperation({ summary: 'Logged-in staff availability events' })
  myAvailabilityEvents(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Query('department') department: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    const context = this.resolveUserStaffContext(req.user, hotelSlug, department || 'all');
    return this.availability.listEvents({
      hotelId: context.hotelId,
      userId: req.user.userId ?? req.user.sub,
      departmentKey: context.requestedDepartment,
      limit: Number(limit ?? 30),
    });
  }

  @Patch('me/service-submissions/:id/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('service:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update service submission status' })
  async updateMyServiceStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; status: string; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const status = body.status as any;
    if (!['submitted', 'acknowledged', 'processing', 'completed', 'cancelled', 'sent', 'failed'].includes(status)) {
      throw new BadRequestException('Invalid service status');
    }
    const submission = await this.hotels.updateServiceSubmissionStatus(hotelId, id, status, body.note, buildAuditActor(req.user));
    this.notifications.notifyServiceSubmissionEvent({
      eventType: `service.status.${status}`,
      submission,
      service: submission.service,
      status,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return { success: true, submission };
  }

  @Patch('me/service-submissions/:id/assignment')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('service:assign')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff assign service submission' })
  async assignMyServiceSubmission(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const submission = await this.hotels.assignServiceSubmission(hotelId, id, body, buildAuditActor(req.user));
    return { success: true, submission };
  }

  @Patch('me/service-submissions/:id/handover')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('staff_handover:request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff handover service submission' })
  async handoverMyServiceSubmission(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; target?: 'next_shift' | 'department_pool' | 'general_pool'; assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const submission = await this.hotels.handoverServiceSubmission(hotelId, id, body, buildAuditActor(req.user));
    this.notifications.notifyServiceSubmissionEvent({
      eventType: 'service.handover.requested',
      submission,
      service: submission.service,
      status: submission.status,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return { success: true, submission };
  }

  @Patch('me/food-orders/:id/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update food order status' })
  async updateMyFoodOrderStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; status: FoodOrderStatus; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    if (!['submitted', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'].includes(body.status)) {
      throw new BadRequestException('Invalid food order status');
    }
    const actor = buildAuditActor(req.user);
    const order = await this.restaurant.updateOrderStatus(hotelId, id, body.status, body.note, buildAuditActorLabel(req.user), body.status === 'accepted' ? this.assigneeMetadata(actor) : undefined);
    this.notifications.notifyFoodOrderEvent({
      eventType: `food_order.status.${body.status}`,
      order,
      status: body.status,
      actor,
    }).catch(() => {});
    return { success: true, order };
  }

  @Get('me/restaurant/tables')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:read')
  @ApiOperation({ summary: 'Logged-in staff table board: bàn, bill đang mở, order chờ xác nhận' })
  async listMyRestaurantTables(@Query('hotelSlug') hotelSlug: string | undefined, @Request() req: any) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    return { hotelId, tables: await this.restaurant.listTableBoard(hotelId) };
  }

  @Post('me/restaurant/tables/:id/open')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff mở bàn: tạo/xác nhận bill bàn để order của khách vào thẳng bếp' })
  async openMyRestaurantTable(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body?.hotelSlug);
    const hotel = await this.hotels.findBySlug(hotelId).catch(() => null);
    const session = await this.restaurant.openTableSession(hotelId, id, {
      actor: buildAuditActorLabel(req.user),
      billing: hotel?.settings?.restaurant?.billing ?? null,
    });
    return { success: true, session };
  }

  @Get('me/restaurant/dining-sessions/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:read')
  @ApiOperation({ summary: 'Logged-in staff xem bill: order, món, phí phục vụ/VAT, các khoản đã thu, còn phải thu' })
  async getMyDiningSession(@Param('id') id: string, @Query('hotelSlug') hotelSlug: string | undefined, @Request() req: any) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    return this.restaurant.getDiningSession(hotelId, id);
  }

  @Get('me/restaurant/dining-sessions/:id/vietqr')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:read')
  @ApiOperation({ summary: 'Logged-in staff lấy VietQR số còn phải trả của bill để khách quét; tiền về thì webhook tự ghi vào bill' })
  async getMyDiningSessionVietqr(@Param('id') id: string, @Query('hotelSlug') hotelSlug: string | undefined, @Request() req: any) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    const [hotel, session] = await Promise.all([
      this.hotels.findBySlug(hotelId),
      this.restaurant.getDiningSession(hotelId, id),
    ]);
    return diningSessionVietqr(this.vietqr, hotel, session);
  }

  @Post('me/restaurant/dining-sessions/:id/payments')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:payment:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff thu tiền tại bàn (tiền mặt, thẻ, chuyển khoản đã kiểm tra, khác)' })
  async recordMyDiningPayment(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; amount?: number | string; method?: string; reference?: string; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body?.hotelSlug);
    // Ghi nợ phòng (room_charge) chờ module PMS; QR do webhook ghi tự động, không nhập tay ở đây.
    if (!['cash', 'card', 'bank_transfer', 'other'].includes(String(body?.method))) {
      throw new BadRequestException('PAYMENT_METHOD_NOT_ALLOWED');
    }
    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
    const actor = buildAuditActorLabel(req.user);
    await this.restaurant.recordDiningPayment(hotelId, id, {
      amount,
      method: body.method as any,
      reference: body.reference?.trim() || undefined,
      note: body.note?.trim() || undefined,
      actor,
      // Thu tay vượt số còn phải trả gần như luôn là gõ nhầm (tiền thối tính ở app, không ghi vào bill).
      rejectOverBalance: true,
      metadata: { source: 'staff_app' },
    });
    const session = await this.restaurant.getDiningSession(hotelId, id);
    return { success: true, session };
  }

  @Post('me/restaurant/dining-sessions/:id/payments/:paymentId/void')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:payment:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff huỷ khoản thu nhập nhầm (ghi dòng âm, bắt buộc lý do, giữ lịch sử)' })
  async voidMyDiningPayment(
    @Param('id') id: string,
    @Param('paymentId') paymentId: string,
    @Body() body: { hotelSlug?: string; reason?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body?.hotelSlug);
    const session = await this.restaurant.refundDiningPayment(hotelId, id, {
      voidPaymentId: paymentId,
      reason: body?.reason,
      actor: buildAuditActorLabel(req.user),
    });
    return { success: true, session };
  }

  @Post('me/restaurant/dining-sessions/:id/close')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff đóng bàn: hoàn tất bill đã thu đủ (order chờ xác nhận còn lại bị huỷ)' })
  async closeMyDiningSession(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; note?: string },
    @Request() req: any,
  ) {
    // Phục vụ (đổi trạng thái order) hoặc thu ngân (thu tiền) đều đóng được bàn đã thu đủ.
    this.assertAnyPermission(req.user, ['miniapp:food_order:status:update', 'miniapp:food_order:payment:update']);
    const hotelId = this.resolveUserHotel(req.user, body?.hotelSlug);
    const session = await this.restaurant.updateDiningSessionStatus(hotelId, id, 'completed', buildAuditActorLabel(req.user), body?.note);
    return { success: true, session };
  }

  @Patch('me/food-orders/:id/payment-status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:food_order:payment:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update food order payment status' })
  async updateMyFoodOrderPaymentStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; paymentStatus: FoodOrderPaymentStatus; paymentMethod?: FoodOrderPaymentMethod; paymentReference?: string; paymentNote?: string; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    if (!['unpaid', 'partially_paid', 'paid', 'refunded', 'voided'].includes(body.paymentStatus)) {
      throw new BadRequestException('Invalid food order payment status');
    }
    const order = await this.restaurant.updateOrderPaymentStatus(
      hotelId,
      id,
      body.paymentStatus,
      body.note,
      buildAuditActorLabel(req.user),
      {
        method: body.paymentMethod,
        reference: body.paymentReference,
        paymentNote: body.paymentNote,
      },
    );
    this.notifications.notifyFoodOrderEvent({
      eventType: `food_order.payment.${body.paymentStatus}`,
      order,
      paymentStatus: body.paymentStatus,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return { success: true, order };
  }

  @Patch('me/laundry-orders/:id/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:laundry:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update laundry order status' })
  async updateMyLaundryOrderStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; status: LaundryOrderStatus; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    if (!LAUNDRY_MANUAL_STATUSES.includes(body.status)) throw new BadRequestException('Invalid laundry order status');
    const actor = buildAuditActor(req.user);
    const result = await this.laundry.transitionOrderStatus(hotelId, id, body.status, {
      note: body.note,
      actor: buildAuditActorLabel(req.user),
      metadataPatch: body.status === 'accepted' ? this.assigneeMetadata(actor) : undefined,
    });
    this.notifyLaundryStatus(result, actor);
    return { success: true, order: result.order };
  }

  @Patch('me/transport-requests/:id/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:transport:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update transport request status' })
  async updateMyTransportRequestStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; status: TransportRequestStatus | 'accepted'; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const status = body.status === 'accepted' ? 'checking' : body.status;
    if (!['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected', 'guest_confirmed', 'partner_confirmed', 'scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'].includes(status)) {
      throw new BadRequestException('Invalid transport request status');
    }
    const actor = buildAuditActor(req.user);
    const request = await this.transport.updateRequestStatus(hotelId, id, status as TransportRequestStatus, body.note, buildAuditActorLabel(req.user), status === 'checking' ? this.assigneeMetadata(actor) : undefined);
    return { success: true, request };
  }

  @Get('me/transport/partners')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:transport:read')
  @ApiOperation({ summary: 'Logged-in staff list transport partners' })
  async listMyTransportPartners(
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    const partners = await this.transport.listPartners(hotelId);
    return { hotelId, partners: partners.filter(partner => partner.enabled !== false) };
  }

  @Patch('me/transport-requests/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:transport:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update transport dispatch and quote' })
  async updateMyTransportRequest(
    @Param('id') id: string,
    @Body() body: {
      hotelSlug?: string;
      partnerId?: string;
      driverName?: string;
      driverPhone?: string;
      vehiclePlate?: string;
      partnerPrice?: string;
      guestPrice?: string;
      internalNote?: string;
    },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const request = await this.transport.updateRequest(hotelId, id, {
      partnerId: body.partnerId || undefined,
      driverName: body.driverName,
      driverPhone: body.driverPhone,
      vehiclePlate: body.vehiclePlate,
      partnerPrice: body.partnerPrice,
      guestPrice: body.guestPrice,
      internalNote: body.internalNote,
    }, buildAuditActorLabel(req.user));
    return { success: true, request };
  }

  @Get('me/maintenance-tickets/:id')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:maintenance:read')
  @ApiOperation({ summary: 'Logged-in staff get maintenance ticket detail' })
  async getMyMaintenanceTicket(
    @Param('id') id: string,
    @Query('hotelSlug') hotelSlug: string | undefined,
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    return this.maintenance.getTicket(hotelId, id);
  }

  @Post('me/maintenance/media/upload')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:maintenance:status:update')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Logged-in staff upload maintenance evidence media' })
  async uploadMyMaintenanceMedia(
    @UploadedFile() file: Express.Multer.File,
    @Body('hotelSlug') hotelSlug: string | undefined,
    @Body('resourceType') resourceType: 'image' | 'video' | 'raw' | 'auto' | undefined,
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    if (!file) throw new BadRequestException('Missing file');
    const config = this.cloudinaryConfig('maintenance');
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : file.mimetype?.startsWith('video/') ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.cloudinaryPublicId(hotelId);
    const folder = config.folder;
    const signature = this.cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/${kind}/upload`, form, { headers: form.getHeaders() });
    return {
      type: kind === 'video' ? 'video' : 'image',
      url: res.data.secure_url,
      publicId: res.data.public_id,
      resourceType: res.data.resource_type,
      format: res.data.format,
      bytes: res.data.bytes,
      originalName: file.originalname,
    };
  }

  @Post('me/lost-found/media/upload')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:lost_found:status:update')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Logged-in staff upload Lost and Found evidence media' })
  async uploadMyLostFoundMedia(
    @UploadedFile() file: Express.Multer.File,
    @Body('hotelSlug') hotelSlug: string | undefined,
    @Body('resourceType') resourceType: 'image' | 'video' | 'raw' | 'auto' | undefined,
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    if (!file) throw new BadRequestException('Missing file');
    const config = this.cloudinaryConfig('lost_found');
    const kind = resourceType === 'video' ? 'video' : resourceType === 'raw' ? 'raw' : file.mimetype?.startsWith('video/') ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.cloudinaryPublicId(hotelId);
    const folder = config.folder;
    const signature = this.cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/${kind}/upload`, form, { headers: form.getHeaders() });
    return {
      type: kind === 'video' ? 'video' : 'image',
      url: res.data.secure_url,
      publicId: res.data.public_id,
      resourceType: res.data.resource_type,
      format: res.data.format,
      bytes: res.data.bytes,
      originalName: file.originalname,
    };
  }

  @Get('me/lost-found/storage-locations')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:lost_found:read')
  @ApiOperation({ summary: 'Logged-in staff list Lost and Found storage locations' })
  async listMyLostFoundStorageLocations(@Query('hotelSlug') hotelSlug: string | undefined, @Request() req: any) {
    const hotelId = this.resolveUserHotel(req.user, hotelSlug);
    return this.lostFound.listStorageLocations(hotelId);
  }

  @Patch('me/maintenance-tickets/:id/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:maintenance:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update maintenance ticket status' })
  async updateMyMaintenanceTicketStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; status: MaintenanceTicketStatus; note?: string },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    if (!MAINTENANCE_STATUSES.includes(body.status)) {
      throw new BadRequestException('Invalid maintenance ticket status');
    }
    const actor = buildAuditActor(req.user);
    const ticket = await this.maintenance.updateTicketStatus(hotelId, id, body.status, body.note, buildAuditActorLabel(req.user), body.status === 'accepted' ? this.assigneeMetadata(actor) : undefined);
    return { success: true, ticket };
  }

  @Patch('me/maintenance-tickets/:id/worklog')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:maintenance:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff add maintenance worklog' })
  async addMyMaintenanceTicketWorkLog(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; stage?: MaintenanceWorkStage; eventType?: string; note?: string; attachments?: Array<Record<string, any>>; materials?: Array<Record<string, any>>; laborItems?: Array<Record<string, any>>; cost?: Record<string, any>; approval?: Record<string, any>; checklist?: Record<string, any>; nextStatus?: MaintenanceTicketStatus; payload?: Record<string, any> },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const actor = buildAuditActor(req.user);
    const ticket = await this.maintenance.addWorkLog(hotelId, id, body, buildAuditActorLabel(req.user));
    return { success: true, ticket, actor };
  }

  @Patch('me/lost-found-cases/:id/status')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:lost_found:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff update Lost and Found case status' })
  async updateMyLostFoundStatus(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; status: string; note?: string; attachments?: Array<Record<string, any>> },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const item = await this.lostFound.updateCaseStatus(hotelId, id, body.status as LostFoundCaseStatus, body.note, buildAuditActorLabel(req.user), undefined, body.attachments);
    return { success: true, item };
  }

  @Post('me/lost-found-cases/:id/storage/store')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:lost_found:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff store Lost and Found item' })
  async storeMyLostFoundCase(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; storageLocationId: string; storageSlot?: string; note?: string; attachments?: Array<Record<string, any>> },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const item = await this.lostFound.storeCase(hotelId, id, {
      storageLocationId: body.storageLocationId,
      storageSlot: body.storageSlot,
      note: body.note,
      actorUserId: req.user?.sub ?? req.user?.id,
      actorName: buildAuditActorLabel(req.user),
      attachments: body.attachments,
    }, buildAuditActorLabel(req.user));
    return { success: true, item };
  }

  @Post('me/lost-found-cases/:id/storage/release')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:lost_found:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logged-in staff release Lost and Found item from storage' })
  async releaseMyLostFoundCase(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; note?: string; releasedByName?: string; attachments?: Array<Record<string, any>> },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const item = await this.lostFound.releaseCaseFromStorage(hotelId, id, body, buildAuditActorLabel(req.user));
    return { success: true, item };
  }

  @Patch('service-submissions/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff update service submission status' })
  async updateServiceStatus(
    @Param('id') id: string,
    @Body() body: { status: string; note?: string },
    @Request() req: any,
  ) {
    this.assertScope(req.user, 'service:status:update');
    const status = body.status as any;
    if (!['submitted', 'acknowledged', 'processing', 'completed', 'cancelled', 'sent', 'failed'].includes(status)) {
      throw new BadRequestException('Invalid service status');
    }
    const submission = await this.hotels.updateServiceSubmissionStatus(req.user.hotelId, id, status, body.note, {
      source: 'api_key',
      apiKeyId: req.user.keyId,
      apiKeyLabel: req.user.keyLabel,
      apiKeyType: req.user.keyType,
      department: req.user.department,
    });
    this.notifications.notifyServiceSubmissionEvent({
      eventType: `service.status.${status}`,
      submission,
      service: submission.service,
      status,
      actor: { source: 'api_key', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return { success: true, submission };
  }

  @Patch('service-submissions/:id/assignment')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff assign service submission' })
  async assignServiceSubmission(
    @Param('id') id: string,
    @Body() body: { assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string },
    @Request() req: any,
  ) {
    this.assertScope(req.user, 'service:assign');
    const submission = await this.hotels.assignServiceSubmission(req.user.hotelId, id, body, {
      source: 'api_key',
      apiKeyId: req.user.keyId,
      apiKeyLabel: req.user.keyLabel,
      apiKeyType: req.user.keyType,
      department: req.user.department,
    });
    return { success: true, submission };
  }

  @Patch('food-orders/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff update food order status' })
  async updateFoodOrderStatus(
    @Param('id') id: string,
    @Body() body: { status: FoodOrderStatus; note?: string },
    @Request() req: any,
  ) {
    this.assertAnyScope(req.user, ['miniapp:food_order:status:update', 'order:status:update']);
    if (!['submitted', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'].includes(body.status)) {
      throw new BadRequestException('Invalid food order status');
    }
    const order = await this.restaurant.updateOrderStatus(
      req.user.hotelId,
      id,
      body.status,
      body.note,
      `${req.user.keyLabel ?? 'Staff device'} (${req.user.department ?? req.user.keyType ?? 'staff'})`,
    );
    this.notifications.notifyFoodOrderEvent({
      eventType: `food_order.status.${body.status}`,
      order,
      status: body.status,
      actor: { source: 'api_key', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return { success: true, order };
  }

  @Patch('food-orders/:id/payment-status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff update food order payment status' })
  async updateFoodOrderPaymentStatus(
    @Param('id') id: string,
    @Body() body: { paymentStatus: FoodOrderPaymentStatus; paymentMethod?: FoodOrderPaymentMethod; paymentReference?: string; paymentNote?: string; note?: string },
    @Request() req: any,
  ) {
    this.assertAnyScope(req.user, ['miniapp:food_order:payment:update', 'order:payment:update', 'order:status:update']);
    if (!['unpaid', 'partially_paid', 'paid', 'refunded', 'voided'].includes(body.paymentStatus)) {
      throw new BadRequestException('Invalid food order payment status');
    }
    const order = await this.restaurant.updateOrderPaymentStatus(
      req.user.hotelId,
      id,
      body.paymentStatus,
      body.note,
      `${req.user.keyLabel ?? 'Staff device'} (${req.user.department ?? req.user.keyType ?? 'staff'})`,
      {
        method: body.paymentMethod,
        reference: body.paymentReference,
        paymentNote: body.paymentNote,
      },
    );
    this.notifications.notifyFoodOrderEvent({
      eventType: `food_order.payment.${body.paymentStatus}`,
      order,
      paymentStatus: body.paymentStatus,
      actor: { source: 'api_key', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return { success: true, order };
  }

  @Patch('laundry-orders/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff update laundry order status' })
  async updateLaundryOrderStatus(
    @Param('id') id: string,
    @Body() body: { status: LaundryOrderStatus; note?: string },
    @Request() req: any,
  ) {
    this.assertScope(req.user, 'miniapp:laundry:status:update');
    if (!LAUNDRY_MANUAL_STATUSES.includes(body.status)) throw new BadRequestException('Invalid laundry order status');
    const result = await this.laundry.transitionOrderStatus(req.user.hotelId, id, body.status, {
      note: body.note,
      actor: `${req.user.keyLabel ?? 'Staff device'} (${req.user.department ?? req.user.keyType ?? 'staff'})`,
    });
    this.notifyLaundryStatus(result, { source: 'staff_device', apiKeyId: req.user?.keyId, label: req.user?.keyLabel });
    return { success: true, order: result.order };
  }

  @Patch('maintenance-tickets/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff update maintenance ticket status' })
  async updateMaintenanceTicketStatus(
    @Param('id') id: string,
    @Body() body: { status: MaintenanceTicketStatus; note?: string },
    @Request() req: any,
  ) {
    this.assertScope(req.user, 'miniapp:maintenance:status:update');
    if (!MAINTENANCE_STATUSES.includes(body.status)) {
      throw new BadRequestException('Invalid maintenance ticket status');
    }
    const ticket = await this.maintenance.updateTicketStatus(
      req.user.hotelId,
      id,
      body.status,
      body.note,
      `${req.user.keyLabel ?? 'Staff device'} (${req.user.department ?? req.user.keyType ?? 'staff'})`,
    );
    return { success: true, ticket };
  }

  @Patch('maintenance-tickets/:id/worklog')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff add maintenance worklog' })
  async addMaintenanceTicketWorkLog(
    @Param('id') id: string,
    @Body() body: { stage?: MaintenanceWorkStage; eventType?: string; note?: string; attachments?: Array<Record<string, any>>; materials?: Array<Record<string, any>>; laborItems?: Array<Record<string, any>>; cost?: Record<string, any>; approval?: Record<string, any>; checklist?: Record<string, any>; nextStatus?: MaintenanceTicketStatus; payload?: Record<string, any> },
    @Request() req: any,
  ) {
    this.assertScope(req.user, 'miniapp:maintenance:status:update');
    const ticket = await this.maintenance.addWorkLog(
      req.user.hotelId,
      id,
      body,
      `${req.user.keyLabel ?? 'Staff device'} (${req.user.department ?? req.user.keyType ?? 'staff'})`,
    );
    return { success: true, ticket };
  }

  private hasScope(user: any, scope: string) {
    return Array.isArray(user?.scopes) && user.scopes.includes(scope);
  }

  private async assertLiveConversation(hotelId: string, sessionId: string) {
    const session = await this.analytics.getSessionById(hotelId, sessionId);
    if (!session || !['active', 'idle', 'reopened'].includes(session.status)) {
      throw new BadRequestException('CONVERSATION_NOT_LIVE');
    }
    return session;
  }

  private hasAnyScope(user: any, scopes: string[]) {
    return scopes.some(scope => this.hasScope(user, scope));
  }

  private hasPermission(user: any, permission: string) {
    return user?.type === 'env_admin'
      || user?.role === 'admin'
      || (Array.isArray(user?.permissions) && (user.permissions.includes(permission) || user.permissions.includes('platform:manage')));
  }

  private canReadMiniApp(user: any, appKey: string) {
    return this.hasPermission(user, `miniapp:${appKey}:read`)
      || this.hasPermission(user, `miniapp:${appKey}:manage`);
  }

  private assertAnyPermission(user: any, permissions: string[]) {
    if (!permissions.some(permission => this.hasPermission(user, permission))) {
      throw new ForbiddenException(`Missing permission: ${permissions.join(' or ')}`);
    }
  }

  private assertScope(user: any, scope: string) {
    if (!this.hasScope(user, scope)) throw new ForbiddenException(`API key missing scope: ${scope}`);
  }

  private assertAnyScope(user: any, scopes: string[]) {
    if (!this.hasAnyScope(user, scopes)) {
      throw new ForbiddenException(`API key missing scope: ${scopes.join(' or ')}`);
    }
  }

  private normalizeStatusGroup(value?: string): StatusGroup {
    return value === 'ended' || value === 'all' ? value : 'active';
  }

  private resolveUserHotel(user: any, requestedHotelId?: string): string {
    if (user?.type === 'env_admin' || user?.role === 'admin') {
      if (!requestedHotelId) throw new BadRequestException('hotelSlug is required');
      return requestedHotelId;
    }
    const hotelIds = Array.isArray(user?.hotelIds) ? user.hotelIds : [];
    if (requestedHotelId) {
      if (!hotelIds.includes(requestedHotelId)) throw new ForbiddenException('Hotel is outside actor scope');
      return requestedHotelId;
    }
    if (!hotelIds[0]) throw new ForbiddenException('User has no hotel membership');
    return hotelIds[0];
  }

  private resolveUserStaffContext(user: any, hotelSlug?: string, department?: string) {
    const hotelId = this.resolveUserHotel(user, hotelSlug);
    const requestedDepartment = department || 'all';
    if (user?.type === 'env_admin' || user?.role === 'admin') {
      return {
        hotelId,
        requestedDepartment,
        selectedDepartments: [requestedDepartment],
        allowedDepartments: ['all'],
      };
    }

    const allowedDepartments = Array.isArray(user?.departments?.[hotelId]) ? user.departments[hotelId] : [];
    if (!allowedDepartments.length) throw new ForbiddenException('User has no department membership');
    if (allowedDepartments.includes('all')) {
      return {
        hotelId,
        requestedDepartment,
        selectedDepartments: [requestedDepartment],
        allowedDepartments,
      };
    }
    if (requestedDepartment !== 'all') {
      if (!allowedDepartments.includes(requestedDepartment)) throw new ForbiddenException('Department is outside actor scope');
      return {
        hotelId,
        requestedDepartment,
        selectedDepartments: [requestedDepartment],
        allowedDepartments,
      };
    }
    return {
      hotelId,
      requestedDepartment,
      selectedDepartments: allowedDepartments,
      allowedDepartments,
    };
  }

  private async listServicesForDepartments(hotelId: string, departments: string[], statusGroup: StatusGroup, limit: number) {
    if (departments.includes('all')) {
      return this.hotels.listStaffServiceInbox(hotelId, { department: 'all', statusGroup, limit });
    }
    const rows = await Promise.all(departments.map(department =>
      this.hotels.listStaffServiceInbox(hotelId, { department, statusGroup, limit }),
    ));
    const byId = new Map<string, any>();
    for (const item of rows.flat()) byId.set(item.id, item);
    return Array.from(byId.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }

  private canSeeRestaurant(departments: string[]) {
    return departments.some(department => ['all', 'restaurant', 'frontdesk'].includes(department));
  }

  private canSeeLaundry(departments: string[]) {
    return departments.some(department => ['all', 'housekeeping', 'frontdesk'].includes(department));
  }

  private canSeeTransport(departments: string[]) {
    return departments.some(department => ['all', 'frontdesk', 'bell', 'concierge'].includes(department));
  }

  private canSeeMaintenance(departments: string[]) {
    return departments.some(department => ['all', 'maintenance', 'frontdesk'].includes(department));
  }

  private canSeeLostFound(departments: string[]) {
    return departments.some(department => ['all', 'frontdesk', 'housekeeping'].includes(department));
  }

  private async listLostFoundForDepartments(hotelId: string, departments: string[], statusGroup: StatusGroup, limit: number) {
    if (departments.includes('all')) {
      return this.lostFound.listStaffCasesInbox(hotelId, { department: 'all', statusGroup, limit });
    }
    const rows = await Promise.all(departments.map(department =>
      this.lostFound.listStaffCasesInbox(hotelId, { department, statusGroup, limit }),
    ));
    const byId = new Map<string, any>();
    for (const item of rows.flat()) byId.set(item.id, item);
    return Array.from(byId.values())
      .sort((a, b) => new Date(b.updatedAt ?? b.createdAt).getTime() - new Date(a.updatedAt ?? a.createdAt).getTime())
      .slice(0, limit);
  }

  private async withHandoverAlerts(hotelId: string, services: any[], user: any) {
    const userId = user?.userId ?? user?.sub;
    if (!userId) return services;
    const rows = await Promise.all(services.map(async submission => {
      if (submission.assignedUserId !== userId || ['completed', 'cancelled', 'failed'].includes(submission.status)) return submission;
      const departmentKey = submission.assignedDepartmentKey || submission.staffDepartments?.[0] || 'all';
      const availability = await this.availability.getAvailability({ hotelId, userId, departmentKey });
      if (!['off_soon', 'offwork'].includes(availability.status)) return submission;
      return {
        ...submission,
        handoverAlert: {
          status: availability.status,
          departmentKey,
          minutesBeforeOff: availability.effective?.offSoonMinutes ?? 30,
          message: 'Bạn sắp nghỉ/offwork và vẫn còn việc đang giữ. Nên bàn giao để tránh miss phục vụ khách.',
        },
      };
    }));
    return rows;
  }

  private buildInboxResponse(input: {
    hotelId: string;
    actor: Record<string, any>;
    filters: Record<string, any>;
    services: any[];
    orders: any[];
    laundryOrders?: any[];
    transportRequests?: any[];
    maintenanceTickets?: any[];
    lostFoundCases?: any[];
    miniAppCatalogs?: any[];
  }) {
    const foodAdapter = miniAppAdapterByAppKey('food_order');
    const laundryAdapter = miniAppAdapterByAppKey('laundry');
    const transportAdapter = miniAppAdapterByAppKey('transport');
    const maintenanceAdapter = miniAppAdapterByAppKey('maintenance');
    const lostFoundAdapter = miniAppAdapterByAppKey('lost_found');
    const adaptedFoodItems = foodAdapter ? input.orders.map(order => miniAppToStaffInboxItem(order, foodAdapter, {
      catalog: miniAppCatalogByAppKey(input.miniAppCatalogs, 'food_order'),
      sla: order.sla,
    })) : [];
    const adaptedLaundryItems = laundryAdapter ? (input.laundryOrders ?? []).map(order => miniAppToStaffInboxItem(order, laundryAdapter, {
      catalog: miniAppCatalogByAppKey(input.miniAppCatalogs, 'laundry'),
    })) : [];
    const adaptedTransportItems = transportAdapter ? (input.transportRequests ?? []).map(request => miniAppToStaffInboxItem(request, transportAdapter, {
      catalog: miniAppCatalogByAppKey(input.miniAppCatalogs, 'transport'),
    })) : [];
    const adaptedMaintenanceItems = maintenanceAdapter ? (input.maintenanceTickets ?? []).map(ticket => miniAppToStaffInboxItem(ticket, maintenanceAdapter, {
      catalog: miniAppCatalogByAppKey(input.miniAppCatalogs, 'maintenance'),
      sla: this.maintenanceSla(ticket),
    })) : [];
    const adaptedLostFoundItems = lostFoundAdapter ? (input.lostFoundCases ?? []).map(item => miniAppToStaffInboxItem(item, lostFoundAdapter, {
      catalog: miniAppCatalogByAppKey(input.miniAppCatalogs, 'lost_found'),
      sla: this.lostFoundSla(item),
    })) : [];
    const fallbackOrders = foodAdapter ? [] : input.orders;
    const fallbackLaundryOrders = laundryAdapter ? [] : (input.laundryOrders ?? []);
    const fallbackTransportRequests = transportAdapter ? [] : (input.transportRequests ?? []);
    const fallbackMaintenanceTickets = maintenanceAdapter ? [] : (input.maintenanceTickets ?? []);
    const fallbackLostFoundCases = lostFoundAdapter ? [] : (input.lostFoundCases ?? []);
    return {
      hotelId: input.hotelId,
      actor: input.actor,
      filters: input.filters,
      items: [
        ...input.services.map(submission => ({
          id: `service:${submission.id}`,
          type: 'service_submission',
          sourceId: submission.id,
          hotelId: submission.hotelId,
          title: this.pickLocalizedText(submission.service?.name) || submission.service?.serviceKey || 'Service',
          summary: this.serviceSummary(submission),
          status: submission.status,
          statusGroup: submission.statusGroup,
          createdAt: submission.createdAt,
          updatedAt: submission.updatedAt,
          sessionId: submission.sessionId,
          sourceApiKeyId: submission.sourceApiKeyId,
          sourceApiKeyLabel: submission.sourceApiKey?.label,
          department: submission.service?.departmentKey,
          departments: submission.service?.departmentKeys ?? [],
          sla: submission.sla,
          handoverAlert: submission.handoverAlert,
          raw: submission,
        })),
        ...adaptedFoodItems,
        ...adaptedLaundryItems,
        ...adaptedTransportItems,
        ...adaptedMaintenanceItems,
        ...adaptedLostFoundItems,
        ...fallbackOrders.map(order => ({
          id: `food:${order.id}`,
          type: 'food_order',
          sourceId: order.id,
          hotelId: order.hotelId,
          title: `Đặt món ${order.orderCode}`,
          summary: this.orderSummary(order),
          status: order.status,
          statusGroup: order.statusGroup,
          paymentStatus: order.paymentStatus,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          sessionId: order.sessionId,
          sourceApiKeyId: order.sourceApiKeyId,
          sourceApiKeyLabel: order.sourceApiKey?.label,
          department: 'restaurant',
          departments: ['restaurant'],
          sla: order.sla,
          raw: order,
        })),
        ...fallbackLaundryOrders.map(order => ({
          id: `laundry:${order.id}`,
          type: 'laundry_order',
          sourceId: order.id,
          hotelId: order.hotelId,
          title: `Giặt là ${order.orderCode}`,
          summary: this.laundrySummary(order),
          status: order.status,
          statusGroup: order.statusGroup,
          paymentStatus: order.paymentStatus,
          createdAt: order.createdAt,
          updatedAt: order.updatedAt,
          sessionId: order.metadata?.sessionId,
          sourceApiKeyId: order.metadata?.sourceApiKeyId,
          sourceApiKeyLabel: order.metadata?.sourceApiKeyLabel,
          department: 'housekeeping',
          departments: ['housekeeping'],
          raw: order,
        })),
        ...fallbackTransportRequests.map(request => ({
          id: `transport:${request.id}`,
          type: 'transport_request',
          sourceId: request.id,
          hotelId: request.hotelId,
          title: `Đặt xe ${request.requestCode}`,
          summary: this.transportSummary(request),
          status: request.status,
          statusGroup: request.statusGroup,
          paymentStatus: request.paymentStatus,
          createdAt: request.createdAt,
          updatedAt: request.updatedAt,
          sessionId: request.metadata?.sessionId,
          sourceApiKeyId: request.metadata?.sourceApiKeyId,
          sourceApiKeyLabel: request.metadata?.sourceApiKeyLabel,
          department: 'frontdesk',
          departments: ['frontdesk', 'bell'],
          raw: request,
        })),
        ...fallbackMaintenanceTickets.map(ticket => ({
          id: `maintenance:${ticket.id}`,
          type: 'maintenance_ticket',
          sourceId: ticket.id,
          hotelId: ticket.hotelId,
          title: `Bảo trì ${ticket.ticketCode}`,
          summary: this.maintenanceSummary(ticket),
          status: ticket.status,
          statusGroup: ticket.statusGroup,
          createdAt: ticket.createdAt,
          updatedAt: ticket.updatedAt,
          sla: this.maintenanceSla(ticket),
          sessionId: ticket.metadata?.sessionId,
          sourceApiKeyId: ticket.metadata?.sourceApiKeyId,
          sourceApiKeyLabel: ticket.metadata?.sourceApiKeyLabel,
          department: ticket.assignedDepartmentKey || 'maintenance',
          departments: [ticket.assignedDepartmentKey || 'maintenance'],
          raw: ticket,
        })),
        ...fallbackLostFoundCases.map(item => ({
          id: `lost-found:${item.id}`,
          type: 'lost_found_case',
          sourceId: item.id,
          hotelId: item.hotelId,
          title: `Lost & Found ${item.caseCode}`,
          summary: this.lostFoundSummary(item),
          status: item.status,
          statusGroup: item.statusGroup,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          sla: this.lostFoundSla(item),
          sessionId: item.metadata?.sessionId,
          sourceApiKeyId: item.metadata?.sourceApiKeyId,
          sourceApiKeyLabel: item.metadata?.sourceApiKeyLabel,
          department: item.assignedDepartmentKey || 'frontdesk',
          departments: [item.assignedDepartmentKey || 'frontdesk'],
          raw: item,
        })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  }

  private pickLocalizedText(value: string | Record<string, string> | undefined, lang = 'vi'): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private serviceSummary(submission: any): string {
    const payload = submission.payload ?? {};
    const fields = submission.service?.formSchema ?? [];
    const labelFor = (key: string) => this.pickLocalizedText(fields.find((field: any) => field.key === key)?.label) || key;
    return Object.entries(payload)
      .slice(0, 4)
      .map(([key, value]) => `${labelFor(key)}: ${String(value)}`)
      .join(' · ');
  }

  private orderSummary(order: any): string {
    return [
      order.tableCode ? `Bàn ${order.tableCode}` : null,
      order.roomNumber ? `Phòng ${order.roomNumber}` : null,
      order.guestName,
      `${Number(order.total ?? 0).toLocaleString('vi-VN')} ${order.currency ?? 'VND'}`,
    ].filter(Boolean).join(' · ');
  }

  private laundrySummary(order: any): string {
    return [
      order.roomNumber ? `Phòng ${order.roomNumber}` : null,
      order.guestName,
      `${Number(order.total ?? 0).toLocaleString('vi-VN')} ${order.currency ?? 'VND'}`,
      LAUNDRY_PAYMENT_SUMMARY[order.paymentStatus] ?? 'Chưa thanh toán',
    ].filter(Boolean).join(' · ');
  }

  private transportSummary(request: any): string {
    return [
      request.roomNumber ? `Phòng ${request.roomNumber}` : null,
      request.guestName,
      request.guestPhone,
      request.pickupLocation && request.dropoffLocation ? `${request.pickupLocation} → ${request.dropoffLocation}` : request.pickupLocation || request.dropoffLocation,
      request.pickupTime ? `Giờ đón: ${request.pickupTime}` : null,
      request.flightNumber ? `Chuyến bay: ${request.flightNumber}` : null,
      request.guestPrice ? `${Number(request.guestPrice).toLocaleString('vi-VN')} ${request.currency ?? 'VND'}` : null,
    ].filter(Boolean).join(' · ');
  }

  private maintenanceSummary(ticket: any): string {
    return [
      ticket.roomNumber ? `Phòng ${ticket.roomNumber}` : null,
      ticket.area,
      ticket.severity ? `Mức độ ${ticket.severity}` : null,
      ticket.description,
    ].filter(Boolean).join(' · ');
  }

  private maintenanceSla(ticket: any) {
    const ended = ['completed', 'cancelled', 'duplicate'].includes(ticket.status);
    if (ended) return { state: 'ok' };
    const responseDueAt = ticket.respondedAt || ticket.status !== 'submitted' ? null : ticket.responseDueAt;
    const dueAt = responseDueAt ?? ticket.completionDueAt;
    if (!dueAt) return { state: 'ok' };
    const minutesLeft = Math.round((new Date(dueAt).getTime() - Date.now()) / 60_000);
    return {
      state: minutesLeft < 0 ? 'overdue' : minutesLeft <= 30 ? 'warning' : 'ok',
      dueAt,
      minutesLeft,
      kind: responseDueAt ? 'response' : 'completion',
    };
  }

  private lostFoundSummary(item: any): string {
    return [
      item.type,
      item.itemName,
      item.locationType === 'room' && item.roomNumber ? `Phòng ${item.roomNumber}` : null,
      item.locationType !== 'room' ? item.locationText : null,
      item.guestName,
    ].filter(Boolean).join(' · ');
  }

  private lostFoundSla(item: any) {
    const ended = ['returned', 'archived', 'cancelled'].includes(item.status);
    if (ended) return { state: 'ok' };
    const dueAt = item.status === 'reported' ? item.firstResponseDueAt : item.initialSearchDueAt ?? item.nextFollowUpAt;
    if (!dueAt) return { state: 'ok' };
    const minutesLeft = Math.round((new Date(dueAt).getTime() - Date.now()) / 60_000);
    return {
      state: minutesLeft < 0 ? 'overdue' : minutesLeft <= 60 ? 'warning' : 'ok',
      dueAt,
      minutesLeft,
      kind: item.status === 'reported' ? 'response' : 'follow_up',
    };
  }

  /** Thông báo đổi trạng thái giặt là (B5); không gửi khi trạng thái không đổi. */
  private notifyLaundryStatus(result: { changed: boolean; previousStatus: string; order: any }, actor: any) {
    if (!result.changed) return;
    this.notifications.notifyLaundryOrderEvent({
      eventType: result.order.status === 'cancelled' ? 'laundry_order.cancelled' : 'laundry_order.status_changed',
      order: result.order,
      status: result.order.status,
      previousStatus: result.previousStatus,
      actor,
    }).catch(() => {});
  }

  private assigneeMetadata(actor: Record<string, any>) {
    return {
      assignedUserId: actor.userId,
      assignedUserName: actor.displayName ?? actor.username ?? actor.email ?? actor.userId,
      assignedAt: new Date().toISOString(),
    };
  }

  private async uploadAttendancePhoto(file: Express.Multer.File, hotelId: string) {
    if (!file) throw new BadRequestException('Missing file');
    const config = this.cloudinaryConfig('attendance');
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this.cloudinaryPublicId(hotelId);
    const folder = config.folder;
    const signature = this.cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('public_id', publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/upload`, form, { headers: form.getHeaders() });
    return {
      type: 'image',
      url: res.data.secure_url,
      publicId: res.data.public_id,
      resourceType: res.data.resource_type,
      format: res.data.format,
      bytes: res.data.bytes,
      originalName: file.originalname,
    };
  }

  private cloudinaryConfig(kind: 'maintenance' | 'lost_found' | 'attendance' = 'maintenance') {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      throw new BadRequestException('Missing Cloudinary env: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET');
    }
    return {
      cloudName,
      apiKey,
      apiSecret,
      folder: kind === 'lost_found'
        ? process.env.CLOUDINARY_LOST_ITEMS_FOLDER || process.env.CLOUDINARY_FOLDER || 'lost_items_images'
        : kind === 'attendance'
          ? process.env.CLOUDINARY_TIMEKEEPING_FOLDER || process.env.CLOUDINARY_ATTENDANCE_FOLDER || process.env.CLOUDINARY_FOLDER || 'timekeeping_images'
          : process.env.CLOUDINARY_MAINTENANCE_FOLDER || process.env.CLOUDINARY_FOLDER || 'hospitality/maintenance',
    };
  }

  private cloudinaryPublicId(slug: string) {
    const safeSlug = slug.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
    const random = crypto.randomBytes(4).toString('hex');
    return `${safeSlug}_${timestamp}_${random}`;
  }

  private cloudinarySignature(params: Record<string, string | number | undefined>, apiSecret: string) {
    const payload = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== '')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    return crypto.createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
  }
}
