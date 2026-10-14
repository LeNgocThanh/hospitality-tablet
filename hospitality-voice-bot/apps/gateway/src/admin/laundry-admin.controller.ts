import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { LaundryOrderStatus, LaundryPaymentMethod, LaundryPaymentStatus, LaundryService, LaundryServiceType } from '@app/laundry';
import { VietqrService } from '@app/vietqr';
import { PaymentTransactionStatus } from '@app/vietqr/entities/payment-transaction.entity';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActorLabel } from './audit-actor';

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
  @IsIn(['wash', 'dry_clean', 'iron', 'wash_iron', 'express'])
  serviceType: LaundryServiceType;
  @IsOptional() price?: string | number;
  @IsOptional() @IsString() currency?: string;
  @IsOptional() expressAvailable?: boolean;
  @IsOptional() expressPrice?: string | number;
  @IsOptional() enabled?: boolean;
  @IsOptional() metadata?: Record<string, any>;
}

class UpdateLaundryOrderStatusDto {
  @IsString()
  @IsIn(['submitted', 'accepted', 'processing', 'ready', 'delivered', 'completed', 'cancelled'])
  status: LaundryOrderStatus;
  @IsOptional() @IsString() note?: string;
}

class UpdateLaundryPaymentStatusDto {
  @IsString()
  @IsIn(['unpaid', 'paid', 'refunded', 'voided'])
  paymentStatus: LaundryPaymentStatus;
  @IsOptional()
  @IsIn(['cash', 'bank_transfer', 'card', 'qr', 'room_charge', 'other'])
  method?: LaundryPaymentMethod;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() note?: string;
}

class ConfirmPaymentTransactionDto {
  @IsOptional() @IsString() note?: string;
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
  ) {}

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
  listOrders(@Param('slug') slug: string, @Query('status') status?: LaundryOrderStatus, @Query('from') from?: string, @Query('to') to?: string) {
    return this.laundry.listOrders(slug, { status, from, to });
  }

  @Get('bills')
  @ApiOperation({ summary: 'Danh sách bill giặt là' })
  listBills(
    @Param('slug') slug: string,
    @Query('paymentStatus') paymentStatus?: LaundryPaymentStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.laundry.listBills(slug, { paymentStatus, from, to });
  }

  @Get('reports/summary')
  @ApiOperation({ summary: 'Báo cáo tổng hợp giặt là' })
  getReport(@Param('slug') slug: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.laundry.getReport(slug, from, to);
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
    const transaction = await this.vietqr.confirmTransactionManually(slug, id, actor, dto.note);
    if (transaction.targetType === 'laundry_order') {
      await this.laundry.updatePaymentStatus(slug, transaction.targetId, 'paid', {
        method: 'qr',
        reference: transaction.providerTransactionId || transaction.reference,
        note: dto.note || transaction.note,
      }, actor);
    }
    return transaction;
  }

  @Get('orders/:id')
  @ApiOperation({ summary: 'Chi tiết order giặt là' })
  getOrder(@Param('slug') slug: string, @Param('id') id: string) {
    return this.laundry.getOrder(slug, id);
  }

  @Patch('orders/:id/status')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Cập nhật trạng thái order giặt là' })
  updateOrderStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateLaundryOrderStatusDto, @Request() req: any) {
    return this.laundry.updateOrderStatus(slug, id, dto.status, dto.note, buildAuditActorLabel(req.user));
  }

  @Patch('orders/:id/payment-status')
  @RequirePermissions('miniapp:laundry:payment:update')
  @ApiOperation({ summary: 'Cập nhật thanh toán bill giặt là' })
  updatePaymentStatus(@Param('slug') slug: string, @Param('id') id: string, @Body() dto: UpdateLaundryPaymentStatusDto, @Request() req: any) {
    return this.laundry.updatePaymentStatus(slug, id, dto.paymentStatus, {
      method: dto.method,
      reference: dto.reference,
      note: dto.note,
    }, buildAuditActorLabel(req.user));
  }

  private pricePayload(dto: LaundryPriceDto) {
    return {
      ...dto,
      price: dto.price !== undefined ? String(dto.price) : undefined,
      expressPrice: dto.expressPrice !== undefined ? String(dto.expressPrice) : undefined,
    };
  }
}
