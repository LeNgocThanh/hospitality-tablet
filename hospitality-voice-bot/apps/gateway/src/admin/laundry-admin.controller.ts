import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { BILLING_PERMISSIONS, normalizeHotelBillingPolicy, SERVICE_MONEY_METHODS, ServicePaymentMethod } from '@app/billing';
import { HotelService } from '@app/hotel';
import { ApprovalLimit, LAUNDRY_PRICE_UNITS, LaundryPriceUnit, signLaundryPublicQr, normalizeLaundrySettings, LAUNDRY_INCIDENT_STATUSES, LAUNDRY_MANUAL_STATUSES, LAUNDRY_ORDERABLE_SERVICE_TYPES, LaundryIncidentStatus, LaundryInspectionService, LAUNDRY_PAYMENT_STATUSES, LaundryOrderStatus, LaundryPaymentStatus, LaundryService, LaundryServiceType } from '@app/laundry';
import { VietqrService } from '@app/vietqr';
import { PaymentTransactionStatus } from '@app/vietqr/entities/payment-transaction.entity';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActor, buildAuditActorLabel } from './audit-actor';
import { NotificationsService } from '../notifications/notifications.service';
import { uploadToCloudinary } from '../common/cloudinary-upload';
import {
  CreateLaundryIncidentDto,
  LaundryInspectionDto,
  LaundryInspectionFacade,
  ResolveLaundryIncidentDto,
  UpdateLaundryIncidentDto,
} from '../controllers/laundry-inspection.facade';

class LaundryCategoryDto {
  @IsString() key: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() priority?: number;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class LaundryItemDto {
  @IsString() sku: string;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() tags?: string[];
  @IsOptional() enabled?: boolean;
  @IsOptional() available?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class LaundryPriceDto {
  @IsString() itemId: string;
  @IsString()
  // Giặt nhanh không còn là loại giặt (Q33): là tuỳ chọn của order, phụ phí % trong settings.
  @IsIn(LAUNDRY_ORDERABLE_SERVICE_TYPES)
  serviceType: LaundryServiceType;
  @IsOptional() price?: string | number;
  /** Theo món (mặc định) hoặc theo kg (Q31, đợt 2d). */
  @IsOptional() @IsIn(LAUNDRY_PRICE_UNITS) unit?: LaundryPriceUnit;
  /** Số kg tối thiểu tính tiền (chỉ giá theo kg); null = bỏ mức tối thiểu. */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100) minWeightKg?: number | null;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateLaundryOrderStatusDto {
  @IsString()
  // `awaiting_guest` chỉ vào qua bước kiểm đồ (2c), không chọn tay.
  @IsIn(LAUNDRY_MANUAL_STATUSES)
  status: LaundryOrderStatus;
  @IsOptional() @IsString() note?: string;
}

/** Thu tiền (đợt 2b): ghi một dòng vào sổ. Không có `amount` thì thu đúng số còn thiếu. */
class RecordLaundryPaymentDto {
  @IsOptional() @Type(() => Number) @IsNumber() @IsPositive() amount?: number;
  @IsString() @IsIn(SERVICE_MONEY_METHODS) method: ServicePaymentMethod;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Hoàn tiền: bắt buộc lý do; `voidPaymentId` để huỷ đúng một khoản thu nhập nhầm. */
class RefundLaundryPaymentDto {
  @IsOptional() @Type(() => Number) @IsNumber() @IsPositive() amount?: number;
  @IsOptional() @IsUUID() voidPaymentId?: string;
  @IsOptional() @IsString() @IsIn(SERVICE_MONEY_METHODS) method?: ServicePaymentMethod;
  @IsString() @MaxLength(500) reason: string;
}

class RoomChargeLaundryDto {
  /** Staff xác nhận khách đang ở phòng ghi trên order (khi order không đặt từ key gắn phòng). */
  @IsOptional() @IsBoolean() verifyRoom?: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class ReasonDto {
  @IsString() @MaxLength(500) reason: string;
}

class ConfirmPaymentTransactionDto {
  @IsOptional() @IsString() note?: string;
  /** Khách chuyển thiếu mà vẫn coi là đã trả đủ: staff phải chọn rõ (C1). */
  @IsOptional() @IsBoolean() acceptShortfall?: boolean;
}

@ApiTags('Laundry Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('miniapp:laundry:read')
@Controller('v1/admin/hotels/:slug/laundry')
export class LaundryAdminController {
  constructor(
    private readonly laundry: LaundryService,
    private readonly vietqr: VietqrService,
    private readonly notifications: NotificationsService,
    private readonly hotels: HotelService,
    private readonly inspectionFacade: LaundryInspectionFacade,
    private readonly inspection: LaundryInspectionService,
  ) {}

  // ─── Kiểm đồ, sự cố, bồi thường (đợt 2c) ────────────────────────────────────

  @Post('orders/:id/inspection')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Kiểm đồ: sửa dòng, tình trạng/ảnh; vượt phạm vi giá thì chờ khách xác nhận' })
  inspectOrder(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: LaundryInspectionDto, @Request() req: any) {
    return this.inspectionFacade.inspect(slug, id, dto, buildAuditActorLabel(req.user), buildAuditActor(req.user));
  }

  // ─── QR khách ngoài (Q39, đợt 2d) ──────────────────────────────────────────

  @Get('public-qr')
  @RequirePermissions('miniapp:laundry:manage')
  @ApiOperation({ summary: 'Tham số QR công khai cho khách ngoài (không chứa API key)' })
  async publicQr(@Param('slug') slug: string) {
    const hotel = await this.hotels.findBySlug(slug);
    const external = normalizeLaundrySettings(hotel.settings?.laundry).externalGuests;
    return { hotelId: hotel.slug, v: external.qrVersion, sig: signLaundryPublicQr(hotel.slug, external.qrVersion), enabled: external.enabled };
  }

  @Post('public-qr/rotate')
  @RequirePermissions('miniapp:laundry:manage')
  @ApiOperation({ summary: 'Đổi QR khách ngoài: mọi QR đã in trước đó hết hiệu lực' })
  async rotatePublicQr(@Param('slug') slug: string) {
    const hotel = await this.hotels.findBySlug(slug);
    const external = normalizeLaundrySettings(hotel.settings?.laundry).externalGuests;
    const version = external.qrVersion + 1;
    await this.hotels.updateSettings(slug, { laundry: { externalGuests: { qrVersion: version } } });
    return { hotelId: hotel.slug, v: version, sig: signLaundryPublicQr(hotel.slug, version), enabled: external.enabled };
  }

  @Post('media/upload')
  @RequirePermissions('miniapp:laundry:status:update')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Upload ảnh tình trạng đồ / sự cố giặt là' })
  uploadMedia(@Param('slug') slug: string, @UploadedFile() file: Express.Multer.File) {
    return uploadToCloudinary(file, { hotelId: slug, kind: 'laundry' });
  }

  @Get('incidents')
  @ApiOperation({ summary: 'Biên bản sự cố giặt là' })
  listIncidents(@Param('slug') slug: string, @Query('orderId') orderId?: string, @Query('status') status?: LaundryIncidentStatus) {
    const filter = status && LAUNDRY_INCIDENT_STATUSES.includes(status) ? status : undefined;
    return this.inspection.listIncidents(slug, { orderId: orderId || undefined, status: filter });
  }

  @Post('orders/:id/incidents')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Lập biên bản sự cố (hư hỏng/thất lạc)' })
  createIncident(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: CreateLaundryIncidentDto, @Request() req: any) {
    return this.inspectionFacade.createIncident(slug, id, dto, buildAuditActorLabel(req.user), buildAuditActor(req.user));
  }

  @Patch('incidents/:id')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Cập nhật biên bản sự cố (đang xử lý / bỏ qua / thêm ảnh, ghi chú)' })
  updateIncident(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateLaundryIncidentDto, @Request() req: any) {
    return this.inspectionFacade.updateIncident(slug, id, dto, buildAuditActorLabel(req.user));
  }

  @Post('incidents/:id/resolve')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Giải quyết sự cố, có thể kèm bồi thường (ghi vào sổ)' })
  async resolveIncident(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: ResolveLaundryIncidentDto, @Request() req: any) {
    const incident = await this.inspectionFacade.resolveIncident(slug, id, dto, buildAuditActorLabel(req.user), threshold => laundryApprovalLimit(req.user, threshold));
    if (incident) {
      const order = await this.laundry.getOrder(slug, incident.orderId);
      this.notifications.notifyLaundryOrderEvent({ eventType: 'laundry_order.incident_resolved', order, status: order.status, actor: buildAuditActor(req.user) }).catch(() => {});
    }
    return incident;
  }

  @Get('categories')
  @ApiOperation({ summary: 'Danh sách nhóm đồ giặt là' })
  listCategories(@Param('slug') slug: string) {
    return this.laundry.listCategories(slug);
  }

  @Post('categories')
  @RequirePermissions('miniapp:laundry:manage')
  createCategory(@Param('slug') slug: string, @Body() dto: LaundryCategoryDto) {
    return this.laundry.saveCategory(slug, dto);
  }

  @Put('categories/:id')
  @RequirePermissions('miniapp:laundry:manage')
  updateCategory(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: LaundryCategoryDto) {
    return this.laundry.updateCategory(slug, id, dto);
  }

  @Delete('categories/:id')
  @RequirePermissions('miniapp:laundry:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteCategory(@Param('slug') slug: string, @Param('id') id: string) {
    return this.laundry.deleteCategory(slug, id);
  }

  @Get('items')
  @ApiOperation({ summary: 'Danh sách loại quần áo/đồ giặt' })
  listItems(@Param('slug') slug: string) {
    return this.laundry.listItems(slug);
  }

  @Post('items')
  @RequirePermissions('miniapp:laundry:manage')
  createItem(@Param('slug') slug: string, @Body() dto: LaundryItemDto) {
    return this.laundry.saveItem(slug, dto);
  }

  @Put('items/:id')
  @RequirePermissions('miniapp:laundry:manage')
  updateItem(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: LaundryItemDto) {
    return this.laundry.updateItem(slug, id, dto);
  }

  @Delete('items/:id')
  @RequirePermissions('miniapp:laundry:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteItem(@Param('slug') slug: string, @Param('id') id: string) {
    return this.laundry.deleteItem(slug, id);
  }

  @Get('prices')
  @ApiOperation({ summary: 'Bảng giá giặt là' })
  listPrices(@Param('slug') slug: string) {
    return this.laundry.listPrices(slug);
  }

  @Post('prices')
  @RequirePermissions('miniapp:laundry:manage')
  createPrice(@Param('slug') slug: string, @Body() dto: LaundryPriceDto) {
    return this.laundry.savePrice(slug, this.pricePayload(dto));
  }

  @Put('prices/:id')
  @RequirePermissions('miniapp:laundry:manage')
  updatePrice(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: LaundryPriceDto) {
    return this.laundry.updatePrice(slug, id, this.pricePayload(dto));
  }

  @Delete('prices/:id')
  @RequirePermissions('miniapp:laundry:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  deletePrice(@Param('slug') slug: string, @Param('id') id: string) {
    return this.laundry.deletePrice(slug, id);
  }

  @Get('orders')
  @ApiOperation({ summary: 'Danh sách order giặt là' })
  async listOrders(@Param('slug') slug: string, @Query('status') status?: LaundryOrderStatus, @Query('from') from?: string, @Query('to') to?: string) {
    return this.laundry.listOrders(slug, { status, from, to, timeZone: await this.timeZone(slug) });
  }

  @Get('bills')
  @ApiOperation({ summary: 'Danh sách bill giặt là' })
  async listBills(
    @Param('slug') slug: string,
    @Query('paymentStatus') paymentStatus?: LaundryPaymentStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const filter = paymentStatus && LAUNDRY_PAYMENT_STATUSES.includes(paymentStatus) ? paymentStatus : undefined;
    return this.laundry.listBills(slug, { paymentStatus: filter, from, to, timeZone: await this.timeZone(slug) });
  }

  @Get('reports/summary')
  @ApiOperation({ summary: 'Báo cáo tổng hợp giặt là' })
  async getReport(@Param('slug') slug: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.laundry.getReport(slug, from, to, await this.timeZone(slug));
  }

  @Get('payment-transactions')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Danh sách giao dịch VietQR/payment giặt là' })
  listPaymentTransactions(
    @Param('slug') slug: string,
    @Query('status') status?: PaymentTransactionStatus,
    @Query('limit') limit?: string,
  ) {
    return this.vietqr.listTransactions(slug, { status, targetType: 'laundry_order', limit: Number(limit ?? 100) });
  }

  @Post('payment-transactions/:id/confirm')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Xác nhận tay giao dịch thanh toán giặt là' })
  async confirmPaymentTransaction(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body() dto: ConfirmPaymentTransactionDto,
    @Request() req: any,
  ) {
    const actor = buildAuditActorLabel(req.user);
    const current = await this.vietqr.findTransaction(slug, id);
    if (!current || current.targetType !== 'laundry_order') throw new BadRequestException('PAYMENT_TRANSACTION_NOT_FOUND');
    const summary = await this.laundry.getPaymentSummary(slug, current.targetId);
    // Webhook đã ghi tiền vào sổ (theo mã giao dịch ngân hàng) thì không ghi lại.
    const alreadyRecorded = current.providerTransactionId
      ? Boolean(await this.laundry.findPaymentByQrReference(slug, current.providerTransactionId))
      : false;
    const settlement = laundryManualSettlement(summary, current.receivedAmount, alreadyRecorded);
    // C1: tiền nhận thiếu thì không tự coi là đủ; staff phải chọn chấp nhận thiếu.
    if (settlement.shortfall > 0 && !dto.acceptShortfall) throw new BadRequestException('PAYMENT_AMOUNT_SHORT');
    if (settlement.record > 0) {
      await this.laundry.recordPayment(slug, current.targetId, {
        amount: settlement.record,
        method: 'qr',
        reference: current.providerTransactionId || `manual:${current.id}`,
        note: dto.note || current.note,
        actor,
        metadata: { paymentTransactionId: current.id, confirmedManually: true },
      });
    }
    if (settlement.shortfall > 0) {
      await this.laundry.writeOffShortfall(slug, current.targetId, {
        amount: settlement.shortfall,
        reason: dto.note?.trim() || `Chấp nhận khách chuyển thiếu (giao dịch ${current.reference ?? current.id})`,
        actor,
        approvalLimit: await this.approvalLimit(slug, req.user),
        metadata: { paymentTransactionId: current.id },
      });
    }
    const transaction = await this.vietqr.confirmTransactionManually(slug, id, actor, dto.note);
    const order = await this.laundry.getOrder(slug, current.targetId);
    this.notifyPayment(order, buildAuditActor(req.user));
    return { ...transaction, paymentStatus: order.paymentStatus, recorded: settlement.record, shortfall: settlement.shortfall, overpaid: settlement.overpaid };
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Chi tiết order giặt là' })
  getOrder(@Param('slug') slug: string, @Param('id') id: string) {
    return this.laundry.getOrder(slug, id);
  }

  @Patch('orders/:id/status')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Cập nhật trạng thái order giặt là' })
  async updateOrderStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateLaundryOrderStatusDto, @Request() req: any) {
    const result = await this.laundry.transitionOrderStatus(slug, id, dto.status, { note: dto.note, actor: buildAuditActorLabel(req.user) });
    if (result.changed) {
      this.notifications.notifyLaundryOrderEvent({
        eventType: dto.status === 'cancelled' ? 'laundry_order.cancelled' : 'laundry_order.status_changed',
        order: result.order,
        status: result.order.status,
        previousStatus: result.previousStatus,
        actor: buildAuditActor(req.user),
      }).catch(() => {});
    }
    return result.order;
  }

  @Post('orders/:id/payments')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Thu tiền order giặt là (ghi vào sổ giao dịch)' })
  async recordPayment(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: RecordLaundryPaymentDto, @Request() req: any) {
    const result = await this.laundry.recordPayment(slug, id, {
      amount: dto.amount,
      method: dto.method,
      reference: dto.reference,
      note: dto.note,
      actor: buildAuditActorLabel(req.user),
      rejectOverBalance: true,
    });
    if (result.status === 'duplicate') throw new BadRequestException('PAYMENT_ALREADY_RECORDED');
    return this.afterPayment(slug, id, req);
  }

  @Post('orders/:id/refunds')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Hoàn tiền / huỷ khoản thu nhập nhầm (bắt buộc lý do)' })
  async refundPayment(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: RefundLaundryPaymentDto, @Request() req: any) {
    await this.laundry.refundPayment(slug, id, {
      amount: dto.amount,
      voidPaymentId: dto.voidPaymentId,
      method: dto.method,
      reason: dto.reason,
      actor: buildAuditActorLabel(req.user),
      approvalLimit: await this.approvalLimit(slug, req.user),
    });
    return this.afterPayment(slug, id, req);
  }

  @Post('orders/:id/room-charge')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Ghi số còn thiếu vào phòng, thu lúc checkout' })
  async chargeToRoom(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: RoomChargeLaundryDto, @Request() req: any) {
    const hotel = await this.hotels.findBySlug(slug);
    await this.laundry.chargeToRoom(slug, id, {
      policy: normalizeHotelBillingPolicy(hotel.settings),
      verifyRoom: dto.verifyRoom === true,
      note: dto.note,
      actor: buildAuditActorLabel(req.user),
    });
    return this.afterPayment(slug, id, req);
  }

  @Post('orders/:id/room-charge/void')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Huỷ khoản ghi phòng còn mở (bắt buộc lý do)' })
  async voidRoomCharge(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: ReasonDto, @Request() req: any) {
    await this.laundry.voidRoomCharge(slug, id, {
      reason: dto.reason,
      actor: buildAuditActorLabel(req.user),
      approvalLimit: await this.approvalLimit(slug, req.user),
    });
    return this.afterPayment(slug, id, req);
  }

  @Post('orders/:id/write-off')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Bỏ phần còn thiếu (chấp nhận khách trả thiếu), bắt buộc lý do' })
  async writeOff(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: ReasonDto, @Request() req: any) {
    await this.laundry.writeOffShortfall(slug, id, {
      reason: dto.reason,
      actor: buildAuditActorLabel(req.user),
      approvalLimit: await this.approvalLimit(slug, req.user),
    });
    return this.afterPayment(slug, id, req);
  }

  private async afterPayment(slug: string, id: string, req: any) {
    const order = await this.laundry.getOrder(slug, id);
    this.notifyPayment(order, buildAuditActor(req.user));
    return order;
  }

  /** Hoàn/điều chỉnh vượt ngưỡng phải có quyền quản lý (`billing:refund:approve`). */
  private async approvalLimit(slug: string, user: any): Promise<ApprovalLimit> {
    return laundryApprovalLimit(user, normalizeHotelBillingPolicy((await this.hotels.findBySlug(slug)).settings).refundApprovalThreshold);
  }

  private async timeZone(slug: string) {
    const hotel = await this.hotels.findBySlug(slug).catch(() => null);
    return hotel?.settings?.timezone || undefined;
  }

  private notifyPayment(order: any, actor: any) {
    this.notifications.notifyLaundryOrderEvent({
      eventType: `laundry_order.payment.${order.paymentStatus ?? 'updated'}`,
      order,
      status: order.status,
      paymentStatus: order.paymentStatus,
      actor,
    }).catch(() => {});
  }

  private pricePayload(dto: LaundryPriceDto) {
    const unit = dto.unit;
    return {
      ...dto,
      price: dto.price !== undefined ? String(dto.price) : undefined,
      // Giá theo món không có kg tối thiểu.
      minWeightKg: unit === 'per_item' ? null : dto.minWeightKg === undefined ? undefined : dto.minWeightKg ? dto.minWeightKg.toFixed(1) : null,
    };
  }
}

/** Người có quyền duyệt (hoặc quản trị nền tảng) không bị giới hạn; người khác bị giới hạn ở ngưỡng. */
export function laundryApprovalLimit(user: any, threshold: number): ApprovalLimit {
  const permissions: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
  if (user?.type === 'env_admin' || permissions.includes('platform:manage') || permissions.includes(BILLING_PERMISSIONS.approveRefund)) return null;
  return threshold;
}

/**
 * Xác nhận tay một giao dịch laundry (đợt 2b):
 * - webhook đã ghi tiền vào sổ → không ghi lại, chỉ xét phần còn thiếu;
 * - chưa ghi, có số tiền thực nhận → ghi đúng số đó;
 * - chưa ghi, không có số tiền (giao dịch `pending`, staff tự đối chiếu sao kê) → ghi đúng số còn thiếu.
 * `shortfall` > 0 thì staff phải chọn chấp nhận thiếu (ghi điều chỉnh).
 */
export function laundryManualSettlement(summary: { remaining: number }, receivedAmount?: string | number | null, alreadyRecorded = false) {
  const remaining = Math.max(0, Number(summary.remaining ?? 0));
  const parsed = receivedAmount === null || receivedAmount === undefined || receivedAmount === '' ? null : Number(receivedAmount);
  const received = parsed !== null && Number.isFinite(parsed) ? parsed : null;
  if (alreadyRecorded) return { record: 0, shortfall: remaining, overpaid: 0 };
  const record = received ?? remaining;
  return {
    record,
    shortfall: Math.max(0, Math.round((remaining - record) * 100) / 100),
    overpaid: Math.max(0, Math.round((record - remaining) * 100) / 100),
  };
}
