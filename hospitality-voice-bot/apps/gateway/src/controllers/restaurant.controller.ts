import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Request } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DEFAULT_HOTEL_TIMEZONE, GuestActor, MAX_LINE_QUANTITY, MAX_ORDER_LINES, normalizeTableOrderingMode, RestaurantService } from '@app/restaurant';
import { Public } from '../auth/auth.guard';
import { TableQrThrottle } from '../auth/throttle.decorator';
import { HotelService } from '@app/hotel';
import { VietqrService } from '@app/vietqr';
import { NotificationsService } from '../notifications/notifications.service';

const GUEST_ORDER_SOURCES = ['table', 'online', 'tablet', 'voicebot'] as const;
const FULFILLMENT_TYPES = ['table', 'restaurant', 'room', 'room_delivery', 'dine_in', 'pickup', 'online'] as const;

class CreateFoodOrderItemDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_LINE_QUANTITY) quantity?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsObject() options?: Record<string, any>;
  @IsOptional() @IsUUID() menuId?: string;
}

class CreateFoodOrderMetadataDto {
  @IsOptional() @IsIn(FULFILLMENT_TYPES) fulfillmentType?: (typeof FULFILLMENT_TYPES)[number];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) menuIds?: string[];
}

class CreateFoodOrderDto {
  @IsOptional() @IsString() @MaxLength(64) tableCode?: string;
  @IsOptional() @IsString() @MaxLength(120) guestName?: string;
  @IsOptional() @IsString() @MaxLength(32) guestPhone?: string;
  @IsOptional() @IsString() @MaxLength(32) roomNumber?: string;
  @IsOptional() @IsIn(GUEST_ORDER_SOURCES) source?: (typeof GUEST_ORDER_SOURCES)[number];
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_LINES)
  @ValidateNested({ each: true })
  @Type(() => CreateFoodOrderItemDto)
  items: CreateFoodOrderItemDto[];
  @IsOptional() @ValidateNested() @Type(() => CreateFoodOrderMetadataDto) metadata?: CreateFoodOrderMetadataDto;
}

class OpenTableQrDto {
  @IsString() @MaxLength(100) hotelId: string;
  @IsString() @MaxLength(50) tableCode: string;
  @Type(() => Number) @IsInt() @Min(1) v: number;
  @IsString() @MaxLength(64) sig: string;
}

/** Token mở từ QR bàn sống 15 phút, làm mới bằng chính token (kiểm lại QR còn hiệu lực). */
const TABLE_QR_TOKEN_TTL_SEC = 15 * 60;
const TABLE_QR_GUEST_SCOPES = ['miniapp:food_order:create', 'miniapp:food_order:read'];

class CancelFoodOrderDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

/**
 * API phía khách cho food-order.
 *
 * Quyền xem/huỷ/thanh toán bill: guest token (header `X-Guest-Token`, trả về lúc tạo order)
 * hoặc key gắn cố định với phòng/bàn. Không nhận `tableCode`/`sessionId` trên query làm bằng chứng.
 *
 * Webhook VietQR nằm ở `/v1/vietqr/restaurant/webhook/:hotelId` (route cũ `/v1/restaurant/vietqr/*` đã bỏ).
 */
@ApiTags('Restaurant')
@Controller('v1/restaurant')
export class RestaurantController {
  constructor(
    private readonly restaurant: RestaurantService,
    private readonly hotels: HotelService,
    private readonly vietqr: VietqrService,
    private readonly notifications: NotificationsService,
    private readonly jwt: JwtService,
  ) {}

  /**
   * Khách quét QR bàn (Q25/T2). QR không chứa API key: chỉ `hotelId + tableCode + v + sig`.
   * Trả mini-app token gắn với đúng bàn đó (`apiKeyType = table_qr`). Token này không xem được bill của
   * nhóm khách trước: bill chỉ xem qua guest token trả về lúc đặt món.
   */
  @Public()
  @TableQrThrottle()
  @Post('table-sessions')
  @ApiOperation({ summary: 'Khách quét QR bàn: đổi QR đã ký lấy token đặt món tại bàn' })
  async openTableQr(@Body() dto: OpenTableQrDto) {
    const hotel = await this.hotels.findBySlug(dto.hotelId).catch(() => null);
    if (!hotel) throw new BadRequestException('TABLE_QR_INVALID');
    const table = await this.restaurant.resolveTableQr(hotel.slug, dto.tableCode, dto.v, dto.sig);
    const context = {
      locationType: 'table',
      tableCode: table.tableCode,
      displayLabel: table.label,
      qrVersion: table.qrVersion ?? 1,
    };
    const token = this.jwt.sign({
      typ: 'mini_app_session',
      appKey: 'food_order',
      hotelId: hotel.slug,
      apiKeyId: `table:${table.id}`,
      apiKeyLabel: `QR bàn ${table.label || table.tableCode}`,
      apiKeyType: 'table_qr',
      scopes: TABLE_QR_GUEST_SCOPES,
      context,
    }, { expiresIn: TABLE_QR_TOKEN_TTL_SEC });
    return {
      token,
      tokenType: 'Bearer',
      expiresInSec: TABLE_QR_TOKEN_TTL_SEC,
      appKey: 'food_order',
      hotelId: hotel.slug,
      context,
      tableOrderingMode: normalizeTableOrderingMode(hotel.settings?.restaurant?.tableOrderingMode),
    };
  }

  @Get('menu')
  @ApiOperation({ summary: 'Menu đang áp dụng cho hotel theo API key' })
  async getActiveMenu(@Request() req: any) {
    return this.restaurant.getActiveMenu(req.user.hotelId, await this.hotelTimezone(req.user.hotelId));
  }

  @Get('menus')
  @ApiOperation({ summary: 'Danh sách menu đang bật cho app đặt món' })
  async listMenus(@Request() req: any) {
    return this.restaurant.listEnabledMenusWithEntries(req.user.hotelId, await this.hotelTimezone(req.user.hotelId));
  }

  @Get('promotions')
  @ApiOperation({ summary: 'Danh sách khuyến mãi đang bật cho app đặt món' })
  async listPromotions(@Request() req: any) {
    return this.restaurant.listActivePromotions(req.user.hotelId, await this.hotelTimezone(req.user.hotelId));
  }

  @Get('tables/:tableCode')
  @ApiOperation({ summary: 'Thông tin bàn theo mã bàn' })
  getTable(@Param('tableCode') tableCode: string, @Request() req: any) {
    return this.restaurant.findTableByCode(req.user.hotelId, tableCode);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Khách xem trạng thái order' })
  getOrder(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    return this.restaurant.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
  }

  @Get('dining-sessions/:id')
  @ApiOperation({ summary: 'Khách xem bill gồm nhiều order' })
  getDiningSession(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    return this.restaurant.getGuestDiningSession(req.user.hotelId, id, this.guestActor(req, guestToken));
  }

  @Get('dining-sessions/:id/vietqr')
  @ApiOperation({ summary: 'Khách lấy mã VietQR cho bill nếu hotel đã bật' })
  async getDiningSessionVietqr(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    const [hotel, session] = await Promise.all([
      this.hotels.findBySlug(req.user.hotelId),
      this.restaurant.getGuestDiningSession(req.user.hotelId, id, this.guestActor(req, guestToken)),
    ]);
    const remaining = session.balance.remaining;
    if (remaining <= 0) return { enabled: false, paid: true, overpaid: session.balance.overpaid };
    const paymentRequest = this.vietqr.createPaymentRequest(hotel.settings?.restaurant?.vietqr, {
      amount: remaining,
      currency: session.currency,
      reference: session.sessionCode,
    });
    if (paymentRequest.enabled) {
      const transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId: hotel.slug,
        targetType: 'dining_session',
        targetId: session.id,
        reference: session.sessionCode,
        expectedAmount: remaining,
        currency: session.currency,
        transferContent: paymentRequest.transferContent,
        source: 'vietqr',
        metadata: { tableCode: session.tableCode, roomNumber: session.roomNumber },
      });
      return { ...paymentRequest, transactionId: transaction.id, transactionStatus: transaction.status };
    }
    return paymentRequest;
  }

  @Post('orders/:id/cancel')
  @ApiOperation({ summary: 'Khách huỷ order khi còn mới gửi' })
  async cancelOrder(
    @Param('id') id: string,
    @Body() dto: CancelFoodOrderDto,
    @Headers('x-guest-token') guestToken: string | undefined,
    @Request() req: any,
  ) {
    await this.restaurant.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken));
    const order = await this.restaurant.cancelGuestOrder(
      req.user.hotelId,
      id,
      dto.reason,
      `guest (${req.user?.keyLabel ?? req.user?.keyType ?? 'api-key'})`,
    );
    this.notifications.notifyFoodOrderEvent({
      eventType: 'food_order.cancelled',
      order,
      status: 'cancelled',
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return order;
  }

  @Post('orders')
  @ApiOperation({ summary: 'Khách tạo order món ăn' })
  async createOrder(@Body() dto: CreateFoodOrderDto, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    const context = req.user?.context ?? {};
    // Key gắn phòng/bàn: vị trí lấy từ key, bỏ qua giá trị client gửi.
    // Key không gắn vị trí (QR dùng chung, online): khách được nhập (Q26), số phòng đánh dấu chưa xác thực.
    const keyBound = this.isLocationBound(context);
    const tableCode = keyBound ? context.tableCode || undefined : dto.tableCode?.trim() || undefined;
    const roomNumber = keyBound ? context.roomNumber || undefined : dto.roomNumber?.trim() || undefined;
    const roomVerified = Boolean(context.roomNumber);

    const table = tableCode ? await this.restaurant.findTableByCode(req.user.hotelId, tableCode) : null;
    if (tableCode && !table) throw new BadRequestException('TABLE_NOT_FOUND');

    const joinDiningSessionId = this.restaurant.resolveGuestToken(guestToken) ?? undefined;
    const hotel = await this.hotels.findBySlug(req.user.hotelId).catch(() => null);
    const timezone = hotel?.settings?.timezone || DEFAULT_HOTEL_TIMEZONE;
    // Phí phục vụ/VAT (Q29) chụp vào bill khi bill được tạo.
    const billing = hotel?.settings?.restaurant?.billing ?? null;
    const order = await this.restaurant.createOrder(req.user.hotelId, {
      tableId: table?.id,
      tableCode,
      roomNumber,
      guestName: dto.guestName?.trim() || undefined,
      guestPhone: dto.guestPhone?.trim() || undefined,
      note: dto.note?.trim() || undefined,
      source: dto.source ?? (tableCode ? 'table' : 'online'),
      items: dto.items,
      metadata: {
        fulfillmentType: dto.metadata?.fulfillmentType,
        menuIds: dto.metadata?.menuIds ?? [],
        // sessionId chỉ lấy từ mini-app token đã ký, không lấy từ body.
        sessionId: req.user?.sessionId,
        roomVerified,
        sourceApiKeyId: req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
      },
    }, {
      timezone,
      joinDiningSessionId,
      roomVerified,
      billing,
      // Order bàn của khách: áp dụng chế độ gọi món tại bàn (Q25/T2).
      tableOrderingMode: tableCode ? normalizeTableOrderingMode(hotel?.settings?.restaurant?.tableOrderingMode) : undefined,
    });
    this.notifications.notifyFoodOrderEvent({
      eventType: 'food_order.submitted',
      order,
      status: order.status,
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return {
      ...order,
      // Khách dùng token này để xem/huỷ/thanh toán đúng bill của mình (header X-Guest-Token).
      guestAccessToken: order.diningSessionId ? this.restaurant.guestTokenForSession(order.diningSessionId) : undefined,
    };
  }

  private isLocationBound(context: Record<string, any>) {
    return Boolean(context?.roomNumber || context?.tableCode);
  }

  private guestActor(req: any, guestToken?: string): GuestActor {
    return {
      apiKeyId: req.user?.keyId,
      // Token QR bàn dùng chung cho mọi nhóm khách ngồi bàn đó: không được coi là "gắn vị trí",
      // nếu không thì nhóm sau xem được bill của nhóm trước.
      locationBound: req.user?.keyType !== 'table_qr' && this.isLocationBound(req.user?.context ?? {}),
      guestToken,
    };
  }

  private async hotelTimezone(hotelId: string) {
    const hotel = await this.hotels.findBySlug(hotelId).catch(() => null);
    return hotel?.settings?.timezone || DEFAULT_HOTEL_TIMEZONE;
  }
}
