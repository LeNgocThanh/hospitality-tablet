import { BadRequestException, Body, Controller, ForbiddenException, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Public } from '../auth/auth.guard';
import { TableQrThrottle } from '../auth/throttle.decorator';
import { GuestScope, GuestScopeGuard } from '../auth/guest-scope.guard';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  createLaundryGuestToken,
  LAUNDRY_MAX_LINE_QUANTITY,
  LAUNDRY_MAX_ORDER_LINES,
  LAUNDRY_ORDERABLE_SERVICE_TYPES,
  LaundryGuestActor,
  LaundryInspectionService,
  LaundryService,
  LaundryServiceType,
  listPickupSlots,
  LAUNDRY_MAX_WEIGHT_KG,
  LAUNDRY_MIN_WEIGHT_KG,
  normalizeGuestPhone,
  normalizeLaundrySettings,
  resolvePickupSlot,
  verifyLaundryPublicQr,
} from '@app/laundry';
import { DEFAULT_HOTEL_TIMEZONE } from '@app/restaurant';
import { normalizeHotelBillingPolicy, resolveServiceBilling } from '@app/billing';
import { HotelService } from '@app/hotel';
import { VietqrService } from '@app/vietqr';
import { NotificationsService } from '../notifications/notifications.service';

const LAUNDRY_SERVICE_TYPES: LaundryServiceType[] = LAUNDRY_ORDERABLE_SERVICE_TYPES;

class CreateLaundryOrderLineDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() priceId?: string;
  @IsOptional() @IsIn(LAUNDRY_SERVICE_TYPES) serviceType?: LaundryServiceType;
  @IsOptional() @IsInt() @Min(1) @Max(LAUNDRY_MAX_LINE_QUANTITY) quantity?: number;
  /** Bắt buộc với giá theo kg: số kg ước tính (đợt 2d). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(LAUNDRY_MIN_WEIGHT_KG) @Max(LAUNDRY_MAX_WEIGHT_KG) weightKg?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class OpenLaundryPublicQrDto {
  @IsString() @MaxLength(100) hotelId: string;
  @Type(() => Number) @IsInt() @Min(1) v: number;
  @IsString() @MaxLength(64) sig: string;
}

/** Token QR công khai cho khách ngoài (Q39): chỉ đặt/xem giặt là, 30 phút, không gắn phòng. */
const PUBLIC_QR_KEY_TYPE = 'laundry_public_qr';
const PUBLIC_QR_TOKEN_TTL_SEC = 30 * 60;
const PUBLIC_QR_SCOPES = ['miniapp:laundry:create', 'miniapp:laundry:read'];

class CreateLaundryOrderDto {
  @IsOptional() @IsString() @MaxLength(120) guestName?: string;
  @IsOptional() @IsString() @MaxLength(32) guestPhone?: string;
  @IsOptional() @IsString() @MaxLength(32) roomNumber?: string;
  /** Giờ bắt đầu của một khung lấy đồ trong `catalog.ordering.pickupSlots`; bỏ trống = lấy sớm nhất có thể. */
  @IsOptional() @IsDateString() pickupSlotStart?: string;
  /** Giặt nhanh (phụ phí % theo cấu hình khách sạn). */
  @IsOptional() @IsBoolean() express?: boolean;
  /** Đồng ý để khách sạn tự điều chỉnh giá trong phạm vi `catalog.ordering.priceAdjust` sau kiểm đồ (Q32). */
  @IsOptional() @IsBoolean() acceptPriceAdjust?: boolean;
  /** Ghi vào phòng, trả lúc checkout (chỉ khi key gắn phòng, xem `catalog.ordering.roomCharge`). */
  @IsOptional() @IsIn(['pay_on_delivery', 'room_charge']) paymentPreference?: 'pay_on_delivery' | 'room_charge';
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LAUNDRY_MAX_ORDER_LINES)
  @ValidateNested({ each: true })
  @Type(() => CreateLaundryOrderLineDto)
  lines: CreateLaundryOrderLineDto[];
}

class CancelLaundryOrderDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/** Order ở các trạng thái này không sinh mã VietQR nữa (A7). */
const VIETQR_BLOCKED_STATUSES = ['cancelled'];
const VIETQR_BLOCKED_PAYMENT_STATUSES = ['refunded', 'voided', 'refund_due'];

/**
 * API phía khách cho giặt là.
 *
 * Quyền xem/huỷ/thanh toán order: guest token (header `X-Guest-Token`, trả về lúc tạo order)
 * hoặc key gắn cố định với phòng đã tạo order. Không nhận `sessionId` client gửi làm bằng chứng.
 */
@ApiTags('Laundry')
@UseGuards(GuestScopeGuard)
@Controller('v1/laundry')
export class LaundryController {
  constructor(
    private readonly laundry: LaundryService,
    private readonly hotels: HotelService,
    private readonly vietqr: VietqrService,
    private readonly notifications: NotificationsService,
    private readonly inspection: LaundryInspectionService,
    private readonly jwt: JwtService,
  ) {}

  /**
   * Khách ngoài quét QR công khai của khách sạn (Q39, đợt 2d). QR chỉ chứa `hotelId + v + sig`.
   * Khách sạn tắt khách ngoài hoặc đã đổi QR thì không cấp token.
   */
  @Public()
  @TableQrThrottle()
  @Post('public-sessions')
  @ApiOperation({ summary: 'Khách ngoài quét QR công khai: đổi QR đã ký lấy token đặt giặt là' })
  async openPublicQr(@Body() dto: OpenLaundryPublicQrDto) {
    const hotel = await this.hotels.findBySlug(dto.hotelId).catch(() => null);
    if (!hotel) throw new BadRequestException('LAUNDRY_PUBLIC_QR_INVALID');
    const external = normalizeLaundrySettings(hotel.settings?.laundry).externalGuests;
    if (dto.v !== external.qrVersion || !verifyLaundryPublicQr(hotel.slug, dto.v, dto.sig)) throw new BadRequestException('LAUNDRY_PUBLIC_QR_INVALID');
    if (!external.enabled) throw new ForbiddenException('LAUNDRY_EXTERNAL_DISABLED');
    const context = { locationType: 'public', externalGuest: true, qrVersion: external.qrVersion };
    const token = this.jwt.sign({
      typ: 'mini_app_session',
      appKey: 'laundry',
      hotelId: hotel.slug,
      apiKeyId: 'laundry-public-qr',
      apiKeyLabel: 'QR khách ngoài',
      apiKeyType: PUBLIC_QR_KEY_TYPE,
      scopes: PUBLIC_QR_SCOPES,
      context,
    }, { expiresIn: PUBLIC_QR_TOKEN_TTL_SEC });
    return { token, tokenType: 'Bearer', expiresInSec: PUBLIC_QR_TOKEN_TTL_SEC, appKey: 'laundry', hotelId: hotel.slug, context };
  }

  @Post('orders/:id/revision/accept')
  @GuestScope('miniapp:laundry:create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách đồng ý giá mới sau kiểm đồ (Q32)' })
  async acceptRevision(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    await this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
    await this.inspection.acceptRevision(req.user.hotelId, id, 'guest');
    const order = await this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
    this.notifications.notifyLaundryOrderEvent({
      eventType: 'laundry_order.revision_accepted',
      order,
      status: order.status,
      previousStatus: 'awaiting_guest',
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return order;
  }

  @Post('orders/:id/revision/reject')
  @GuestScope('miniapp:laundry:create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách không đồng ý giá mới: báo staff gọi khách' })
  async rejectRevision(@Param('id') id: string, @Body() dto: CancelLaundryOrderDto, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    await this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
    await this.inspection.rejectRevision(req.user.hotelId, id, { reason: dto.reason, actor: 'guest' });
    const order = await this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
    this.notifications.notifyLaundryOrderEvent({
      eventType: 'laundry_order.revision_rejected',
      order,
      status: order.status,
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return order;
  }

  @GuestScope('miniapp:laundry:read')
  @Get('catalog')
  @ApiOperation({ summary: 'Danh mục giặt là cho khách theo API key, kèm tuỳ chọn giặt nhanh và khung giờ lấy đồ' })
  async getCatalog(@Request() req: any) {
    const [catalog, { settings, timeZone, billing, policy }] = await Promise.all([
      this.laundry.getCatalog(req.user.hotelId),
      this.orderingContext(req.user.hotelId),
    ]);
    return {
      ...catalog,
      ordering: {
        express: settings.express,
        cutoffTime: settings.schedule.cutoffTime,
        returnTime: settings.schedule.returnTime,
        timeZone,
        pickupSlots: listPickupSlots(settings, new Date(), timeZone),
        /** Giá đã gồm VAT hay cộng thêm, phí phục vụ (Q36). */
        billing: { serviceChargePercent: billing.serviceChargePercent, vatPercent: billing.vatPercent, pricesIncludeVat: billing.pricesIncludeVat },
        /** Ghi vào phòng chỉ khi key gắn phòng (phòng đã xác thực). */
        roomCharge: { available: policy.roomCharge.enabled && this.roomBound(req) },
        /** Phạm vi khách sạn được tự điều chỉnh giá sau kiểm đồ (Q32); 0 = không dùng. */
        priceAdjust: settings.priceAdjust,
        /** Mở bằng QR khách ngoài: bắt buộc tên + số điện thoại, không có số phòng (Q39). */
        externalGuest: this.isExternal(req),
      },
    };
  }

  @GuestScope('miniapp:laundry:read')
  @Get('orders/:id/vietqr')
  @ApiOperation({ summary: 'Khách lấy mã VietQR cho order giặt là nếu hotel đã bật' })
  async getOrderVietqr(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    const [hotel, order] = await Promise.all([
      this.hotels.findBySlug(req.user.hotelId),
      this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken)),
    ]);
    if (order.paymentStatus === 'paid' || order.paymentStatus === 'room_charged') return { enabled: false, paid: true };
    if (VIETQR_BLOCKED_STATUSES.includes(order.status) || VIETQR_BLOCKED_PAYMENT_STATUSES.includes(order.paymentStatus ?? '')) {
      return { enabled: false, reason: 'LAUNDRY_ORDER_NOT_PAYABLE' };
    }
    // Đợt 2b: QR theo số còn thiếu (đã trả một phần thì chỉ chuyển phần còn lại).
    const remaining = order.balance?.remaining ?? 0;
    if (!(remaining > 0)) return { enabled: false, reason: 'LAUNDRY_ORDER_NOT_PAYABLE' };
    const config = {
      ...(hotel.settings?.laundry?.vietqr ?? {}),
      descriptionPrefix: hotel.settings?.laundry?.vietqr?.descriptionPrefix ?? 'LAUNDRY',
    };
    const paymentRequest = this.vietqr.createPaymentRequest(config, {
      amount: remaining,
      currency: order.currency,
      reference: order.orderCode,
    });
    if (paymentRequest.enabled) {
      const transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId: hotel.slug,
        targetType: 'laundry_order',
        targetId: order.id,
        reference: order.orderCode,
        expectedAmount: remaining,
        currency: order.currency,
        transferContent: paymentRequest.transferContent,
        source: 'vietqr',
        metadata: { orderCode: order.orderCode, roomNumber: order.roomNumber },
      });
      return { ...paymentRequest, transactionId: transaction.id, transactionStatus: transaction.status };
    }
    return paymentRequest;
  }

  @Get('orders/:id')
  @GuestScope('miniapp:laundry:read')
  @ApiOperation({ summary: 'Khách xem trạng thái order giặt là' })
  getOrder(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    return this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
  }

  @Patch('orders/:id/cancel')
  @GuestScope('miniapp:laundry:create')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách hủy order giặt là khi còn mới gửi' })
  async cancelOrder(
    @Param('id') id: string,
    @Body() dto: CancelLaundryOrderDto,
    @Headers('x-guest-token') guestToken: string | undefined,
    @Request() req: any,
  ) {
    const order = await this.laundry.cancelGuestOrder(req.user.hotelId, id, {
      ...this.guestActor(req, guestToken),
      reason: dto.reason?.trim() || undefined,
    });
    this.notifications.notifyLaundryOrderEvent({
      eventType: 'laundry_order.cancelled',
      order,
      status: 'cancelled',
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return order;
  }

  @Post('orders')
  @GuestScope('miniapp:laundry:create')
  @ApiOperation({ summary: 'Khách tạo order giặt là' })
  async createOrder(@Body() dto: CreateLaundryOrderDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    // Key gắn phòng: phòng lấy từ key, bỏ qua giá trị client gửi (A2).
    // Key không gắn phòng: khách tự nhập, đánh dấu chưa xác thực. Khách ngoài: không có phòng.
    const external = this.isExternal(req);
    const roomBound = this.roomBound(req);
    const roomNumber = external ? undefined : roomBound ? `${context.roomNumber}` : dto.roomNumber?.trim() || undefined;
    const { settings, timeZone, billing, policy } = await this.orderingContext(req.user.hotelId);
    let guestPhone = dto.guestPhone?.trim() || undefined;
    if (external) {
      // Q39: khách sạn có thể đã tắt khách ngoài sau khi token được cấp.
      if (!settings.externalGuests.enabled) throw new ForbiddenException('LAUNDRY_EXTERNAL_DISABLED');
      if (!dto.guestName?.trim()) throw new BadRequestException('LAUNDRY_GUEST_NAME_REQUIRED');
      guestPhone = normalizeGuestPhone(dto.guestPhone) ?? undefined;
      if (!guestPhone) throw new BadRequestException('LAUNDRY_GUEST_PHONE_REQUIRED');
      if (dto.paymentPreference === 'room_charge') throw new BadRequestException('ROOM_CHARGE_NOT_AVAILABLE');
      const open = await this.laundry.countOpenExternalOrders(req.user.hotelId, guestPhone);
      if (open >= settings.externalGuests.maxOpenOrdersPerPhone) throw new BadRequestException('LAUNDRY_EXTERNAL_LIMIT_REACHED');
    }
    if (dto.paymentPreference === 'room_charge' && !(roomBound && policy.roomCharge.enabled)) throw new BadRequestException('ROOM_CHARGE_NOT_AVAILABLE');
    const now = new Date();
    const pickupSlot = dto.pickupSlotStart ? resolvePickupSlot(settings, dto.pickupSlotStart, now, timeZone) : null;
    if (dto.pickupSlotStart && !pickupSlot) throw new BadRequestException('LAUNDRY_PICKUP_SLOT_INVALID');
    const order = await this.laundry.createOrder(req.user.hotelId, {
      guestName: dto.guestName?.trim() || undefined,
      guestPhone,
      roomNumber,
      note: dto.note?.trim() || undefined,
      lines: dto.lines,
      metadata: {
        // sessionId chỉ lấy từ mini-app token đã ký, không lấy từ body.
        sessionId: req.user?.sessionId,
        roomVerified: roomBound,
        externalGuest: external || undefined,
        // Token QR khách ngoài dùng chung cho mọi người: không lưu làm nguồn để tra order theo nguồn.
        sourceApiKeyId: external ? undefined : req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
        actor: req.user?.keyLabel ?? 'guest',
      },
    }, { express: dto.express === true, pickupSlot, settings, timeZone, now, billing, paymentPreference: dto.paymentPreference, acceptPriceAdjust: dto.acceptPriceAdjust === true });
    this.notifications.notifyLaundryOrderEvent({
      eventType: 'laundry_order.submitted',
      order,
      status: order.status,
      timeZone,
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return {
      ...order,
      // Khách dùng token này để xem/huỷ/thanh toán đúng order của mình (header X-Guest-Token).
      guestAccessToken: createLaundryGuestToken(order.id),
    };
  }

  private async orderingContext(hotelId: string) {
    const hotel = await this.hotels.findBySlug(hotelId).catch(() => null);
    return {
      settings: normalizeLaundrySettings(hotel?.settings?.laundry),
      timeZone: hotel?.settings?.timezone || DEFAULT_HOTEL_TIMEZONE,
      billing: resolveServiceBilling(hotel?.settings, 'laundry'),
      policy: normalizeHotelBillingPolicy(hotel?.settings),
    };
  }

  /** Key/token gắn cố định với phòng (không phải QR bàn/QR khách ngoài): phòng lấy từ key là phòng đã xác thực. */
  private roomBound(req: any) {
    return !['table_qr', PUBLIC_QR_KEY_TYPE].includes(req.user?.keyType) && Boolean(req.user?.context?.roomNumber);
  }

  private isExternal(req: any) {
    return req.user?.keyType === PUBLIC_QR_KEY_TYPE;
  }

  private guestActor(req: any, guestToken?: string): LaundryGuestActor {
    return {
      apiKeyId: req.user?.keyId,
      // Token QR bàn không bao giờ tới được đây (GuestScope), nhưng vẫn loại trừ cho chắc.
      locationBound: this.roomBound(req),
      guestToken,
    };
  }
}
