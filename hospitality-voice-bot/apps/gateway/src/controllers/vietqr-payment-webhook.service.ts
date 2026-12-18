import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { HotelService } from '@app/hotel';
import { LaundryService } from '@app/laundry';
import { RESTAURANT_CODE_BODY_LENGTH, RestaurantService } from '@app/restaurant';
import { ParsedVietqrWebhook, VietqrConfig, VietqrReferencePattern, VietqrService, VietqrWebhookHeaders, VietqrWebhookLogStatus } from '@app/vietqr';

export type VietqrWebhookScope = 'restaurant' | 'laundry';

export type VietqrItemResult = { status: VietqrWebhookLogStatus };

/** Kết quả trả cho provider: chỉ trạng thái, không trả bill/order (tránh lộ dữ liệu khách). */
export type VietqrWebhookResponse = { ok: true; success: true; total: number; results: VietqrItemResult[] };

const REFERENCE_PATTERNS: Record<VietqrWebhookScope, VietqrReferencePattern> = {
  restaurant: { codePrefix: 'DS', bodyLength: RESTAURANT_CODE_BODY_LENGTH },
  // Mã laundry hiện dạng `LD-XXXX` (theo thời gian); sẽ đổi ở đợt review laundry.
  laundry: { codePrefix: 'LD', storedWithHyphen: true },
};

@Injectable()
export class VietqrPaymentWebhookService {
  private readonly logger = new Logger(VietqrPaymentWebhookService.name);

  constructor(
    private readonly hotels: HotelService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly vietqr: VietqrService,
  ) {}

  /** Webhook một request (SePay: 1 giao dịch; Casso: có thể nhiều giao dịch). */
  async confirmPayment(scope: VietqrWebhookScope, hotelId: string, payload: Record<string, any>, headers: VietqrWebhookHeaders) {
    const { hotel, config } = await this.authorize(scope, hotelId, headers);
    const items = this.vietqr.parseWebhook(config, payload ?? {});
    return this.processItems(scope, hotel.slug, config, items);
  }

  /** Đối soát batch: mỗi dòng là một payload theo định dạng của provider đã cấu hình. */
  async reconcilePayments(scope: VietqrWebhookScope, hotelId: string, rows: Record<string, any>[], headers: VietqrWebhookHeaders) {
    const { hotel, config } = await this.authorize(scope, hotelId, headers);
    const items = rows.flatMap(row => this.vietqr.parseWebhook(config, row ?? {}));
    return this.processItems(scope, hotel.slug, config, items);
  }

  private async authorize(scope: VietqrWebhookScope, hotelId: string, headers: VietqrWebhookHeaders) {
    const hotel = await this.hotels.findBySlug(hotelId);
    const config = this.scopeConfig(scope, hotel.settings ?? {});
    if (config.enabled !== true) throw new BadRequestException('VIETQR_DISABLED');
    // Bắt buộc secret: chưa cấu hình thì từ chối, không cho qua như trước.
    if (!this.vietqr.isWebhookConfigured(config)) throw new BadRequestException('VIETQR_WEBHOOK_NOT_CONFIGURED');
    if (!this.vietqr.verifyWebhookSecret(config, headers)) throw new UnauthorizedException('VIETQR_WEBHOOK_UNAUTHORIZED');
    return { hotel, config };
  }

  private scopeConfig(scope: VietqrWebhookScope, settings: Record<string, any>): VietqrConfig {
    if (scope === 'restaurant') return settings.restaurant?.vietqr ?? {};
    return {
      ...(settings.laundry?.vietqr ?? {}),
      descriptionPrefix: settings.laundry?.vietqr?.descriptionPrefix ?? 'LAUNDRY',
    };
  }

  private async processItems(scope: VietqrWebhookScope, hotelId: string, config: VietqrConfig, items: ParsedVietqrWebhook[]): Promise<VietqrWebhookResponse> {
    const results: VietqrItemResult[] = [];
    for (const item of items) {
      results.push(await this.processOne(scope, hotelId, config, item));
    }
    return { ok: true, success: true, total: items.length, results };
  }

  private async processOne(scope: VietqrWebhookScope, hotelId: string, config: VietqrConfig, parsed: ParsedVietqrWebhook): Promise<VietqrItemResult> {
    const log = async (status: VietqrWebhookLogStatus, extra: { reference?: string; diningSessionId?: string; error?: string } = {}) => {
      await this.vietqr.logWebhook({ hotelId, parsed, status, ...extra }).catch(err => this.logger.warn(`VietQR log failed: ${err.message}`));
      return { status };
    };

    // Tiền ra khỏi tài khoản không bao giờ là khách thanh toán.
    if (parsed.direction === 'out') return log('ignored', { error: 'OUTGOING_TRANSFER' });
    if (!parsed.amount || parsed.amount <= 0) return log('error', { error: 'INVALID_PAYMENT_AMOUNT' });

    const providerTransactionId = this.vietqr.providerTransactionKey(parsed);
    const alreadySeen = await this.vietqr.findByProviderTransactionId(hotelId, providerTransactionId);
    if (alreadySeen) return log('duplicate', { reference: alreadySeen.reference });

    const reference = this.vietqr.extractReference(config, `${parsed.content ?? ''} ${parsed.reference ?? ''}`, REFERENCE_PATTERNS[scope]);
    if (!reference) return log('unmatched', { error: 'REFERENCE_NOT_FOUND' });

    try {
      return scope === 'restaurant'
        ? await this.processRestaurant(hotelId, parsed, providerTransactionId, reference, log)
        : await this.processLaundry(hotelId, parsed, providerTransactionId, reference, log);
    } catch (error: any) {
      // Giao dịch trùng đến cùng lúc: unique index trên providerTransactionId chặn bản sau.
      if (error?.code === '23505') return log('duplicate', { reference });
      this.logger.error(`VietQR ${scope} webhook failed: ${error?.message}`);
      return log('error', { reference, error: error?.message ?? 'WEBHOOK_FAILED' });
    }
  }

  private async processRestaurant(
    hotelId: string,
    parsed: ParsedVietqrWebhook,
    providerTransactionId: string,
    reference: string,
    log: (status: VietqrWebhookLogStatus, extra?: { reference?: string; diningSessionId?: string; error?: string }) => Promise<VietqrItemResult>,
  ) {
    const session = await this.restaurant.findDiningSessionByCode(hotelId, reference);
    if (!session) return log('unmatched', { reference, error: 'DINING_SESSION_NOT_FOUND' });

    // Luôn dùng transaction đang pending; không dùng lại transaction đã matched cho giao dịch mới.
    let transaction = await this.vietqr.findPendingForTarget(hotelId, 'dining_session', session.id);
    if (!transaction) {
      const remaining = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
      transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId,
        targetType: 'dining_session',
        targetId: session.id,
        reference,
        expectedAmount: remaining,
        currency: session.currency,
        transferContent: parsed.content,
        source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
        metadata: { createdFrom: 'incoming_webhook' },
        allowZeroExpected: true,
      });
    }
    const applied = await this.vietqr.applyIncomingToTransaction(transaction, { parsed, providerTransactionId });
    if (applied.status === 'amount_mismatch') {
      return log('amount_mismatch', { reference, diningSessionId: session.id, error: 'AMOUNT_MISMATCH' });
    }
    const recorded = await this.restaurant.recordDiningPayment(hotelId, session.id, {
      amount: parsed.amount,
      method: 'qr',
      reference: providerTransactionId,
      note: parsed.content,
      actor: `vietqr:${parsed.provider}`,
      allowClosedSession: true,
    });
    return log(recorded.status === 'duplicate' ? 'duplicate' : 'matched', { reference, diningSessionId: session.id });
  }

  private async processLaundry(
    hotelId: string,
    parsed: ParsedVietqrWebhook,
    providerTransactionId: string,
    reference: string,
    log: (status: VietqrWebhookLogStatus, extra?: { reference?: string; error?: string }) => Promise<VietqrItemResult>,
  ) {
    const order = await this.laundry.getOrderByCode(hotelId, reference).catch(() => null);
    if (!order) return log('unmatched', { reference, error: 'LAUNDRY_ORDER_NOT_FOUND' });

    let transaction = await this.vietqr.findPendingForTarget(hotelId, 'laundry_order', order.id);
    if (!transaction) {
      transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId,
        targetType: 'laundry_order',
        targetId: order.id,
        reference,
        // Order đã trả thì mọi khoản tiền mới là tiền thừa, cần tra soát.
        expectedAmount: order.paymentStatus === 'paid' ? 0 : order.total,
        currency: order.currency,
        transferContent: parsed.content,
        source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
        metadata: { createdFrom: 'incoming_webhook' },
        allowZeroExpected: true,
      });
    }
    const applied = await this.vietqr.applyIncomingToTransaction(transaction, { parsed, providerTransactionId });
    if (applied.status === 'amount_mismatch') return log('amount_mismatch', { reference, error: 'AMOUNT_MISMATCH' });
    await this.laundry.updatePaymentStatus(hotelId, order.id, 'paid', {
      method: 'qr',
      reference: providerTransactionId,
      note: parsed.content,
    }, `vietqr:${parsed.provider}`);
    return log('matched', { reference });
  }
}
