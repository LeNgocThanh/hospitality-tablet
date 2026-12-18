import { BadRequestException, Body, Controller, Headers, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/auth.guard';
import { VietqrPaymentWebhookService, VietqrWebhookScope } from './vietqr-payment-webhook.service';

/**
 * Webhook VietQR dùng chung cho các nghiệp vụ, tách URL theo nghiệp vụ và khách sạn.
 *
 * Body được nhận nguyên dạng (`Record<string, any>`), không qua DTO whitelist: payload của SePay/Casso
 * có các field như `transferAmount`, `data[]`, `id` mà whitelist sẽ xoá mất.
 *
 * Secret chỉ nhận qua header (`x-vietqr-secret`, `Authorization: Apikey ...` của SePay,
 * `secure-token` của Casso). Không nhận `?secret=` trên URL.
 */
@ApiTags('VietQR Webhooks')
@Controller('v1/vietqr')
export class VietqrWebhookController {
  constructor(private readonly handler: VietqrPaymentWebhookService) {}

  @Public()
  @Post(':scope/webhook/:hotelId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Webhook VietQR (SePay/Casso/generic) theo nghiệp vụ và khách sạn' })
  confirmPayment(
    @Param('scope') scope: string,
    @Param('hotelId') hotelId: string,
    @Body() body: Record<string, any>,
    @Headers() headers: Record<string, string | undefined>,
  ) {
    return this.handler.confirmPayment(this.normalizeScope(scope), hotelId, this.asObject(body), this.webhookHeaders(headers));
  }

  @Public()
  @Post(':scope/reconcile/:hotelId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đối soát batch VietQR theo nghiệp vụ và khách sạn' })
  reconcilePayments(
    @Param('scope') scope: string,
    @Param('hotelId') hotelId: string,
    @Body() body: Record<string, any>,
    @Headers() headers: Record<string, string | undefined>,
  ) {
    const rows = Array.isArray(body?.transactions) ? body.transactions.filter((row: unknown) => row && typeof row === 'object') : [];
    if (rows.length > 500) throw new BadRequestException('RECONCILE_TOO_MANY_ROWS');
    return this.handler.reconcilePayments(this.normalizeScope(scope), hotelId, rows, this.webhookHeaders(headers));
  }

  private normalizeScope(scope: string): VietqrWebhookScope {
    if (scope === 'restaurant' || scope === 'laundry') return scope;
    throw new BadRequestException('INVALID_VIETQR_SCOPE');
  }

  private asObject(body: unknown): Record<string, any> {
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, any> : {};
  }

  private webhookHeaders(headers: Record<string, string | undefined>) {
    return {
      'x-vietqr-secret': headers['x-vietqr-secret'],
      authorization: headers.authorization,
      'secure-token': headers['secure-token'],
    };
  }
}
