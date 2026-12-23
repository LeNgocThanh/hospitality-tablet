import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { HotelService } from '@app/hotel';
import { LAUNDRY_CODE_BODY_LENGTH, LAUNDRY_CODE_PREFIX, LaundryService } from '@app/laundry';
import { RESTAURANT_CODE_BODY_LENGTH, RestaurantService } from '@app/restaurant';
import { classifyReceivedAmount, ParsedVietqrWebhook, VietqrConfig, VietqrReferencePattern, VietqrService, VietqrWebhookHeaders, VietqrWebhookLogStatus } from '@app/vietqr';
import { NotificationsService } from '../notifications/notifications.service';

export type VietqrWebhookScope = 'restaurant' | 'laundry';

export type VietqrItemResult = { status: VietqrWebhookLogStatus };

/** Kết quả trả cho provider: chỉ trạng thái, không trả bill/order (tránh lộ dữ liệu khách). */
export type VietqrWebhookResponse = { ok: true; success: true; total: number; results: VietqrItemResult[] };

const REFERENCE_PATTERNS: Record<VietqrWebhookScope, VietqrReferencePattern> = {
  restaurant: { codePrefix: 'DS', bodyLength: RESTAURANT_CODE_BODY_LENGTH },
  // Mã laundry ngẫu nhiên `LDXXXXXXXX` (đợt 1 laundry). Order cũ `LD-XXXXXXXX` vẫn khớp nhờ getOrderByCode.
  laundry: { codePrefix: LAUNDRY_CODE_PREFIX, bodyLength: LAUNDRY_CODE_BODY_LENGTH },
};

@Injectable()
export class VietqrPaymentWebhookService {
  private readonly logger = new Logger(VietqrPaymentWebhookService.name);

  constructor(
    private readonly hotels: HotelService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly vietqr: VietqrService,
    private readonly notifications: NotificationsService,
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
    const tolerance = this.vietqr.normalizeConfig(config).toleranceAmount ?? 0;

    try {
      if (!reference) return await this.recordUnmatched(scope, hotelId, parsed, providerTransactionId, undefined, 'REFERENCE_NOT_FOUND', log);
      return scope === 'restaurant'
        ? await this.processRestaurant(hotelId, parsed, providerTransactionId, reference, tolerance, log)
        : await this.processLaundry(hotelId, parsed, providerTransactionId, reference, tolerance, log);
    } catch (error: any) {
      // Giao dịch trùng đến cùng lúc: unique index trên providerTransactionId chặn bản sau.
      if (error?.code === '23505') return log('duplicate', { reference });
      this.logger.error(`VietQR ${scope} webhook failed: ${error?.message}`);
      return log('error', { reference, error: error?.message ?? 'WEBHOOK_FAILED' });
    }
  }

  /** Tiền về nhưng không tìm thấy bill/order: lưu giao dịch `unmatched` để tra soát và báo staff (Q28). */
  private async recordUnmatched(
    scope: VietqrWebhookScope,
    hotelId: string,
    parsed: ParsedVietqrWebhook,
    providerTransactionId: string,
    reference: string | undefined,
    reason: string,
    log: LogFn,
  ) {
    const transaction = await this.vietqr.recordUnmatchedIncoming({ hotelId, scope, parsed, providerTransactionId, reference, reason });
    if (scope === 'restaurant') {
      this.notifications.notifyDiningPaymentEvent({
        hotelId,
        eventType: 'dining_payment.needs_review',
        amount: parsed.amount,
        status: 'unmatched',
        transactionId: transaction.id,
        transferContent: parsed.content,
        actor: { source: `vietqr:${parsed.provider}` },
      }).catch(err => this.logger.warn(`Notify failed: ${err?.message}`));
    }
    return log('unmatched', { reference, error: reason });
  }

  /**
   * Q28: tiền về luôn được ghi vào bill đúng số thực nhận.
   * - đủ → `matched`;
   * - lệch trong `toleranceAmount` → `within_tolerance` (thiếu thì ghi thêm dòng điều chỉnh cho phần thiếu);
   * - thiếu → `partial` (bill trả một phần); thừa → `overpaid` (bill hiện tiền thừa).
   * Mọi trạng thái khác `matched` đều cần tra soát và gửi thông báo ưu tiên cao.
   */
  private async processRestaurant(
    hotelId: string,
    parsed: ParsedVietqrWebhook,
    providerTransactionId: string,
    reference: string,
    tolerance: number,
    log: LogFn,
  ) {
    const session = await this.restaurant.findDiningSessionByCode(hotelId, reference);
    if (!session) return this.recordUnmatched('restaurant', hotelId, parsed, providerTransactionId, reference, 'DINING_SESSION_NOT_FOUND', log);

    const remainingNow = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
    const preliminary = classifyReceivedAmount(Number(parsed.amount), remainingNow, tolerance);
    const recorded = await this.restaurant.recordDiningPayment(hotelId, session.id, {
      amount: parsed.amount,
      method: 'qr',
      reference: providerTransactionId,
      note: parsed.content,
      actor: `vietqr:${parsed.provider}`,
      allowClosedSession: true,
      writeOffShortfallUpTo: preliminary === 'within_tolerance' ? tolerance : 0,
      metadata: { provider: parsed.provider, transferContent: parsed.content, bankReference: parsed.reference, transactionDate: parsed.transactionDate },
    });
    if (recorded.status === 'duplicate') return log('duplicate', { reference, diningSessionId: session.id });

    // Số còn phải trả đọc trong transaction có khoá bill, chính xác hơn số đọc trước đó.
    const expectedAmount = recorded.remainingBefore ?? remainingNow;
    let transaction = await this.vietqr.findPendingForTarget(hotelId, 'dining_session', session.id);
    if (!transaction) {
      transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId,
        targetType: 'dining_session',
        targetId: session.id,
        reference,
        expectedAmount,
        currency: session.currency,
        transferContent: parsed.content,
        source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
        metadata: { createdFrom: 'incoming_webhook' },
        allowZeroExpected: true,
      });
    }
    const applied = await this.vietqr.applyIncomingToTransaction(transaction, {
      parsed,
      providerTransactionId,
      expectedAmount,
      tolerance,
      extraMetadata: { diningPaymentId: recorded.paymentId, writtenOff: recorded.writtenOff ?? 0 },
    });
    const status = applied.status as VietqrWebhookLogStatus;
    const fresh = await this.restaurant.findDiningSessionByCode(hotelId, reference);
    this.notifications.notifyDiningPaymentEvent({
      hotelId,
      eventType: applied.needsReview ? 'dining_payment.needs_review' : 'dining_payment.received',
      session: fresh ?? session,
      amount: parsed.amount,
      status,
      transactionId: applied.id,
      transferContent: parsed.content,
      actor: { source: `vietqr:${parsed.provider}` },
    }).catch(err => this.logger.warn(`Notify failed: ${err?.message}`));
    return log(status, { reference, diningSessionId: session.id, error: applied.needsReview ? applied.reviewReason : undefined });
  }

  /**
   * Laundry (đợt 2b): tiền về luôn được ghi vào sổ đúng số thực nhận, như nhà hàng (Q28).
   * - đủ → `paid`; lệch trong tolerance → ghi điều chỉnh phần thiếu, `paid`;
   * - thiếu → `partial`; thừa → order hiện tiền thừa;
   * - order đã huỷ → vẫn ghi (tiền đã về), order thành `refund_due` và giao dịch chờ tra soát.
   */
  private async processLaundry(
    hotelId: string,
    parsed: ParsedVietqrWebhook,
    providerTransactionId: string,
    reference: string,
    tolerance: number,
    log: LogFn,
  ) {
    const order = await this.laundry.getOrderByCode(hotelId, reference).catch(() => null);
    if (!order) return this.recordUnmatched('laundry', hotelId, parsed, providerTransactionId, reference, 'LAUNDRY_ORDER_NOT_FOUND', log);

    const remainingNow = order.balance?.remaining ?? 0;
    const preliminary = classifyReceivedAmount(Number(parsed.amount), remainingNow, tolerance);
    const recorded = await this.laundry.recordPayment(hotelId, order.id, {
      amount: parsed.amount,
      method: 'qr',
      reference: providerTransactionId,
      note: parsed.content,
      actor: `vietqr:${parsed.provider}`,
      allowCancelled: true,
      writeOffShortfallUpTo: preliminary === 'within_tolerance' ? tolerance : 0,
      metadata: { provider: parsed.provider, transferContent: parsed.content, bankReference: parsed.reference, transactionDate: parsed.transactionDate },
    });
    if (recorded.status === 'duplicate') return log('duplicate', { reference });

    // Số còn thiếu đọc trong transaction có khoá order, chính xác hơn số đọc trước đó.
    const expectedAmount = recorded.remainingBefore ?? remainingNow;
    let transaction = await this.vietqr.findPendingForTarget(hotelId, 'laundry_order', order.id);
    if (!transaction) {
      transaction = await this.vietqr.createOrUpdatePendingTransaction({
        hotelId,
        targetType: 'laundry_order',
        targetId: order.id,
        reference,
        expectedAmount,
        currency: order.currency,
        transferContent: parsed.content,
        source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
        metadata: { createdFrom: 'incoming_webhook' },
        allowZeroExpected: true,
      });
    }
    const applied = await this.vietqr.applyIncomingToTransaction(transaction, {
      parsed,
      providerTransactionId,
      expectedAmount,
      tolerance,
      extraMetadata: { servicePaymentId: recorded.paymentId, writtenOff: recorded.writtenOff ?? 0, orderCancelled: order.status === 'cancelled' },
    });
    const fresh = await this.laundry.getOrder(hotelId, order.id);
    this.notifications.notifyLaundryOrderEvent({
      eventType: applied.needsReview ? 'laundry_order.payment.needs_review' : `laundry_order.payment.${fresh.paymentStatus}`,
      order: fresh,
      status: fresh.status,
      paymentStatus: fresh.paymentStatus,
      actor: { source: `vietqr:${parsed.provider}` },
    }).catch(err => this.logger.warn(`Notify failed: ${err?.message}`));
    return log(applied.status as VietqrWebhookLogStatus, { reference, error: applied.needsReview ? applied.reviewReason : undefined });
  }
}

type LogFn = (status: VietqrWebhookLogStatus, extra?: { reference?: string; diningSessionId?: string; error?: string }) => Promise<VietqrItemResult>;
