import { Body, Controller, Get, Headers, Param, Post, Query, Request } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { RestaurantService } from '@app/restaurant';
import { HotelService } from '@app/hotel';
import { VietqrService } from '@app/vietqr';
import { NotificationsService } from '../notifications/notifications.service';
import { Public } from '../auth/auth.guard';
import { VietqrPaymentWebhookService } from './vietqr-payment-webhook.service';

class CreateFoodOrderDto {
  @IsOptional() @IsString() tableCode?: string;
  @IsOptional() @IsString() guestName?: string;
  @IsOptional() @IsString() guestPhone?: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsString() source?: 'table' | 'online' | 'tablet' | 'voicebot' | 'staff';
  @IsOptional() @IsString() note?: string;
  @IsArray() items: Array<{ itemId: string; quantity?: number; note?: string; options?: Record<string, any>; menuId?: string }>;
  @IsOptional() metadata?: Record<string, any>;
}

class CancelFoodOrderDto {
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsString() sessionId?: string;
  @IsOptional() @IsString() tableCode?: string;
}

class VietqrWebhookDto {
  @IsOptional() amount?: string | number;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() content?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() transactionId?: string;
}

class VietqrReconcileDto {
  @IsOptional() transactions?: Record<string, any>[];
}

@ApiTags('Restaurant')
@Controller('v1/restaurant')
export class RestaurantController {
  constructor(
    private readonly restaurant: RestaurantService,
    private readonly hotels: HotelService,
    private readonly vietqr: VietqrService,
    private readonly notifications: NotificationsService,
    private readonly vietqrWebhook: VietqrPaymentWebhookService,
  ) {}

  @Get('menu')
  @ApiOperation({ summary: 'Menu đang áp dụng cho hotel theo API key' })
  getActiveMenu(@Request() req: any) {
    return this.restaurant.getActiveMenu(req.user.hotelId);
  }

  @Get('menus')
  @ApiOperation({ summary: 'Danh sách menu đang bật cho app đặt món' })
  listMenus(@Request() req: any) {
    return this.restaurant.listEnabledMenusWithEntries(req.user.hotelId);
  }

  @Get('promotions')
  @ApiOperation({ summary: 'Danh sách khuyến mãi đang bật cho app đặt món' })
  listPromotions(@Request() req: any) {
    return this.restaurant.listActivePromotions(req.user.hotelId);
  }

  @Get('tables/:tableCode')
  @ApiOperation({ summary: 'Thông tin bàn theo mã bàn' })
  getTable(@Param('tableCode') tableCode: string, @Request() req: any) {
    return this.restaurant.findTableByCode(req.user.hotelId, tableCode);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Khách xem trạng thái order' })
  getOrder(
    @Param('id') id: string,
    @Query('sessionId') sessionId: string | undefined,
    @Query('tableCode') tableCode: string | undefined,
    @Request() req: any,
  ) {
    return this.restaurant.getGuestOrder(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId,
      tableCode,
    });
  }

  @Get('dining-sessions/:id')
  @ApiOperation({ summary: 'Khach xem bill gom nhieu order' })
  getDiningSession(
    @Param('id') id: string,
    @Query('sessionId') sessionId: string | undefined,
    @Query('tableCode') tableCode: string | undefined,
    @Request() req: any,
  ) {
    return this.restaurant.getGuestDiningSession(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId,
      tableCode,
    });
  }

  @Get('dining-sessions/:id/vietqr')
  @ApiOperation({ summary: 'Khach lay ma VietQR cho bill neu hotel da bat' })
  async getDiningSessionVietqr(
    @Param('id') id: string,
    @Query('sessionId') sessionId: string | undefined,
    @Query('tableCode') tableCode: string | undefined,
    @Request() req: any,
  ) {
    const [hotel, session] = await Promise.all([
      this.hotels.findBySlug(req.user.hotelId),
      this.restaurant.getGuestDiningSession(req.user.hotelId, id, {
        apiKeyId: req.user?.keyId,
        sessionId,
        tableCode,
      }),
    ]);
    const remaining = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
    const paymentRequest = this.vietqr.createPaymentRequest(hotel.settings?.restaurant?.vietqr, {
      amount: remaining,
      currency: session.currency,
      reference: session.sessionCode,
      description: session.tableCode || session.roomNumber || session.guestName,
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
        metadata: { tableCode: session.tableCode, roomNumber: session.roomNumber, guestName: session.guestName },
      });
      return { ...paymentRequest, transactionId: transaction.id, transactionStatus: transaction.status };
    }
    return paymentRequest;
  }

  @Public()
  @Post('vietqr/webhook/:hotelId')
  @ApiOperation({ summary: 'Webhook xac nhan thanh toan VietQR cho bill' })
  async confirmVietqrPayment(
    @Param('hotelId') hotelId: string,
    @Body() dto: VietqrWebhookDto,
    @Headers('x-vietqr-secret') secretHeader?: string,
    @Query('secret') secretQuery?: string,
  ) {
    return this.vietqrWebhook.confirmPayment('restaurant', hotelId, dto as Record<string, any>, secretHeader || secretQuery);
  }

  @Public()
  @Post('vietqr/reconcile/:hotelId')
  @ApiOperation({ summary: 'Đối soát batch giao dịch ngân hàng/Casso/Sepay cho VietQR' })
  async reconcileVietqrPayments(
    @Param('hotelId') hotelId: string,
    @Body() dto: VietqrReconcileDto,
    @Headers('x-vietqr-secret') secretHeader?: string,
    @Query('secret') secretQuery?: string,
  ) {
    const rows = Array.isArray(dto.transactions) ? dto.transactions : [];
    return this.vietqrWebhook.reconcilePayments('restaurant', hotelId, rows, secretHeader || secretQuery);
  }

  @Post('orders/:id/cancel')
  @ApiOperation({ summary: 'Khách huỷ order khi còn mới gửi' })
  async cancelOrder(@Param('id') id: string, @Body() dto: CancelFoodOrderDto, @Request() req: any) {
    await this.restaurant.getGuestOrder(req.user.hotelId, id, {
      apiKeyId: req.user?.keyId,
      sessionId: dto.sessionId,
      tableCode: dto.tableCode,
    });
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
  async createOrder(@Body() dto: CreateFoodOrderDto, @Request() req: any) {
    const context = req.user?.context ?? {};
    const tableCode = dto.tableCode || context.tableCode;
    const roomNumber = dto.roomNumber || context.roomNumber;
    const table = tableCode ? await this.restaurant.findTableByCode(req.user.hotelId, tableCode) : null;
    const order = await this.restaurant.createOrder(req.user.hotelId, {
      ...dto,
      tableId: table?.id,
      tableCode,
      roomNumber,
      source: dto.source ?? (tableCode ? 'table' : 'online'),
      metadata: {
        ...(dto.metadata ?? {}),
        sourceApiKeyId: req.user?.keyId,
        sourceApiKeyLabel: req.user?.keyLabel,
        sourceApiKeyType: req.user?.keyType,
        apiKeyContext: context,
      },
    });
    this.notifications.notifyFoodOrderEvent({
      eventType: 'food_order.submitted',
      order,
      status: order.status,
      actor: { source: 'guest', apiKeyId: req.user?.keyId, label: req.user?.keyLabel },
    }).catch(() => {});
    return order;
  }
}
