import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { LaundryService, LaundryServiceType } from '@app/laundry';
import { HotelService } from '@app/hotel';
import { VietqrService } from '@app/vietqr';

class CreateLaundryOrderDto {
  @IsOptional() @IsString() guestName?: string;
  @IsOptional() @IsString() guestPhone?: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() pickupTime?: string;
  @IsOptional() @IsString() deliveryTime?: string;
  @IsOptional() @IsString() note?: string;
  @IsArray() lines: Array<{ itemId: string; priceId?: string; serviceType?: LaundryServiceType; quantity?: number; note?: string }>;
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() metadata?: Record<string, any>;
}

@ApiTags('Laundry')
@Controller('v1/laundry')
export class LaundryController {
  constructor(
    private readonly laundry: LaundryService,
    private readonly hotels: HotelService,
    private readonly vietqr: VietqrService,
  ) {}

  @Get('catalog')
  @ApiOperation({ summary: 'Danh mục giặt là cho khách theo API key' })
  getCatalog(@Request() req: any) {
    return this.laundry.getCatalog(req.user.hotelId);
  }

  @Get('orders/:id/vietqr')
  @ApiOperation({ summary: 'Khách lấy mã VietQR cho order giặt là nếu hotel đã bật' })
  async getOrderVietqr(@Param('id') id: string, @Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    const [hotel, order] = await Promise.all([
      this.hotels.findBySlug(req.user.hotelId),
      this.laundry.getGuestOrder(req.user.hotelId, id, {
        apiKeyId: req.user?.keyId,
        sessionId,
      }),
    ]);
    if (order.paymentStatus === 'paid') return { enabled: false, paid: true };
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
  @ApiOperation({ summary: 'Khách xem trạng thái order giặt là' })
  getOrder(@Param('id') id: string, @Query('sessionId') sessionId: string | undefined, @Request() req: any) {
    return this.laundry.getGuestOrder(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId,
    });
  }

  @Patch('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Khách hủy order giặt là khi còn mới gửi' })
  cancelOrder(@Param('id') id: string, @Body() body: { sessionId?: string; reason?: string }, @Request() req: any) {
    return this.laundry.cancelGuestOrder(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
  }

  @Post('orders')
  @ApiOperation({ summary: 'Khách tạo order giặt là' })
  createOrder(@Body() dto: CreateLaundryOrderDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    return this.laundry.createOrder(req.user.hotelId, {
      ...dto,
      roomNumber: dto.roomNumber || context.roomNumber,
      metadata: {
        ...(dto.metadata ?? {}),
        sessionId: dto.sessionId,
        sourceApiKeyId: req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
        actor: req.user?.keyLabel ?? 'guest',
      },
    });
  }
}
