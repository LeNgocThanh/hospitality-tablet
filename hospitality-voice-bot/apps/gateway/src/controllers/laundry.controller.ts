import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { GuestScope, GuestScopeGuard } from '../auth/guest-scope.guard';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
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
  LaundryGuestActor,
  LaundryService,
  LaundryServiceType,
} from '@app/laundry';
import { HotelService } from '@app/hotel';
import { VietqrService } from '@app/vietqr';

const LAUNDRY_SERVICE_TYPES: LaundryServiceType[] = ['wash', 'dry_clean', 'iron', 'wash_iron', 'express'];

class CreateLaundryOrderLineDto {
  @IsUUID() itemId: string;
  @IsOptional() @IsUUID() priceId?: string;
  @IsOptional() @IsIn(LAUNDRY_SERVICE_TYPES) serviceType?: LaundryServiceType;
  @IsOptional() @IsInt() @Min(1) @Max(LAUNDRY_MAX_LINE_QUANTITY) quantity?: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class CreateLaundryOrderDto {
  @IsOptional() @IsString() @MaxLength(120) guestName?: string;
  @IsOptional() @IsString() @MaxLength(32) guestPhone?: string;
  @IsOptional() @IsString() @MaxLength(32) roomNumber?: string;
  @IsOptional() @IsString() @MaxLength(64) pickupTime?: string;
  @IsOptional() @IsString() @MaxLength(64) deliveryTime?: string;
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
const VIETQR_BLOCKED_PAYMENT_STATUSES = ['refunded', 'voided'];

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
  ) {}

  @GuestScope('miniapp:laundry:read')
  @Get('catalog')
  @ApiOperation({ summary: 'Danh mục giặt là cho khách theo API key' })
  getCatalog(@Request() req: any) {
    return this.laundry.getCatalog(req.user.hotelId);
  }

  @GuestScope('miniapp:laundry:read')
  @Get('orders/:id/vietqr')
  @ApiOperation({ summary: 'Khách lấy mã VietQR cho order giặt là nếu hotel đã bật' })
  async getOrderVietqr(@Param('id') id: string, @Headers('x-guest-token') guestToken: string | undefined, @Request() req: any) {
    const [hotel, order] = await Promise.all([
      this.hotels.findBySlug(req.user.hotelId),
      this.laundry.getGuestOrder(req.user.hotelId, id, this.guestActor(req, guestToken)),
    ]);
    if (order.paymentStatus === 'paid') return { enabled: false, paid: true };
    if (VIETQR_BLOCKED_STATUSES.includes(order.status) || VIETQR_BLOCKED_PAYMENT_STATUSES.includes(order.paymentStatus ?? '')) {
      return { enabled: false, reason: 'LAUNDRY_ORDER_NOT_PAYABLE' };
    }
    if (!(Number(order.total) > 0)) return { enabled: false, reason: 'LAUNDRY_ORDER_NOT_PAYABLE' };
    const config = {
      ...(hotel.settings?.laundry?.vietqr ?? {}),
      descriptionPrefix: hotel.settings?.laundry?.vietqr?.descriptionPrefix ?? 'LAUNDRY',
    };
    const paymentRequest = this.vietqr.createPaymentRequest(config, {
      amount: order.total,
      currency: order.currency,
      reference: order.orderCode,
    });
    if (paymentRequest.enabled) {
      const transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId: hotel.slug,
        targetType: 'laundry_order',
        targetId: order.id,
        reference: order.orderCode,
        expectedAmount: order.total,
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
  cancelOrder(
    @Param('id') id: string,
    @Body() dto: CancelLaundryOrderDto,
    @Headers('x-guest-token') guestToken: string | undefined,
    @Request() req: any,
  ) {
    return this.laundry.cancelGuestOrder(req.user.hotelId, id, {
      ...this.guestActor(req, guestToken),
      reason: dto.reason?.trim() || undefined,
    });
  }

  @Post('orders')
  @GuestScope('miniapp:laundry:create')
  @ApiOperation({ summary: 'Khách tạo order giặt là' })
  async createOrder(@Body() dto: CreateLaundryOrderDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    // Key gắn phòng: phòng lấy từ key, bỏ qua giá trị client gửi (A2).
    // Key không gắn phòng: khách tự nhập, đánh dấu chưa xác thực.
    const roomBound = Boolean(context.roomNumber);
    const roomNumber = roomBound ? `${context.roomNumber}` : dto.roomNumber?.trim() || undefined;
    const order = await this.laundry.createOrder(req.user.hotelId, {
      guestName: dto.guestName?.trim() || undefined,
      guestPhone: dto.guestPhone?.trim() || undefined,
      roomNumber,
      pickupTime: dto.pickupTime?.trim() || undefined,
      deliveryTime: dto.deliveryTime?.trim() || undefined,
      note: dto.note?.trim() || undefined,
      lines: dto.lines,
      metadata: {
        // sessionId chỉ lấy từ mini-app token đã ký, không lấy từ body.
        sessionId: req.user?.sessionId,
        roomVerified: roomBound,
        sourceApiKeyId: req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
        actor: req.user?.keyLabel ?? 'guest',
      },
    });
    return {
      ...order,
      // Khách dùng token này để xem/huỷ/thanh toán đúng order của mình (header X-Guest-Token).
      guestAccessToken: createLaundryGuestToken(order.id),
    };
  }

  private guestActor(req: any, guestToken?: string): LaundryGuestActor {
    return {
      apiKeyId: req.user?.keyId,
      // Token QR bàn không bao giờ tới được đây (GuestScope), nhưng vẫn loại trừ cho chắc.
      locationBound: req.user?.keyType !== 'table_qr' && Boolean(req.user?.context?.roomNumber),
      guestToken,
    };
  }
}
