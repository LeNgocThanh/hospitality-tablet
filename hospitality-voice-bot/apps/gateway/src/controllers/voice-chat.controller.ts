import {
  Controller, Post, Delete, Get, Put, Patch, Sse, UseGuards,
  Body, Param, UseInterceptors, UploadedFile,
  HttpCode, HttpStatus, Logger, Request, Query, BadRequestException, ForbiddenException, UnauthorizedException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags, ApiOperation, ApiSecurity, ApiConsumes,
  ApiBody, ApiResponse, ApiParam,
} from '@nestjs/swagger';
import { OrchestratorService } from '../orchestrator/orchestrator.service';
import { LlmService } from '@app/llm';
import { RagService, IngestionService } from '@app/rag';
import { HotelService } from '@app/hotel';
import { SessionService } from '@app/shared';
import { AnalyticsService, ConversationRealtimeService } from '@app/analytics';
import { VoiceChatDto, IngestDocumentDto, IngestFileDto, UpdateRagDocumentDto } from '../dto/voice-chat.dto';
import { VoiceChatRequest, SupportedLang } from '@app/shared';
import { Public, JwtAuthGuard } from '../auth/auth.guard';
import { GuestScope, GuestScopeGuard } from '../auth/guest-scope.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { ChatThrottle, IngestThrottle, NoThrottle } from '../auth/throttle.decorator';
import { ServiceRegistry } from '@app/hotel';
import { ServiceNotificationService } from '../notifications/service-notification.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RestaurantService } from '@app/restaurant';
import { LaundryService } from '@app/laundry';
import { TransportService } from '@app/transport';
import { MaintenanceService } from '@app/maintenance';
import { LostFoundService } from '@app/lost-found';
import { JwtService } from '@nestjs/jwt';
import {
  miniAppAdapterByAppKey,
  miniAppCatalogByAppKey,
  miniAppToGuestActivity,
} from '../mini-apps/mini-app-adapters';

@ApiTags('Voice Chat')
@ApiSecurity('api-key')
@Controller('v1')
export class VoiceChatController {
  private readonly logger = new Logger(VoiceChatController.name);

  constructor(
    private readonly orchestrator: OrchestratorService,
    private readonly llm:          LlmService,
    private readonly rag:          RagService,
    private readonly ingestion:    IngestionService,
    private readonly session:      SessionService,
    private readonly hotels:       HotelService,
    private readonly analytics:    AnalyticsService,
    private readonly notifications: ServiceNotificationService,
    private readonly appNotifications: NotificationsService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly transport: TransportService,
    private readonly maintenance: MaintenanceService,
    private readonly lostFound: LostFoundService,
    private readonly jwt: JwtService,
    private readonly conversationRealtime: ConversationRealtimeService,
  ) {}

  // ── Voice / Text Chat ──────────────────────────────────────────────────────

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @ChatThrottle()
  @ApiOperation({ summary: 'Text hoặc voice chat (base64 audio)' })
  @ApiBody({ type: VoiceChatDto })
  @ApiResponse({ status: 200, schema: { example: {
    text: 'Phòng Deluxe giá 1.800.000 VNĐ/đêm, bao gồm view hồ bơi.',
    audioB64: 'UklGRi...',
    lang: 'vi',
    sessionId: 'session-abc123',
    meta: { usedRag: true, ragChunks: 2, llmProvider: 'ollama', totalDurationMs: 1840 },
  }}})
  async chat(@Body() dto: VoiceChatDto, @Request() req: any) {
    const request: VoiceChatRequest = {
      audioB64:      dto.audioB64,
      text:          dto.text,
      sessionId:     dto.sessionId,
      hotelId:       dto.hotelId || req.user?.hotelId,
      preferredLang: dto.preferredLang as SupportedLang,
      apiKeyId:      req.user?.keyId,
      apiKeyLabel:   req.user?.keyLabel,
      apiKeyType:    req.user?.keyType,
      apiKeyScopes:  Array.isArray(req.user?.scopes) ? req.user.scopes : [],
      apiKeyContext: req.user?.context ?? {},
    };
    return this.orchestrator.handleVoiceChat(request);
  }

  @Get('hotel/profile')
  @ApiOperation({ summary: 'Hotel profile by API key' })
  async getHotelProfile(@Request() req: any) {
    const hotel = await this.hotels.findBySlug(req.user.hotelId);
    return {
      id:             hotel.id,
      slug:           hotel.slug,
      name:           hotel.name,
      supportedLangs: hotel.supportedLangs,
      routingPriorities: hotel.settings?.routingPriorities ?? hotel.settings?.routingPriority ?? {},
    };
  }

  @Get('hotel/context')
  @ApiOperation({ summary: 'Room/table context by API key' })
  async getHotelContext(@Request() req: any) {
    return {
      hotelId: req.user?.hotelId,
      apiKeyId: req.user?.keyId,
      apiKeyLabel: req.user?.keyLabel,
      apiKeyType: req.user?.keyType,
      context: req.user?.context ?? {},
    };
  }

  @Get('hotel/mini-apps')
  @ApiOperation({ summary: 'Danh sách mini app được phép mở từ API key hiện tại' })
  async getHotelMiniApps(@Request() req: any) {
    const apps = await this.hotels.listMiniAppCatalogs();
    const scopes = Array.isArray(req.user?.scopes) ? req.user.scopes : [];
    return apps
      .filter(app => app.enabled !== false)
      .filter(app => this.hasMiniAppGuestScopes(app.requiredScopes, app.permissions, scopes))
      .map(app => ({
        id: app.id,
        appKey: app.appKey,
        name: app.name,
        description: app.description,
        icon: app.icon,
        route: app.route,
        url: app.url,
        launchMode: app.launchMode,
        allowedOrigins: app.allowedOrigins ?? [],
        groupKey: app.groupKey,
        triggerKeywords: app.triggerKeywords ?? [],
        routingPriority: app.routingPriority ?? 1,
        statusDomain: app.statusDomain,
        statusWorkflowKey: app.statusWorkflowKey,
        departmentKeys: app.departmentKeys ?? [],
        requiredScopes: app.requiredScopes ?? {},
        contextSchema: app.contextSchema ?? {},
        eventSchema: app.eventSchema ?? {},
        inboxMapping: app.inboxMapping ?? {},
      }));
  }

  @Post('hotel/mini-apps/:appKey/session-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cấp token ngắn hạn cho mini app chạy trong tablet' })
  async createMiniAppSessionToken(
    @Param('appKey') appKey: string,
    @Body() body: { sessionId?: string; preferredLang?: string; context?: Record<string, any> },
    @Request() req: any,
  ) {
    const apps = await this.hotels.listMiniAppCatalogs();
    const app = apps.find(item => item.appKey === appKey && item.enabled !== false);
    if (!app) throw new BadRequestException('MINI_APP_NOT_FOUND');
    // Gọi bằng chính mini-app token (làm mới token): chỉ được làm mới cho đúng app đã cấp.
    const refreshing = Boolean(req.user?.miniAppKey);
    if (refreshing && req.user.miniAppKey !== appKey) throw new ForbiddenException('MINI_APP_TOKEN_APP_MISMATCH');
    // Token từ QR bàn: chỉ làm mới khi bàn còn hoạt động và QR chưa bị đổi (qrVersion), để QR cũ hết hiệu lực thật.
    if (req.user?.keyType === 'table_qr') {
      const table = await this.restaurant.findTableByCode(req.user.hotelId, req.user.context?.tableCode ?? '');
      if (!table || (table.qrVersion ?? 1) !== Number(req.user.context?.qrVersion)) {
        throw new UnauthorizedException('TABLE_QR_EXPIRED');
      }
    }
    const scopes: string[] = Array.isArray(req.user?.scopes) ? req.user.scopes : [];
    const requiredGuestScopes = this.miniAppGuestScopes(app.requiredScopes, app.permissions);
    if (!requiredGuestScopes.every(scope => scopes.includes(scope))) {
      throw new ForbiddenException(`API key missing mini app scope: ${appKey}`);
    }
    // Token chỉ mang scope của đúng mini-app này, không mang toàn bộ scope của API key.
    const appScopes = scopes.filter(scope => scope.startsWith(`miniapp:${appKey}:`) || requiredGuestScopes.includes(scope));
    // Context (phòng/bàn) chỉ lấy từ API key hoặc token đã ký; client không được tự đặt.
    const context = { ...(req.user?.context ?? {}) };
    const sessionId = refreshing ? req.user?.sessionId : body.sessionId;
    const expiresInSec = 15 * 60;
    const token = this.jwt.sign({
      typ: 'mini_app_session',
      appKey,
      hotelId: req.user?.hotelId,
      apiKeyId: req.user?.keyId,
      apiKeyLabel: req.user?.keyLabel,
      apiKeyType: req.user?.keyType,
      sessionId,
      preferredLang: body.preferredLang,
      scopes: appScopes,
      context,
    }, { expiresIn: expiresInSec });
    return {
      token,
      tokenType: 'Bearer',
      expiresInSec,
      appKey,
      hotelId: req.user?.hotelId,
      sessionId,
      preferredLang: body.preferredLang,
      context,
    };
  }

  @Get('hotel/services')
  @ApiOperation({ summary: 'Danh sách dịch vụ đang bật của hotel' })
  async getHotelServices(@Request() req: any) {
    return this.hotels.listServices(req.user.hotelId);
  }

  @Get('hotel/services/:serviceKey')
  @ApiOperation({ summary: 'Chi tiết service theo serviceKey' })
  async getHotelService(@Param('serviceKey') serviceKey: string, @Request() req: any) {
    const services = await this.hotels.listServices(req.user.hotelId);
    const service = services.find(item => item.serviceKey === serviceKey);
    if (!service) return null;
    return service;
  }

  @Post('hotel/services/:serviceKey/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit form động của service' })
  async submitHotelService(
    @Param('serviceKey') serviceKey: string,
    @Body() body: { payload?: Record<string, any>; sessionId?: string; conversationId?: string; lifecycleId?: string },
    @Request() req: any,
  ) {
    const services = await this.hotels.listServices(req.user.hotelId);
    const service = services.find(item => item.serviceKey === serviceKey);
    if (!service) return { success: false, error: 'SERVICE_NOT_FOUND' };
    // Dịch vụ mở mini-app (Giặt là, Q37) không nhận form: đặt qua mini-app để chỉ có một quy trình.
    if (service.cta?.type === 'mini_app') return { success: false, error: 'SERVICE_OPENS_MINI_APP', appKey: service.cta?.appKey };
    const lifecycle = body.sessionId ? await this.analytics.getSessionById(req.user.hotelId, body.sessionId).catch(() => null) : null;
    const latestConversation = body.sessionId ? await this.analytics.getLatestConversation(req.user.hotelId, body.sessionId).catch(() => null) : null;
    const guestNoteField = service.formSchema?.find(field => field.role === 'guest_note');
    const guestNote = guestNoteField?.key && body.payload?.[guestNoteField.key] !== undefined
      ? String(body.payload[guestNoteField.key] ?? '').trim()
      : '';
    const payload = this.applyApiKeyContextToPayload(service, body.payload ?? {}, req.user?.context);

    const submission = await this.hotels.createServiceSubmission({
      hotelId: req.user.hotelId,
      serviceId: service.id,
      sessionId: body.sessionId,
      sourceApiKeyId: req.user?.keyId,
      sourceApiKeyLabel: req.user?.keyLabel,
      sourceApiKeyType: req.user?.keyType,
      conversationId: body.conversationId ?? latestConversation?.id,
      lifecycleId: body.lifecycleId ?? lifecycle?.id,
      payload,
      status: 'submitted',
      submittedAt: new Date(),
    });
    await this.hotels.addServiceSubmissionEvent(submission.id, 'submitted', {
      status: 'submitted',
      note: guestNote || null,
      payload,
      actor: { source: 'tablet', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    });
    this.notifications.notifyServiceSubmission({ ...submission, service }).catch(() => {});
    this.appNotifications.notifyServiceSubmissionEvent({
      eventType: 'service.submitted',
      submission,
      service,
      status: 'submitted',
      actor: { source: 'tablet', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    const lang = req.user?.preferredLang ?? 'vi';
    const serviceName = typeof service.name === 'string'
      ? service.name
      : service.name?.[lang] ?? service.name?.vi ?? service.serviceKey;
    await this.analytics.logConversationEvent({
      hotelId: req.user.hotelId,
      sessionId: body.sessionId ?? submission.sessionId ?? `service-${submission.id}`,
      lang,
      userText: `Gửi form dịch vụ: ${serviceName}`,
      botText: `Đã gửi yêu cầu dịch vụ: ${serviceName}`,
      meta: {
        eventType: 'service.submit',
        serviceId: service.id,
        serviceKey: service.serviceKey,
        submissionId: submission.id,
        conversationId: submission.conversationId ?? null,
        lifecycleId: submission.lifecycleId ?? null,
        payload,
      },
    });
    return { success: true, submission };
  }

  @Post('hotel/services/:serviceKey/open')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ghi nhận việc mở form dịch vụ' })
  async openHotelService(
    @Param('serviceKey') serviceKey: string,
    @Body() body: { sessionId?: string; userText?: string; trigger?: string; conversationId?: string; lifecycleId?: string },
    @Request() req: any,
  ) {
    const services = await this.hotels.listServices(req.user.hotelId);
    const service = services.find(item => item.serviceKey === serviceKey);
    if (!service) return { success: false, error: 'SERVICE_NOT_FOUND' };
    const lang = req.user?.preferredLang ?? 'vi';
    const serviceName = typeof service.name === 'string'
      ? service.name
      : service.name?.[lang] ?? service.name?.vi ?? service.serviceKey;
    await this.analytics.logConversationEvent({
      hotelId: req.user.hotelId,
      sessionId: body.sessionId ?? `service-${service.id}`,
      lang,
      userText: body.userText ?? null,
      botText: `Đã mở form dịch vụ: ${serviceName}`,
      meta: {
        eventType: 'service.open',
        serviceId: service.id,
        serviceKey: service.serviceKey,
        trigger: body.trigger ?? null,
        conversationId: body.conversationId ?? null,
        lifecycleId: body.lifecycleId ?? null,
      },
    });
    return { success: true };
  }

  @Get('hotel/service-submissions/my-active')
  @ApiOperation({ summary: 'Danh sách yêu cầu dịch vụ đang mở của API key hiện tại' })
  async getMyActiveServiceSubmissions(@Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    return this.hotels.listActiveServiceSubmissionsForSource(req.user.hotelId, req.user?.keyId, sessionId);
  }

  @Get('hotel/service-submissions/my-recent')
  @ApiOperation({ summary: 'Danh sách yêu cầu dịch vụ đang mở và đã kết thúc gần đây của API key hiện tại' })
  async getMyRecentServiceSubmissions(
    @Query('sessionId') sessionId: string | undefined,
    @Query('endedDays') endedDays: string | undefined,
    @Request() req: any,
  ) {
    return this.hotels.listRecentServiceSubmissionsForSource(
      req.user.hotelId,
      req.user?.keyId,
      sessionId,
      Number(endedDays ?? 2),
    );
  }

  @Get('hotel/conversations/my-session')
  @ApiOperation({ summary: 'Conversation timeline của session hiện tại theo API key/tablet' })
  async getMySessionConversations(
    @Query('sessionId') sessionId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    if (!sessionId) throw new BadRequestException('sessionId is required');
    return this.analytics.getConversations(
      { hotelId: req.user.hotelId, sessionId },
      1,
      Math.min(200, Math.max(1, Number(limit ?? 100))),
    );
  }

  @Sse('hotel/conversations/my-session/stream')
  @ApiOperation({ summary: 'SSE realtime conversation của session hiện tại theo API key/tablet' })
  streamMySessionConversations(
    @Query('sessionId') sessionId: string | undefined,
    @Request() req: any,
  ) {
    if (!sessionId) throw new BadRequestException('sessionId is required');
    return this.conversationRealtime.stream(req.user.hotelId, sessionId);
  }

  @Get('hotel/activities/my-recent')
  @ApiOperation({ summary: 'Activity feed gần đây của tablet/API key hiện tại' })
  async getMyRecentActivities(
    @Query('sessionId') sessionId: string | undefined,
    @Query('tableCode') tableCode: string | undefined,
    @Query('endedDays') endedDays: string | undefined,
    @Request() req: any,
  ) {
    const days = Number(endedDays ?? 2);
    const [serviceSubmissions, foodOrders, laundryOrders, transportRequests, maintenanceTickets, lostFoundCases, miniAppCatalogs] = await Promise.all([
      this.hotels.listRecentServiceSubmissionsForSource(req.user.hotelId, req.user?.keyId, sessionId, days),
      this.restaurant.listRecentOrdersForSource(req.user.hotelId, {
        sourceApiKeyId: req.user?.keyId,
        sessionId,
        tableCode,
        endedSinceDays: days,
      }),
      this.laundry.listRecentOrdersForSource(req.user.hotelId, {
        sourceApiKeyId: req.user?.keyId,
        sessionId,
        endedSinceDays: days,
      }),
      this.transport.listRecentRequestsForSource(req.user.hotelId, {
        sourceApiKeyId: req.user?.keyId,
        sessionId,
        endedSinceDays: days,
      }),
      this.maintenance.listRecentTicketsForSource(req.user.hotelId, {
        sourceApiKeyId: req.user?.keyId,
        sessionId,
        endedSinceDays: days,
      }),
      this.lostFound.listRecentCasesForSource(req.user.hotelId, {
        sourceApiKeyId: req.user?.keyId,
        sessionId,
        endedSinceDays: days,
      }),
      this.hotels.listMiniAppCatalogs(),
    ]);

    const serviceActivities = serviceSubmissions.map(submission => {
      const serviceName = this.pickLocalizedText(submission.service?.name) || submission.service?.serviceKey || submission.serviceId;
      return {
        id: `service_submission:${submission.id}`,
        sourceId: submission.id,
        type: 'service_submission',
        category: 'hotel_service',
        hotelId: submission.hotelId,
        title: serviceName,
        status: submission.status,
        statusGroup: ['completed', 'cancelled'].includes(submission.status) ? 'ended' : 'active',
        summary: this.buildServiceSubmissionSummary(submission),
        note: submission.internalNote,
        sourceApiKeyId: submission.sourceApiKeyId,
        sourceApiKeyLabel: submission.sourceApiKeyLabel,
        sessionId: submission.sessionId,
        createdAt: submission.createdAt,
        updatedAt: submission.updatedAt,
        submittedAt: submission.submittedAt,
        canCancel: submission.status === 'submitted',
        deepLink: { kind: 'service_submission', id: submission.id },
        raw: submission,
      };
    });

    const foodActivities = foodOrders.map(order => ({
      id: `food_order:${order.id}`,
      sourceId: order.id,
      type: 'food_order',
      category: 'food_order',
      hotelId: order.hotelId,
      title: `Đặt món ${order.orderCode}`,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      paymentReference: order.paymentReference,
      statusGroup: ['completed', 'cancelled'].includes(order.status) ? 'ended' : 'active',
      summary: [
        order.tableCode ? `Bàn ${order.tableCode}` : null,
        order.roomNumber ? `Phòng ${order.roomNumber}` : null,
        order.guestName || null,
      ].filter(Boolean).join(' · '),
      note: order.note,
      items: order.items ?? [],
      totalAmount: Number(order.total ?? 0),
      currency: order.currency,
      sourceApiKeyId: order.metadata?.sourceApiKeyId,
      sourceApiKeyLabel: order.metadata?.sourceApiKeyLabel,
      sessionId: order.metadata?.sessionId,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      submittedAt: order.createdAt,
      canCancel: ['draft', 'submitted'].includes(order.status),
      deepLink: { kind: 'food_order', id: order.id, orderCode: order.orderCode },
      raw: order,
    }));

    const laundryActivities = laundryOrders.map(order => ({
      id: `laundry_order:${order.id}`,
      sourceId: order.id,
      type: 'laundry_order',
      category: 'laundry_order',
      hotelId: order.hotelId,
      title: `Giặt là ${order.orderCode}`,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      paymentReference: order.paymentReference,
      statusGroup: ['completed', 'cancelled'].includes(order.status) ? 'ended' : 'active',
      summary: [
        order.roomNumber ? `Phòng ${order.roomNumber}` : null,
        order.guestName || null,
      ].filter(Boolean).join(' · '),
      note: order.note,
      items: order.lines ?? [],
      totalAmount: Number(order.total ?? 0),
      currency: order.currency,
      sourceApiKeyId: order.metadata?.sourceApiKeyId,
      sourceApiKeyLabel: order.metadata?.sourceApiKeyLabel,
      sessionId: order.metadata?.sessionId,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      submittedAt: order.createdAt,
      canCancel: order.status === 'submitted',
      deepLink: { kind: 'laundry_order', id: order.id, orderCode: order.orderCode },
      raw: order,
    }));

    const transportActivities = transportRequests.map(request => ({
      id: `transport_request:${request.id}`,
      sourceId: request.id,
      type: 'transport_request',
      category: 'transport_request',
      hotelId: request.hotelId,
      title: `Đặt xe ${request.requestCode}`,
      status: request.status,
      paymentStatus: request.paymentStatus,
      paymentMethod: request.paymentMethod,
      paymentReference: request.paymentReference,
      statusGroup: ['completed', 'cancelled', 'no_show'].includes(request.status) ? 'ended' : 'active',
      summary: [
        request.pickupLocation || null,
        request.dropoffLocation ? `→ ${request.dropoffLocation}` : null,
        request.pickupTime || null,
      ].filter(Boolean).join(' · '),
      note: request.note,
      totalAmount: Number(request.guestPrice ?? 0),
      currency: request.currency,
      sourceApiKeyId: request.metadata?.sourceApiKeyId,
      sourceApiKeyLabel: request.metadata?.sourceApiKeyLabel,
      sessionId: request.metadata?.sessionId,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      submittedAt: request.createdAt,
      canCancel: ['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected'].includes(request.status),
      deepLink: { kind: 'transport_request', id: request.id, requestCode: request.requestCode },
      raw: request,
    }));

    const maintenanceActivities = maintenanceTickets.map(ticket => ({
      id: `maintenance_ticket:${ticket.id}`,
      sourceId: ticket.id,
      type: 'maintenance_ticket',
      category: 'maintenance_ticket',
      hotelId: ticket.hotelId,
      title: `Bảo trì ${ticket.ticketCode}`,
      status: ticket.status,
      statusGroup: ['completed', 'cancelled'].includes(ticket.status) ? 'ended' : 'active',
      summary: [
        ticket.roomNumber ? `Phòng ${ticket.roomNumber}` : null,
        ticket.area || null,
        ticket.severity ? `Mức độ ${ticket.severity}` : null,
      ].filter(Boolean).join(' · '),
      note: ticket.description,
      sourceApiKeyId: ticket.metadata?.sourceApiKeyId,
      sourceApiKeyLabel: ticket.metadata?.sourceApiKeyLabel,
      sessionId: ticket.metadata?.sessionId,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      submittedAt: ticket.createdAt,
      canCancel: ticket.status === 'submitted',
      deepLink: { kind: 'maintenance_ticket', id: ticket.id, ticketCode: ticket.ticketCode },
      raw: ticket,
    }));

    const foodAdapter = miniAppAdapterByAppKey('food_order');
    const laundryAdapter = miniAppAdapterByAppKey('laundry');
    const transportAdapter = miniAppAdapterByAppKey('transport');
    const maintenanceAdapter = miniAppAdapterByAppKey('maintenance');
    const lostFoundAdapter = miniAppAdapterByAppKey('lost_found');

    const adaptedFoodActivities = foodAdapter
      ? foodOrders.map(order => miniAppToGuestActivity(order, foodAdapter, { catalog: miniAppCatalogByAppKey(miniAppCatalogs, 'food_order') }))
      : foodActivities;
    const adaptedLaundryActivities = laundryAdapter
      ? laundryOrders.map(order => miniAppToGuestActivity(order, laundryAdapter, { catalog: miniAppCatalogByAppKey(miniAppCatalogs, 'laundry') }))
      : laundryActivities;
    const adaptedTransportActivities = transportAdapter
      ? transportRequests.map(request => miniAppToGuestActivity(request, transportAdapter, { catalog: miniAppCatalogByAppKey(miniAppCatalogs, 'transport') }))
      : transportActivities;
    const adaptedMaintenanceActivities = maintenanceAdapter
      ? maintenanceTickets.map(ticket => miniAppToGuestActivity(ticket, maintenanceAdapter, { catalog: miniAppCatalogByAppKey(miniAppCatalogs, 'maintenance') }))
      : maintenanceActivities;
    const adaptedLostFoundActivities = lostFoundAdapter
      ? lostFoundCases.map(item => miniAppToGuestActivity(item, lostFoundAdapter, { catalog: miniAppCatalogByAppKey(miniAppCatalogs, 'lost_found') }))
      : [];

    return [...serviceActivities, ...adaptedFoodActivities, ...adaptedLaundryActivities, ...adaptedTransportActivities, ...adaptedMaintenanceActivities, ...adaptedLostFoundActivities]
      .sort((a, b) => new Date(b.updatedAt ?? b.createdAt).getTime() - new Date(a.updatedAt ?? a.createdAt).getTime())
      .slice(0, 80);
  }

  @Patch('hotel/transport-requests/:id/cancel')
  @UseGuards(GuestScopeGuard)
  @GuestScope('miniapp:transport:create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tablet hủy yêu cầu đặt xe khi còn giai đoạn sớm' })
  async cancelOwnTransportRequest(
    @Param('id') id: string,
    @Body() body: { sessionId?: string; reason?: string },
    @Request() req: any,
  ) {
    const request = await this.transport.cancelGuestRequest(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
    return { success: true, request };
  }

  @Patch('hotel/maintenance-tickets/:id/cancel')
  @UseGuards(GuestScopeGuard)
  @GuestScope('miniapp:maintenance:create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tablet hủy ticket bảo trì khi còn mới gửi' })
  async cancelOwnMaintenanceTicket(
    @Param('id') id: string,
    @Body() body: { sessionId?: string; reason?: string },
    @Request() req: any,
  ) {
    const ticket = await this.maintenance.cancelGuestTicket(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
    return { success: true, ticket };
  }

  @Patch('hotel/laundry-orders/:id/cancel')
  @UseGuards(GuestScopeGuard)
  @GuestScope('miniapp:laundry:create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tablet hủy order giặt là khi còn mới gửi' })
  async cancelOwnLaundryOrder(
    @Param('id') id: string,
    @Body() body: { sessionId?: string; reason?: string },
    @Request() req: any,
  ) {
    // Tablet gắn phòng huỷ order do chính nó tạo; không nhận sessionId client gửi (laundry A5).
    const order = await this.laundry.cancelGuestOrder(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      locationBound: req.user?.keyType !== 'table_qr' && Boolean(req.user?.context?.roomNumber),
      reason: body.reason,
    });
    return { success: true, order };
  }

  @Patch('hotel/service-submissions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tablet hủy yêu cầu dịch vụ khi còn mới gửi' })
  async cancelOwnServiceSubmission(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Request() req: any,
  ) {
    const submission = await this.hotels.cancelOwnServiceSubmission(
      req.user.hotelId,
      id,
      req.user.keyId,
      body.reason,
    );
    this.appNotifications.notifyServiceSubmissionEvent({
      eventType: 'service.cancelled',
      submission,
      service: submission.service,
      status: 'cancelled',
      actor: { source: 'tablet', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return { success: true, submission };
  }

  @Patch('hotel/service-submissions/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update service submission status by scoped API key' })
  async updateHotelServiceSubmissionStatus(
    @Param('id') id: string,
    @Body() body: { status: string; note?: string },
    @Request() req: any,
  ) {
    this._assertApiKeyScope(req.user, 'service:status:update');
    const status = body.status as any;
    if (!['submitted', 'acknowledged', 'processing', 'completed', 'cancelled', 'sent', 'failed'].includes(status)) {
      throw new BadRequestException('Invalid status');
    }
    const submission = await this.hotels.updateServiceSubmissionStatus(req.user.hotelId, id, status, body.note, {
      source: 'api_key',
      apiKeyId: req.user.keyId,
      apiKeyLabel: req.user.keyLabel,
      apiKeyType: req.user.keyType,
    });
    this.appNotifications.notifyServiceSubmissionEvent({
      eventType: `service.status.${status}`,
      submission,
      service: submission.service,
      status,
      actor: { source: 'api_key', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return { success: true, submission };
  }

  @Post('chat/audio')
  @HttpCode(HttpStatus.OK)
  @ChatThrottle()
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Voice chat qua multipart audio upload' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: {
    file:          { type: 'string', format: 'binary' },
    sessionId:     { type: 'string' },
    hotelId:       { type: 'string' },
    preferredLang: { type: 'string', enum: ['vi','en','zh','ja','ko'] },
  }}})
  async chatAudio(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { sessionId: string; hotelId: string; preferredLang?: string },
    @Request() req: any,
  ) {
    const request: VoiceChatRequest = {
      audioB64:      file.buffer.toString('base64'),
      sessionId:     body.sessionId,
      hotelId:       body.hotelId || req.user?.hotelId,
      preferredLang: body.preferredLang as SupportedLang,
      apiKeyId:      req.user?.keyId,
      apiKeyLabel:   req.user?.keyLabel,
      apiKeyType:    req.user?.keyType,
      apiKeyScopes:  Array.isArray(req.user?.scopes) ? req.user.scopes : [],
      apiKeyContext: req.user?.context ?? {},
    };
    return this.orchestrator.handleVoiceChat(request);
  }

  // ── Session ────────────────────────────────────────────────────────────────

  @Get('session/:sessionId')
  @NoThrottle()
  @ApiOperation({ summary: 'Xem thông tin session (số turns, TTL)' })
  @ApiParam({ name: 'sessionId', type: String })
  getSession(@Param('sessionId') sessionId: string) {
    return this.session.getSessionMeta(sessionId);
  }

  @Delete('session/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @NoThrottle()
  @ApiOperation({ summary: 'Xóa session history' })
  async clearSession(@Param('sessionId') sessionId: string) {
    await this.orchestrator.clearSession(sessionId);
  }

  @Post('session/:sessionId/idle')
  @HttpCode(HttpStatus.OK)
  @NoThrottle()
  @ApiOperation({ summary: 'Đánh dấu session đang idle khi app bị ẩn/thoát' })
  async markIdle(@Param('sessionId') sessionId: string, @Request() req: any) {
    await this.orchestrator.markSessionIdle(req.user?.hotelId, sessionId);
    return { success: true };
  }

  @Post('session/:sessionId/close')
  @HttpCode(HttpStatus.OK)
  @NoThrottle()
  @ApiOperation({ summary: 'Đóng chu trình phục vụ sau khi khách xác nhận' })
  async closeSession(
    @Param('sessionId') sessionId: string,
    @Body() body: { reason?: string },
    @Request() req: any,
  ) {
    const result = await this.orchestrator.closeSession(req.user?.hotelId, sessionId, body.reason ?? 'manual');
    return { success: true, ...result };
  }

  @Post('session/:sessionId/survey')
  @HttpCode(HttpStatus.OK)
  @NoThrottle()
  @ApiOperation({ summary: 'Gửi khảo sát cho session hiện tại' })
  async submitSurvey(
    @Param('sessionId') sessionId: string,
    @Body() body: { score?: number; label?: string; comment?: string },
    @Request() req: any,
  ) {
    const hotelId = req.user?.hotelId;
    const score = Number(body.score ?? 0);
    const result = await this.analytics.submitSurvey(
      hotelId,
      sessionId,
      score,
      body.label,
      body.comment,
    );
    if (hotelId) {
      const hotel = await this.hotels.findBySlug(hotelId).catch(() => null);
      const settings = hotel?.settings ?? {};
      const threshold = Number(settings.surveyLowScoreThreshold ?? settings.survey?.lowScoreThreshold ?? 4);
      const enabled = settings.surveyLowScoreNotificationsEnabled ?? settings.survey?.lowScoreNotificationsEnabled ?? true;
      if (enabled !== false && Number.isFinite(score) && Number.isFinite(threshold) && score < threshold) {
        this.appNotifications.notifyLowSurvey({
          hotelId,
          sessionId,
          score,
          threshold,
          label: body.label,
          comment: body.comment,
          surveyId: result.id,
          departmentKey: settings.surveyLowScoreDepartment ?? settings.survey?.lowScoreDepartment ?? 'frontdesk',
          actor: { source: 'tablet', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
        }).catch(() => null);
      }
    }
    return { success: true, ...result };
  }

  // ── RAG Ingestion ──────────────────────────────────────────────────────────

  @Post('rag/ingest')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:manage')
  @IngestThrottle()
  @ApiOperation({ summary: 'Ingest text chunks vào RAG knowledge base' })
  async ingestDocument(@Body() dto: IngestDocumentDto) {
    const hotelIds = this._resolveTargetHotelIds(dto.hotelId, dto.hotelIds);
    const results = await Promise.all(hotelIds.map(hotelId => {
      const documentId = this._targetDocumentId(dto.documentId, hotelId, hotelIds.length);
      return this.rag.ingestDocument({
        hotelId,
        lang:       dto.lang as SupportedLang | 'all',
        category:   dto.category,
        documentId,
        chunks:     dto.chunks,
        filename:   dto.filename,
      }).then(chunksIngested => ({ hotelId, documentId, chunksIngested }));
    }));
    return {
      success: true,
      chunksIngested: results.reduce((sum, item) => sum + item.chunksIngested, 0),
      documentId: dto.documentId,
      results,
    };
  }

  @Post('rag/ingest/file')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:manage')
  @IngestThrottle()
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Ingest file (pdf/docx/txt/md) vào RAG' })
  @ApiConsumes('multipart/form-data')
  async ingestFile(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: IngestFileDto,
  ) {
    const os   = require('os');
    const fs   = require('fs');
    const path = require('path');
    const tmp  = path.join(os.tmpdir(), file.originalname);
    fs.writeFileSync(tmp, file.buffer);
    try {
      const hotelIds = this._resolveTargetHotelIds(body.hotelId, body.hotelIds);
      const results = await Promise.all(hotelIds.map(hotelId => this.ingestion.ingestFile(tmp, {
        hotelId,
        lang:       body.lang as SupportedLang | 'all',
        category:   body.category,
        documentId: body.documentId ? this._targetDocumentId(body.documentId, hotelId, hotelIds.length) : undefined,
      }).then(result => ({ hotelId, ...result }))));
      return {
        success: true,
        documentId: body.documentId,
        chunksIngested: results.reduce((sum, item) => sum + item.chunksTotal, 0),
        results,
      };
    } finally {
      fs.unlinkSync(tmp);
    }
  }

  @Get('rag/documents')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:read')
  @ApiOperation({ summary: 'List documents in RAG knowledge base' })
  async listDocuments(@Query('hotelId') hotelId: string) {
    const documents = await this.rag.listDocuments(hotelId && hotelId !== 'all' ? hotelId : undefined);
    return { success: true, documents };
  }

  @Get('rag/quality')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:read')
  @ApiOperation({ summary: 'RAG quality / knowledge health report' })
  async ragQuality(
    @Query('hotelId') hotelId?: string,
    @Query('documentId') documentId?: string,
    @Query('minChars') minChars?: string,
    @Query('maxChars') maxChars?: string,
  ) {
    const hotels = await this.hotels.findAll();
    const report = await this.rag.qualityReport({
      hotelId: hotelId && hotelId !== 'all' ? hotelId : undefined,
      documentId: documentId || undefined,
      validHotelIds: hotels.map(hotel => hotel.slug),
      minChars: minChars ? Number(minChars) : undefined,
      maxChars: maxChars ? Number(maxChars) : undefined,
    });
    return { success: true, ...report };
  }

  @Get('rag/document/:documentId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:read')
  @ApiOperation({ summary: 'Get RAG document detail with chunks' })
  async getDocument(@Param('documentId') documentId: string) {
    const document = await this.rag.getDocument(documentId);
    return { success: true, document };
  }

  @Put('rag/document/:documentId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:manage')
  @IngestThrottle()
  @ApiOperation({ summary: 'Update RAG document metadata and chunks' })
  async updateDocument(
    @Param('documentId') documentId: string,
    @Body() dto: UpdateRagDocumentDto,
  ) {
    const chunksIngested = await this.rag.updateDocument(documentId, {
      hotelId: dto.hotelId,
      lang: dto.lang as SupportedLang | 'all',
      category: dto.category,
      filename: dto.filename,
      chunks: dto.chunks,
    });
    return { success: true, documentId, chunksIngested };
  }

  @Post('rag/document/:documentId/clone')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:manage')
  @IngestThrottle()
  @ApiOperation({ summary: 'Clone RAG document to selected hotels' })
  async cloneDocument(
    @Param('documentId') documentId: string,
    @Body() body: { targetHotelIds?: string[] | string },
  ) {
    const targetHotelIds = this._resolveTargetHotelIds(undefined, body.targetHotelIds);
    const hotels = await this.hotels.findAll();
    const baseDocumentId = this._baseDocumentId(documentId, hotels.map(hotel => hotel.slug));
    const results = await this.rag.cloneDocument(documentId, targetHotelIds, baseDocumentId);
    if (results.length === 0) throw new BadRequestException('Document not found or has no chunks');
    return {
      success: true,
      documentId,
      chunksIngested: results.reduce((sum, item) => sum + item.chunksIngested, 0),
      results,
    };
  }

  @Delete('rag/document/:documentId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('knowledge:manage')
  @HttpCode(HttpStatus.OK)
  @IngestThrottle()
  @ApiOperation({ summary: 'Xóa document khỏi RAG knowledge base' })
  async deleteDocument(
    @Param('documentId') documentId: string,
    @Query('hotelId') hotelId?: string,
  ) {
    await this.rag.deleteDocument(documentId, hotelId);
    return { success: true, documentId };
  }

  // ── Health ─────────────────────────────────────────────────────────────────

  @Post('internal-rag/query')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:read')
  @ApiOperation({ summary: 'Search internal RAG for staff/admin' })
  async queryInternalRag(
    @Body() body: { query: string; hotelId?: string; lang?: SupportedLang; department?: string },
    @Request() req: any,
  ) {
    const hotelId = body.hotelId || req.user?.hotelIds?.[0] || req.user?.hotelId;
    if (!hotelId) throw new BadRequestException('hotelId is required');
    const result = await this.rag.search(body.query, body.lang ?? 'vi', hotelId, 'internal', {
      department: body.department,
    });
    return { success: true, hotelId, ...result };
  }

  @Post('internal-rag/answer')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:read')
  @ApiOperation({ summary: 'Answer staff question using only Internal RAG context' })
  async answerInternalRag(
    @Body() body: { query: string; hotelId?: string; lang?: SupportedLang; department?: string },
    @Request() req: any,
  ) {
    const query = body.query?.trim();
    if (!query) throw new BadRequestException('query is required');
    const hotelId = body.hotelId || req.user?.hotelIds?.[0] || req.user?.hotelId;
    if (!hotelId) throw new BadRequestException('hotelId is required');
    const lang = body.lang ?? 'vi';
    const result = await this.rag.search(query, lang, hotelId, 'internal', {
      department: body.department,
    });
    const relatedPeopleByDocumentId = await this._internalRagRelatedPeopleByDocumentId(result.chunks);
    const chunksWithPeople = result.chunks.map(chunk => ({
      ...chunk,
      relatedPeople: relatedPeopleByDocumentId[chunk.documentId] ?? [],
    }));
    const relatedPeopleText = this._formatInternalRagRelatedPeople(relatedPeopleByDocumentId);

    if (result.chunks.length === 0) {
      return {
        success: true,
        hotelId,
        answer: 'Chưa tìm thấy đủ dữ liệu nội bộ để trả lời chắc chắn. Bạn nên hỏi quản lý hoặc bổ sung tài liệu Internal RAG.',
        usedRag: false,
        provider: 'none',
        ...result,
      };
    }

    const prompt = [
      'Bạn là trợ lý hỏi đáp nội bộ cho nhân viên khách sạn.',
      'Chỉ trả lời dựa trên Internal RAG context đã cung cấp.',
      'Không suy đoán, không thêm quy trình không có trong context.',
      'Nếu context chưa đủ, nói rõ chưa đủ dữ liệu nội bộ.',
      'Trả lời ngắn gọn, dễ làm theo, ưu tiên gạch đầu dòng nếu là quy trình.',
      'Nếu context có mục "Người liên quan", phải giữ lại trong câu trả lời.',
      'Không lược bỏ người biên soạn, người review, người đã xử lý hoặc actor nội bộ có trong context.',
      `Câu hỏi nhân viên: ${query}`,
    ].join('\n');
    const llmResult = await this.llm.chat(prompt, lang, chunksWithPeople, []);
    return {
      success: true,
      hotelId,
      answer: this._appendInternalRagRelatedPeople(llmResult.text, relatedPeopleText),
      usedRag: true,
      provider: llmResult.provider,
      ...result,
      chunks: chunksWithPeople,
    };
  }

  @Post('internal-rag/ingest')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:manage')
  @IngestThrottle()
  @ApiOperation({ summary: 'Ingest text chunks into internal RAG' })
  async ingestInternalDocument(@Body() dto: IngestDocumentDto) {
    const hotelIds = dto.hotelScope === 'all' ? ['all'] : this._resolveTargetHotelIds(dto.hotelId, dto.hotelIds);
    const results = await Promise.all(hotelIds.map(hotelId => {
      const documentId = this._targetDocumentId(dto.documentId, hotelId, hotelIds.length);
      return this.rag.ingestDocument({
        hotelId,
        lang:       dto.lang as SupportedLang | 'all',
        category:   dto.category,
        documentId,
        chunks:     dto.chunks,
        filename:   dto.filename,
        scope:      'internal',
        metadata:   this._internalRagMetadata(dto),
      }).then(chunksIngested => ({ hotelId, documentId, chunksIngested }));
    }));
    return {
      success: true,
      chunksIngested: results.reduce((sum, item) => sum + item.chunksIngested, 0),
      documentId: dto.documentId,
      results,
    };
  }

  @Post('internal-rag/ingest/file')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:manage')
  @IngestThrottle()
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Ingest file into internal RAG' })
  @ApiConsumes('multipart/form-data')
  async ingestInternalFile(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: IngestFileDto,
  ) {
    const os   = require('os');
    const fs   = require('fs');
    const path = require('path');
    const tmp  = path.join(os.tmpdir(), file.originalname);
    fs.writeFileSync(tmp, file.buffer);
    try {
      const hotelIds = body.hotelScope === 'all' ? ['all'] : this._resolveTargetHotelIds(body.hotelId, body.hotelIds);
      const results = await Promise.all(hotelIds.map(hotelId => this.ingestion.ingestFile(tmp, {
        hotelId,
        lang:       body.lang as SupportedLang | 'all',
        category:   body.category,
        documentId: body.documentId ? this._targetDocumentId(body.documentId, hotelId, hotelIds.length) : undefined,
        scope:      'internal',
        metadata:   this._internalRagMetadata(body),
      }).then(result => ({ hotelId, ...result }))));
      return {
        success: true,
        documentId: body.documentId,
        chunksIngested: results.reduce((sum, item) => sum + item.chunksTotal, 0),
        results,
      };
    } finally {
      fs.unlinkSync(tmp);
    }
  }

  @Get('internal-rag/documents')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:read')
  @ApiOperation({ summary: 'List internal RAG documents' })
  async listInternalDocuments(@Query('hotelId') hotelId: string) {
    const documents = await this.rag.listDocuments(hotelId || undefined, 'internal');
    return { success: true, documents };
  }

  @Get('internal-rag/quality')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:read')
  @ApiOperation({ summary: 'Internal RAG quality report' })
  async internalRagQuality(
    @Query('hotelId') hotelId?: string,
    @Query('documentId') documentId?: string,
    @Query('minChars') minChars?: string,
    @Query('maxChars') maxChars?: string,
  ) {
    const hotels = await this.hotels.findAll();
    const report = await this.rag.qualityReport({
      hotelId: hotelId && hotelId !== 'all' ? hotelId : undefined,
      documentId: documentId || undefined,
      validHotelIds: hotels.map(hotel => hotel.slug),
      minChars: minChars ? Number(minChars) : undefined,
      maxChars: maxChars ? Number(maxChars) : undefined,
      scope: 'internal',
    });
    return { success: true, ...report };
  }

  @Get('internal-rag/document/:documentId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:read')
  @ApiOperation({ summary: 'Get internal RAG document detail' })
  async getInternalDocument(@Param('documentId') documentId: string) {
    const document = await this.rag.getDocument(documentId, 'internal');
    return { success: true, document };
  }

  @Put('internal-rag/document/:documentId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:manage')
  @IngestThrottle()
  @ApiOperation({ summary: 'Update internal RAG document' })
  async updateInternalDocument(
    @Param('documentId') documentId: string,
    @Body() dto: UpdateRagDocumentDto,
  ) {
    const chunksIngested = await this.rag.updateDocument(documentId, {
      hotelId: dto.hotelId,
      lang: dto.lang as SupportedLang | 'all',
      category: dto.category,
      filename: dto.filename,
      chunks: dto.chunks,
      metadata: this._internalRagMetadata(dto),
    }, 'internal');
    return { success: true, documentId, chunksIngested };
  }

  @Delete('internal-rag/document/:documentId')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('internal_knowledge:manage')
  @HttpCode(HttpStatus.OK)
  @IngestThrottle()
  @ApiOperation({ summary: 'Delete internal RAG document' })
  async deleteInternalDocument(
    @Param('documentId') documentId: string,
    @Query('hotelId') hotelId?: string,
  ) {
    await this.rag.deleteDocument(documentId, hotelId, 'internal');
    return { success: true, documentId };
  }

  @Get('health')
  @Public()
  @NoThrottle()
  @ApiOperation({ summary: 'Health check tất cả services' })
  async health() {
    return this.orchestrator.healthCheck();
  }

  private pickLocalizedText(value: string | Record<string, string> | undefined, lang = 'vi'): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private buildServiceSubmissionSummary(submission: any): string {
    const payload = submission.payload ?? {};
    const fields = submission.service?.formSchema ?? [];
    const getByRole = (role: string) => {
      const field = fields.find((item: any) => item?.role === role);
      return field?.key ? payload[field.key] : undefined;
    };
    return [
      getByRole('guest_name'),
      getByRole('room_number') ? `Phòng ${getByRole('room_number')}` : null,
      getByRole('service_time'),
      getByRole('guest_note'),
    ].filter(Boolean).map(String).join(' · ');
  }

  private _resolveTargetHotelIds(hotelId?: string, hotelIds?: string[] | string): string[] {
    const list = Array.isArray(hotelIds) ? hotelIds : hotelIds ? [hotelIds] : [];
    const targets = [...new Set([...list, hotelId].map(value => value?.trim()).filter(Boolean))];
    if (targets.length === 0) throw new BadRequestException('hotelId or hotelIds is required');
    return targets;
  }

  private _targetDocumentId(documentId: string, hotelId: string, targetCount: number): string {
    if (targetCount <= 1) return documentId;
    return `${documentId}--${hotelId}`;
  }

  private _baseDocumentId(documentId: string, hotelIds: string[]): string {
    const suffix = hotelIds
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .find(hotelId => documentId.endsWith(`--${hotelId}`));
    return suffix ? documentId.slice(0, -(`--${suffix}`).length) : documentId;
  }

  private _internalRagMetadata(dto: IngestDocumentDto | IngestFileDto | UpdateRagDocumentDto) {
    return {
      hotelScope: dto.hotelScope === 'all' ? 'all' as const : 'specific' as const,
      departmentScope: dto.departmentScope === 'specific' ? 'specific' as const : 'all' as const,
      department: dto.department?.trim() || undefined,
      serviceKey: dto.serviceKey?.trim() || undefined,
    };
  }

  private async _internalRagRelatedPeopleByDocumentId(chunks: Array<{ documentId?: string; content?: string }>): Promise<Record<string, string[]>> {
    const documentIds = [...new Set(chunks.map(chunk => chunk.documentId).filter(Boolean))] as string[];
    const entries = await Promise.all(documentIds.map(async documentId => {
      const document = await this.rag.getDocument(documentId, 'internal').catch(() => null);
      const content = document?.chunks?.map(chunk => chunk.content).join('\n\n')
        || chunks.filter(chunk => chunk.documentId === documentId).map(chunk => chunk.content ?? '').join('\n\n');
      return [documentId, this._extractInternalRagRelatedPeople(content)] as const;
    }));
    return Object.fromEntries(entries.filter(([, people]) => people.length > 0));
  }

  private _extractInternalRagRelatedPeople(content: string): string[] {
    const lines: string[] = [];
    const addLine = (line: string) => {
      const cleaned = line.replace(/^[-•]\s*/, '').trim();
      if (!cleaned || cleaned.endsWith(': —') || cleaned.includes(': —')) return;
      if (!lines.includes(cleaned)) lines.push(cleaned);
    };
    const author = content.match(/^Người biên soạn:\s*(.+)$/m)?.[1]?.trim();
    const reviewer = content.match(/^Người review:\s*(.+)$/m)?.[1]?.trim();
    if (author && author !== '—') addLine(`Người biên soạn: ${author}`);
    if (reviewer && reviewer !== '—') addLine(`Người review: ${reviewer}`);
    const section = content.match(/(?:^|\n)## Người liên quan\s*\n([\s\S]*?)(?=\n## |\s*$)/);
    section?.[1]
      ?.split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .forEach(addLine);
    return lines;
  }

  private _formatInternalRagRelatedPeople(relatedPeopleByDocumentId: Record<string, string[]>): string {
    const lines = [...new Set(Object.values(relatedPeopleByDocumentId).flat())];
    return lines.length ? ['Người liên quan:', ...lines.map(line => `- ${line}`)].join('\n') : '';
  }

  private _appendInternalRagRelatedPeople(answer: string, relatedPeopleText: string): string {
    const cleanAnswer = answer?.trim() ?? '';
    if (!relatedPeopleText || /Người liên quan|Người biên soạn|Người review/i.test(cleanAnswer)) return cleanAnswer;
    return `${cleanAnswer}\n\n${relatedPeopleText}`;
  }

  private _assertApiKeyScope(user: any, scope: string) {
    const scopes = Array.isArray(user?.scopes) ? user.scopes : [];
    if (!scopes.includes(scope)) {
      throw new ForbiddenException(`API key missing scope: ${scope}`);
    }
  }

  private miniAppGuestScopes(requiredScopes: any, permissions: any): string[] {
    return Array.isArray(requiredScopes?.guest)
      ? requiredScopes.guest
      : Array.isArray(permissions?.guestScopes)
        ? permissions.guestScopes
        : [];
  }

  private hasMiniAppGuestScopes(requiredScopes: any, permissions: any, scopes: string[]) {
    const required = Array.isArray(requiredScopes?.guest)
      ? requiredScopes.guest
      : Array.isArray(permissions?.guestScopes)
        ? permissions.guestScopes
        : [];
    return required.every((scope: string) => scopes.includes(scope));
  }

  private applyApiKeyContextToPayload(service: ServiceRegistry, payload: Record<string, any>, context?: Record<string, any>): Record<string, any> {
    const next = { ...(payload ?? {}) };
    const fields = service.formSchema ?? [];
    const setIfEmpty = (role: string, value?: string) => {
      if (!value) return;
      const field = fields.find(item => item.role === role);
      if (field?.key && (next[field.key] === undefined || next[field.key] === null || String(next[field.key]).trim() === '')) {
        next[field.key] = value;
      }
    };
    setIfEmpty('room_number', context?.roomNumber);
    setIfEmpty('table_code', context?.tableCode);
    return next;
  }
}
