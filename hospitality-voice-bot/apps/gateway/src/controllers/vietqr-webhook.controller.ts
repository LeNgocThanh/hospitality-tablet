import { BadRequestException, Body, Controller, Headers, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Public } from '../auth/auth.guard';
import { VietqrPaymentWebhookService, VietqrWebhookScope } from './vietqr-payment-webhook.service';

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

@ApiTags('VietQR Webhooks')
@Controller('v1/vietqr')
export class VietqrWebhookController {
  constructor(private readonly handler: VietqrPaymentWebhookService) {}

  @Public()
  @Post(':scope/webhook/:hotelId')
  @ApiOperation({ summary: 'Webhook VietQR dùng chung handler, tách URL theo nghiệp vụ và khách sạn' })
  confirmPayment(
    @Param('scope') scope: string,
    @Param('hotelId') hotelId: string,
    @Body() dto: VietqrWebhookDto,
    @Headers('x-vietqr-secret') secretHeader?: string,
    @Query('secret') secretQuery?: string,
  ) {
    return this.handler.confirmPayment(this.normalizeScope(scope), hotelId, dto as Record<string, any>, secretHeader || secretQuery);
  }

  @Public()
  @Post(':scope/reconcile/:hotelId')
  @ApiOperation({ summary: 'Batch reconcile VietQR dùng chung handler, tách URL theo nghiệp vụ và khách sạn' })
  reconcilePayments(
    @Param('scope') scope: string,
    @Param('hotelId') hotelId: string,
    @Body() dto: VietqrReconcileDto,
    @Headers('x-vietqr-secret') secretHeader?: string,
    @Query('secret') secretQuery?: string,
  ) {
    const rows = Array.isArray(dto.transactions) ? dto.transactions : [];
    return this.handler.reconcilePayments(this.normalizeScope(scope), hotelId, rows, secretHeader || secretQuery);
  }

  private normalizeScope(scope: string): VietqrWebhookScope {
    if (scope === 'restaurant' || scope === 'laundry') return scope;
    throw new BadRequestException('INVALID_VIETQR_SCOPE');
  }
}
