import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { FileInterceptor } from '@nestjs/platform-express';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { DEFAULT_HOTEL_TIMEZONE, RestaurantService } from '@app/restaurant';
import { HotelService } from '@app/hotel';
import { FoodOrderPaymentMethod, FoodOrderPaymentStatus, FoodOrderStatus } from '@app/restaurant/entities/food-order.entity';
import { DiningPaymentMethod, DiningSessionStatus } from '@app/restaurant/entities/dining-session.entity';
import { VietqrService } from '@app/vietqr';
import { PaymentReviewResolution, PaymentTransactionStatus } from '@app/vietqr/entities/payment-transaction.entity';
import { buildAuditActor, buildAuditActorLabel } from './audit-actor';
import { NotificationsService } from '../notifications/notifications.service';

class RestaurantCategoryDto {
  @IsString() key: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() priority?: number;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class FoodItemDto {
  @IsString() sku: string;
  @IsOptional() @IsString() type?: 'item' | 'combo';
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() price?: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() media?: any[];
  @IsOptional() tags?: string[];
  @IsOptional() comboItems?: any[];
  @IsOptional() options?: Record<string, any>;
  @IsOptional() enabled?: boolean;
  @IsOptional() available?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateFoodItemDto {
  @IsOptional() @IsString() sku?: string;
  @IsOptional() @IsString() type?: 'item' | 'combo';
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() price?: string;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() media?: any[];
  @IsOptional() tags?: string[];
  @IsOptional() comboItems?: any[];
  @IsOptional() options?: Record<string, any>;
  @IsOptional() enabled?: boolean;
  @IsOptional() available?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class FoodMenuDto {
  @IsString() key: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() description?: string | Record<string, string>;
  @IsOptional() enabled?: boolean;
  @IsOptional() isDefault?: boolean;
  @IsOptional() @IsString() serviceWindow?: string;
  @IsOptional() schedule?: Record<string, any>;
  @IsOptional() metadata?: Record<string, any>;
}

class MenuEntriesDto {
  @IsArray() entries: any[];
}

class RestaurantTableDto {
  @IsString() tableCode: string;
  @IsString() label: string;
  @IsOptional() @IsString() area?: string;
  @IsOptional() seats?: number;
  @IsOptional() @IsString() status?: 'active' | 'inactive' | 'maintenance';
  @IsOptional() metadata?: Record<string, any>;
}

class FoodPromotionDto {
  @IsString() code: string;
  @IsOptional() name?: string | Record<string, string>;
  @IsOptional() @IsString() description?: string;
  @IsOptional() media?: any[];
  @IsOptional() enabled?: boolean;
  @IsOptional() autoApply?: boolean;
  @IsOptional() @IsString() @IsIn(['percent', 'fixed']) discountType?: 'percent' | 'fixed';
  @IsOptional() @IsString() @IsIn(['order', 'matching_items', 'first_n_items']) applyMode?: 'order' | 'matching_items' | 'first_n_items';
  @IsOptional() discountValue?: string | number;
  @IsOptional() maxDiscount?: string | number;
  @IsOptional() minSubtotal?: string | number;
  @IsOptional() stackable?: boolean;
  @IsOptional() @IsString() stackGroup?: string;
  @IsOptional() limits?: Record<string, any>;
  @IsOptional() startsAt?: string | Date;
  @IsOptional() endsAt?: string | Date;
  @IsOptional() schedule?: Record<string, any>;
  @IsOptional() scope?: Record<string, any>;
  @IsOptional() metadata?: Record<string, any>;
  @IsOptional() priority?: number;
}

class UpdateOrderStatusDto {
  @IsString()
  @IsIn(['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'])
  status: FoodOrderStatus;

  @IsOptional() @IsString() note?: string;
}

class UpdateOrderPaymentStatusDto {
  @IsString()
  @IsIn(['unpaid', 'partially_paid', 'paid', 'refunded', 'voided'])
  paymentStatus: FoodOrderPaymentStatus;

  @IsOptional() @IsString()
  @IsIn(['cash', 'bank_transfer', 'card', 'room_charge', 'qr', 'other'])
  paymentMethod?: FoodOrderPaymentMethod;

  @IsOptional() @IsString() paymentReference?: string;
  @IsOptional() @IsString() paymentNote?: string;
  @IsOptional() @IsString() note?: string;
}

class CreateDiningPaymentDto {
  @IsOptional() amount?: string | number;
  @IsOptional() @IsString()
  @IsIn(['cash', 'bank_transfer', 'card', 'room_charge', 'qr', 'other'])
  method?: DiningPaymentMethod;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() note?: string;
}

class UpdateDiningSessionStatusDto {
  @IsString()
  @IsIn(['open', 'payment_pending', 'paid', 'completed', 'cancelled'])
  status: DiningSessionStatus;

  @IsOptional() @IsString() note?: string;
}

class ConfirmPaymentTransactionDto {
  @IsOptional() @IsString() note?: string;
}

class RefundDiningPaymentDto {
  /** Bỏ trống khi huỷ một khoản cụ thể (`voidPaymentId`). */
  @IsOptional() amount?: string | number;
  @IsOptional() @IsString()
  @IsIn(['cash', 'bank_transfer', 'card', 'room_charge', 'qr', 'other'])
  method?: DiningPaymentMethod;
  @IsString() @MaxLength(500) reason: string;
  @IsOptional() @IsUUID() voidPaymentId?: string;
}

class ResolvePaymentReviewDto {
  @IsIn(['accepted', 'refunded_outside', 'kept_as_tip', 'assigned', 'other'])
  resolution: PaymentReviewResolution;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
  /** Dùng với `assigned`: gán giao dịch chưa khớp vào bill này và ghi tiền vào bill. */
  @IsOptional() @IsUUID() diningSessionId?: string;
}

const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024;

class DeleteRestaurantMediaDto {
  @IsString() publicId: string;
  @IsOptional() @IsIn(['image', 'video', 'raw', 'auto']) resourceType?: 'image' | 'video' | 'raw' | 'auto';
}

@ApiTags('Restaurant Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('miniapp:food_order:read')
@Controller('v1/admin/hotels/:slug/restaurant')
export class RestaurantAdminController {
  constructor(
    private readonly restaurant: RestaurantService,
    private readonly vietqr: VietqrService,
    private readonly notifications: NotificationsService,
    private readonly hotels: HotelService,
  ) {}

  @Get('categories')
  @ApiOperation({ summary: 'Danh sách danh mục món ăn' })
  listCategories(@Param('slug') slug: string) {
    return this.restaurant.listCategories(slug);
  }

  @Post('categories')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Tạo danh mục món ăn' })
  createCategory(@Param('slug') slug: string, @Body() dto: RestaurantCategoryDto) {
    return this.restaurant.saveCategory(slug, dto);
  }

  @Put('categories/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Cập nhật danh mục món ăn' })
  updateCategory(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: RestaurantCategoryDto) {
    return this.restaurant.updateCategory(slug, id, dto);
  }

  @Delete('categories/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa danh mục món ăn' })
  deleteCategory(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.deleteCategory(slug, id);
  }

  @Get('items')
  @ApiOperation({ summary: 'Danh sách món ăn/combo' })
  listItems(@Param('slug') slug: string) {
    return this.restaurant.listItems(slug);
  }

  @Post('items')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Tạo món ăn/combo' })
  createItem(@Param('slug') slug: string, @Body() dto: FoodItemDto) {
    return this.restaurant.saveItem(slug, dto);
  }

  @Put('items/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Cập nhật món ăn/combo' })
  updateItem(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateFoodItemDto) {
    return this.restaurant.updateItem(slug, id, dto);
  }

  @Delete('items/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa món ăn/combo' })
  deleteItem(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.deleteItem(slug, id);
  }

  @Post('media/upload')
  @RequirePermissions('miniapp:food_order:manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_UPLOAD_BYTES } }))
  @ApiOperation({ summary: 'Upload media món/combo lên Cloudinary' })
  async uploadMedia(@Param('slug') slug: string, @UploadedFile() file: Express.Multer.File, @Body('resourceType') resourceType?: 'image' | 'video' | 'raw' | 'auto') {
    if (!file) throw new BadRequestException('Missing file');
    const config = this._cloudinaryConfig();
    // Chỉ nhận ảnh/video, giới hạn dung lượng theo loại.
    const isVideo = file.mimetype?.startsWith('video/');
    const isImage = file.mimetype?.startsWith('image/');
    if (!isVideo && !isImage) throw new BadRequestException('MEDIA_TYPE_NOT_ALLOWED');
    if (isImage && file.size > MAX_IMAGE_UPLOAD_BYTES) throw new BadRequestException('MEDIA_TOO_LARGE');
    const kind = isVideo ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = this._cloudinaryPublicId(slug);
    const folder = config.folder;
    const signature = this._cloudinarySignature({ folder, public_id: publicId, timestamp }, config.apiSecret);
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

  @Post('media/delete')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Xóa media món/combo trên Cloudinary' })
  async deleteMedia(@Param('slug') slug: string, @Body() dto: DeleteRestaurantMediaDto) {
    const config = this._cloudinaryConfig();
    // Chỉ xoá media do khách sạn này upload (public_id có dạng `<folder>/<slug>_...`).
    if (!dto.publicId.startsWith(`${config.folder}/${this._safeSlug(slug)}_`)) {
      throw new BadRequestException('MEDIA_NOT_OWNED_BY_HOTEL');
    }
    const kind = dto.resourceType === 'video' ? 'video' : dto.resourceType === 'raw' ? 'raw' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = this._cloudinarySignature({ public_id: dto.publicId, timestamp }, config.apiSecret);
    const form = new FormData();
    form.append('api_key', config.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('public_id', dto.publicId);
    form.append('signature', signature);
    const res = await axios.post(`https://api.cloudinary.com/v1_1/${config.cloudName}/${kind}/destroy`, form, { headers: form.getHeaders() });
    return { success: res.data.result === 'ok' || res.data.result === 'not found', result: res.data.result };
  }

  @Get('menus')
  @ApiOperation({ summary: 'Danh sách menu' })
  listMenus(@Param('slug') slug: string) {
    return this.restaurant.listMenus(slug);
  }

  @Post('menus')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Tạo menu' })
  createMenu(@Param('slug') slug: string, @Body() dto: FoodMenuDto) {
    return this.restaurant.saveMenu(slug, dto);
  }

  @Put('menus/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Cập nhật menu' })
  updateMenu(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: FoodMenuDto) {
    return this.restaurant.updateMenu(slug, id, dto);
  }

  @Delete('menus/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa menu' })
  deleteMenu(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.deleteMenu(slug, id);
  }

  @Get('menus/:id/entries')
  @ApiOperation({ summary: 'Danh sách món trong menu' })
  listMenuEntries(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.listMenuEntries(slug, id);
  }

  @Put('menus/:id/entries')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Ghi đè món trong menu' })
  replaceMenuEntries(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: MenuEntriesDto) {
    return this.restaurant.replaceMenuEntries(slug, id, dto.entries ?? []);
  }

  @Get('tables')
  @ApiOperation({ summary: 'Danh sách bàn' })
  listTables(@Param('slug') slug: string) {
    return this.restaurant.listTables(slug);
  }

  @Post('tables')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Tạo bàn' })
  createTable(@Param('slug') slug: string, @Body() dto: RestaurantTableDto) {
    return this.restaurant.saveTable(slug, dto);
  }

  @Put('tables/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Cập nhật bàn' })
  updateTable(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: RestaurantTableDto) {
    return this.restaurant.updateTable(slug, id, dto);
  }

  @Get('tables/:id/qr-link')
  @ApiOperation({ summary: 'Tham số QR bàn đã ký (không chứa API key)' })
  getTableQrLink(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.getTableQrLink(slug, id);
  }

  @Post('tables/:id/rotate-qr')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Đổi QR bàn: mọi QR đã in trước đó hết hiệu lực' })
  rotateTableQr(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.rotateTableQr(slug, id);
  }

  @Post('tables/:id/open')
  @RequirePermissions('miniapp:food_order:status:update')
  @ApiOperation({ summary: 'Staff mở bàn: tạo/xác nhận bill bàn, order của khách vào thẳng bếp' })
  async openTable(@Param('slug') slug: string, @Param('id') id: string, @Request() req: any) {
    const hotel = await this.hotels.findBySlug(slug).catch(() => null);
    return this.restaurant.openTableSession(slug, id, {
      actor: buildAuditActorLabel(req.user),
      billing: hotel?.settings?.restaurant?.billing ?? null,
    });
  }

  @Delete('tables/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa bàn' })
  deleteTable(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.deleteTable(slug, id);
  }

  @Get('promotions')
  @ApiOperation({ summary: 'Danh sách voucher/khuyến mãi food-order' })
  listPromotions(@Param('slug') slug: string) {
    return this.restaurant.listPromotions(slug);
  }

  @Post('promotions')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Tạo voucher/khuyến mãi food-order' })
  createPromotion(@Param('slug') slug: string, @Body() dto: FoodPromotionDto) {
    return this.restaurant.savePromotion(slug, dto as any);
  }

  @Put('promotions/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @ApiOperation({ summary: 'Cập nhật voucher/khuyến mãi food-order' })
  updatePromotion(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: FoodPromotionDto) {
    return this.restaurant.updatePromotion(slug, id, dto as any);
  }

  @Delete('promotions/:id')
  @RequirePermissions('miniapp:food_order:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa voucher/khuyến mãi food-order' })
  deletePromotion(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.deletePromotion(slug, id);
  }

  @Get('orders')
  @ApiOperation({ summary: 'Danh sách order' })
  async listOrders(
    @Param('slug') slug: string,
    @Query('status') status?: FoodOrderStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('station') station?: 'kitchen' | 'bar' | 'all',
  ) {
    const hotel = await this.hotels.findBySlug(slug).catch(() => null);
    return this.restaurant.listOrders(slug, { status, from, to, station, timezone: hotel?.settings?.timezone || DEFAULT_HOTEL_TIMEZONE });
  }

  @Get('dining-sessions')
  @ApiOperation({ summary: 'Danh sách bill/dining sessions' })
  listDiningSessions(
    @Param('slug') slug: string,
    @Query('status') status?: DiningSessionStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.restaurant.listDiningSessions(slug, { status, from, to });
  }

  @Get('dining-sessions/:id')
  @ApiOperation({ summary: 'Chi tiết bill/dining session' })
  getDiningSession(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.getDiningSession(slug, id);
  }

  @Post('dining-sessions/:id/payments')
  @RequirePermissions('miniapp:food_order:payment:update')
  @ApiOperation({ summary: 'Thêm thanh toán vào bill session' })
  addDiningPayment(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: CreateDiningPaymentDto, @Request() req: any) {
    return this.restaurant.addDiningPayment(slug, id, { ...dto, actor: buildAuditActorLabel(req.user) });
  }

  @Post('dining-sessions/:id/refunds')
  @RequirePermissions('miniapp:food_order:payment:update')
  @ApiOperation({ summary: 'Hoàn tiền hoặc huỷ một khoản thu của bill (dòng âm, bắt buộc lý do)' })
  async refundDiningPayment(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: RefundDiningPaymentDto, @Request() req: any) {
    const session = await this.restaurant.refundDiningPayment(slug, id, { ...dto, actor: buildAuditActorLabel(req.user) });
    const refund = session.payments.filter(payment => payment.kind === 'refund').pop();
    this.notifications.notifyDiningPaymentEvent({
      hotelId: slug,
      eventType: 'dining_payment.refunded',
      session,
      amount: refund ? Math.abs(Number(refund.amount)) : dto.amount,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return session;
  }

  @Get('payment-transactions')
  @RequirePermissions('miniapp:food_order:payment:update')
  @ApiOperation({ summary: 'Danh sách giao dịch thanh toán; `needsReview=true` để lấy danh sách cần tra soát' })
  listPaymentTransactions(
    @Param('slug') slug: string,
    @Query('status') status?: PaymentTransactionStatus,
    @Query('needsReview') needsReview?: string,
    @Query('limit') limit?: string,
  ) {
    return this.vietqr.listTransactions(slug, {
      status,
      // Giao dịch chưa gắn bill (`unassigned`) cũng hiện để staff gán tay.
      targetType: ['dining_session', 'unassigned'],
      needsReview: needsReview === undefined ? undefined : needsReview === 'true',
      limit: Number(limit ?? 100),
    });
  }

  @Post('payment-transactions/:id/resolve')
  @RequirePermissions('miniapp:food_order:payment:update')
  @ApiOperation({ summary: 'Đánh dấu đã tra soát giao dịch; `assigned` gán giao dịch chưa khớp vào bill' })
  async resolvePaymentReview(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: ResolvePaymentReviewDto, @Request() req: any) {
    const actor = buildAuditActorLabel(req.user);
    if (dto.resolution !== 'assigned') {
      return this.vietqr.resolveReview(slug, id, { resolution: dto.resolution, note: dto.note, actor });
    }
    if (!dto.diningSessionId) throw new BadRequestException('DINING_SESSION_REQUIRED');
    const transaction = await this.vietqr.findTransaction(slug, id);
    if (!transaction || transaction.status !== 'unmatched' || !transaction.needsReview || !transaction.providerTransactionId) throw new BadRequestException('PAYMENT_TRANSACTION_CANNOT_ASSIGN');
    const session = await this.restaurant.getDiningSession(slug, dto.diningSessionId);
    // Ghi tiền trước: mã giao dịch ngân hàng là reference unique, nên gán hai lần thì lần sau báo trùng.
    const recorded = await this.restaurant.recordDiningPayment(slug, session.id, {
      amount: transaction.receivedAmount,
      method: 'qr',
      reference: transaction.providerTransactionId,
      note: dto.note ?? transaction.transferContent,
      actor,
      allowClosedSession: true,
      metadata: { assignedFromTransactionId: transaction.id },
    });
    if (recorded.status === 'duplicate') throw new BadRequestException('PAYMENT_ALREADY_RECORDED');
    await this.vietqr.resolveReview(slug, id, {
      resolution: 'assigned',
      note: dto.note,
      actor,
      assignTo: { targetType: 'dining_session', targetId: session.id, reference: session.sessionCode },
    });
    return this.restaurant.getDiningSession(slug, session.id);
  }

  @Post('payment-transactions/:id/confirm')
  @RequirePermissions('miniapp:food_order:payment:update')
  @ApiOperation({ summary: 'Xác nhận tay giao dịch QR khi số tiền lệch hoặc cần fallback manual' })
  async confirmPaymentTransaction(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body() dto: ConfirmPaymentTransactionDto,
    @Request() req: any,
  ) {
    const actor = buildAuditActorLabel(req.user);
    const existing = await this.vietqr.findTransaction(slug, id);
    // Bill nhà hàng: giao dịch partial/overpaid/unmatched đã ghi tiền (hoặc chưa có bill) → dùng /resolve.
    if (existing && (existing.targetType !== 'dining_session' || !['pending', 'amount_mismatch'].includes(existing.status))) {
      throw new BadRequestException('PAYMENT_TRANSACTION_USE_RESOLVE');
    }
    // confirmTransactionManually chỉ thành công một lần (cập nhật có điều kiện).
    const transaction = await this.vietqr.confirmTransactionManually(slug, id, actor, dto.note);
    if (transaction.targetType === 'dining_session') {
      // Mã giao dịch ngân hàng (nếu có) làm reference để unique index chặn ghi trùng với webhook.
      const reference = transaction.providerTransactionId ?? `manual:${transaction.id}`;
      const result = await this.restaurant.recordDiningPayment(slug, transaction.targetId, {
        amount: transaction.receivedAmount ?? transaction.expectedAmount,
        method: 'qr',
        reference,
        note: dto.note ?? transaction.note ?? 'Xác nhận tay giao dịch QR',
        actor,
        allowClosedSession: true,
      });
      if (result.status === 'duplicate') throw new BadRequestException('PAYMENT_ALREADY_RECORDED');
      return this.restaurant.getDiningSession(slug, transaction.targetId);
    }
    return transaction;
  }

  @Patch('dining-sessions/:id/status')
  @RequirePermissions('miniapp:food_order:status:update')
  @ApiOperation({ summary: 'Đổi trạng thái bill session' })
  updateDiningSessionStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateDiningSessionStatusDto, @Request() req: any) {
    return this.restaurant.updateDiningSessionStatus(slug, id, dto.status, buildAuditActorLabel(req.user), dto.note);
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Chi tiết order' })
  getOrder(@Param('slug') slug: string, @Param('id') id: string) {
    return this.restaurant.getOrder(slug, id);
  }

  @Patch('orders/:id/status')
  @RequirePermissions('miniapp:food_order:status:update')
  @ApiOperation({ summary: 'Chuyển trạng thái order' })
  async updateOrderStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateOrderStatusDto, @Request() req: any) {
    const order = await this.restaurant.updateOrderStatus(slug, id, dto.status, dto.note, buildAuditActorLabel(req.user));
    this.notifications.notifyFoodOrderEvent({
      eventType: `food_order.status.${dto.status}`,
      order,
      status: dto.status,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return order;
  }

  @Patch('orders/:id/payment-status')
  @RequirePermissions('miniapp:food_order:payment:update')
  @ApiOperation({ summary: 'Chuyển trạng thái thanh toán order' })
  async updateOrderPaymentStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateOrderPaymentStatusDto, @Request() req: any) {
    const order = await this.restaurant.updateOrderPaymentStatus(slug, id, dto.paymentStatus, dto.note, buildAuditActorLabel(req.user), {
      method: dto.paymentMethod,
      reference: dto.paymentReference,
      paymentNote: dto.paymentNote,
    });
    this.notifications.notifyFoodOrderEvent({
      eventType: `food_order.payment.${dto.paymentStatus}`,
      order,
      paymentStatus: dto.paymentStatus,
      actor: buildAuditActor(req.user),
    }).catch(() => {});
    return order;
  }

  @Get('reports/summary')
  @ApiOperation({ summary: 'Báo cáo tổng hợp order' })
  async getReport(@Param('slug') slug: string, @Query('from') from?: string, @Query('to') to?: string) {
    const hotel = await this.hotels.findBySlug(slug).catch(() => null);
    return this.restaurant.getReport(slug, from, to, hotel?.settings?.timezone || DEFAULT_HOTEL_TIMEZONE);
  }

  private _cloudinaryConfig() {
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
      folder: process.env.CLOUDINARY_RESTAURANT_FOLDER || process.env.CLOUDINARY_FOLDER || 'hospitality/restaurant',
    };
  }

  private _safeSlug(slug: string) {
    return slug.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
  }

  private _cloudinaryPublicId(slug: string) {
    const safeSlug = this._safeSlug(slug);
    const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
    const random = crypto.randomBytes(4).toString('hex');
    return `${safeSlug}_${timestamp}_${random}`;
  }

  private _cloudinarySignature(params: Record<string, string | number | undefined>, apiSecret: string) {
    const payload = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== '')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${value}`)
      .join('&');
    return crypto.createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
  }
}
