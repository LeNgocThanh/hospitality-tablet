import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { HotelService } from '@app/hotel';
import { LaundryService } from '@app/laundry';
import { RestaurantService } from '@app/restaurant';
import { VietqrService } from '@app/vietqr';

export type VietqrWebhookScope = 'restaurant' | 'laundry';

@Injectable()
export class VietqrPaymentWebhookService {
  constructor(
    private readonly hotels: HotelService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly vietqr: VietqrService,
  ) {}

  async confirmPayment(scope: VietqrWebhookScope, hotelId: string, payload: Record<string, any>, providedSecret?: string) {
    return scope === 'restaurant'
      ? this.confirmRestaurantPayment(hotelId, payload, providedSecret)
      : this.confirmLaundryPayment(hotelId, payload, providedSecret);
  }

  async reconcilePayments(scope: VietqrWebhookScope, hotelId: string, rows: Record<string, any>[], providedSecret?: string) {
    const results = [];
    for (const row of rows) {
      try {
        const result = await this.confirmPayment(scope, hotelId, row, providedSecret);
        results.push({ ok: true, input: row, result });
      } catch (error: any) {
        results.push({ ok: false, input: row, error: error?.response?.message ?? error?.message ?? 'RECONCILE_FAILED' });
      }
    }
    return { ok: true, total: rows.length, matched: results.filter(item => item.ok).length, results };
  }

  private async confirmRestaurantPayment(hotelId: string, payload: Record<string, any>, providedSecret?: string) {
    const hotel = await this.hotels.findBySlug(hotelId);
    const config = hotel.settings?.restaurant?.vietqr;
    if (config?.enabled !== true) throw new BadRequestException('VIETQR_DISABLED');
    if (!this.vietqr.verifyWebhookSecret(config, providedSecret)) {
      throw new UnauthorizedException('VIETQR_WEBHOOK_UNAUTHORIZED');
    }
    const parsed = this.vietqr.parseWebhook(config, payload);
    const reference = this.vietqr.extractReference(config, parsed.content || parsed.reference);
    try {
      let transaction = await this.vietqr.markTransactionFromIncoming({
        hotelId: hotel.slug,
        reference,
        amount: parsed.amount,
        transactionId: parsed.transactionId,
        content: parsed.content,
        source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
        metadata: { rawReference: parsed.reference },
      });
      if (!transaction) {
        const session = await this.restaurant.getDiningSessionByCode(hotel.slug, reference);
        const remaining = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
        await this.vietqr.createOrUpdatePendingTransaction({
          hotelId: hotel.slug,
          targetType: 'dining_session',
          targetId: session.id,
          reference,
          expectedAmount: remaining,
          currency: session.currency,
          transferContent: parsed.content,
          source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
          metadata: { createdFrom: 'incoming_webhook' },
        });
        transaction = await this.vietqr.markTransactionFromIncoming({
          hotelId: hotel.slug,
          reference,
          amount: parsed.amount,
          transactionId: parsed.transactionId,
          content: parsed.content,
          source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
          metadata: { rawReference: parsed.reference },
        });
      }
      if (transaction?.status === 'amount_mismatch') {
        await this.vietqr.logWebhook({
          hotelId: hotel.slug,
          parsed,
          status: 'amount_mismatch',
          diningSessionId: transaction.targetType === 'dining_session' ? transaction.targetId : undefined,
          reference,
          error: 'AMOUNT_MISMATCH',
        });
        return { ok: true, status: 'amount_mismatch', transaction };
      }
      const result = await this.restaurant.confirmDiningQrPayment(hotel.slug, reference, {
        amount: parsed.amount,
        reference: parsed.transactionId || parsed.reference || reference,
        transactionId: parsed.transactionId,
        note: parsed.content,
        actor: `vietqr:${parsed.provider}`,
      });
      await this.vietqr.logWebhook({
        hotelId: hotel.slug,
        parsed,
        status: result.status,
        diningSessionId: result.diningSessionId,
        reference,
      });
      return { ok: true, status: result.status, session: result.session };
    } catch (error: any) {
      await this.vietqr.logWebhook({
        hotelId: hotel.slug,
        parsed,
        status: error?.message === 'DINING_SESSION_NOT_FOUND' ? 'unmatched' : 'error',
        reference,
        error: error?.message,
      });
      throw error;
    }
  }

  private async confirmLaundryPayment(hotelId: string, payload: Record<string, any>, providedSecret?: string) {
    const hotel = await this.hotels.findBySlug(hotelId);
    const config = {
      ...(hotel.settings?.laundry?.vietqr ?? {}),
      descriptionPrefix: hotel.settings?.laundry?.vietqr?.descriptionPrefix ?? 'LAUNDRY',
    };
    if (config?.enabled !== true) throw new BadRequestException('VIETQR_DISABLED');
    if (!this.vietqr.verifyWebhookSecret(config, providedSecret)) {
      throw new UnauthorizedException('VIETQR_WEBHOOK_UNAUTHORIZED');
    }
    const parsed = this.vietqr.parseWebhook(config, payload);
    const reference = this.vietqr.extractReference(config, parsed.content || parsed.reference);
    try {
      let transaction = await this.vietqr.markTransactionFromIncoming({
        hotelId: hotel.slug,
        reference,
        amount: parsed.amount,
        transactionId: parsed.transactionId,
        content: parsed.content,
        source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
        metadata: { rawReference: parsed.reference },
      });
      if (!transaction) {
        const order = await this.laundry.getOrderByCode(hotel.slug, reference);
        await this.vietqr.createOrUpdatePendingTransaction({
          hotelId: hotel.slug,
          targetType: 'laundry_order',
          targetId: order.id,
          reference,
          expectedAmount: order.total,
          currency: order.currency,
          transferContent: parsed.content,
          source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
          metadata: { createdFrom: 'incoming_webhook' },
        });
        transaction = await this.vietqr.markTransactionFromIncoming({
          hotelId: hotel.slug,
          reference,
          amount: parsed.amount,
          transactionId: parsed.transactionId,
          content: parsed.content,
          source: parsed.provider === 'generic' ? 'vietqr' : parsed.provider,
          metadata: { rawReference: parsed.reference },
        });
      }
      if (transaction && ['matched', 'manual_confirmed'].includes(transaction.status)) {
        const order = await this.laundry.getOrderByCode(hotel.slug, reference);
        if (order.paymentStatus === 'paid') {
          await this.vietqr.logWebhook({
            hotelId: hotel.slug,
            parsed,
            status: 'duplicate',
            reference,
          });
          return { ok: true, status: 'duplicate', transaction, order };
        }
      }
      if (transaction?.status === 'amount_mismatch') {
        await this.vietqr.logWebhook({
          hotelId: hotel.slug,
          parsed,
          status: 'amount_mismatch',
          reference,
          error: 'AMOUNT_MISMATCH',
        });
        return { ok: true, status: 'amount_mismatch', transaction };
      }
      const order = await this.laundry.getOrderByCode(hotel.slug, reference);
      const saved = await this.laundry.updatePaymentStatus(hotel.slug, order.id, 'paid', {
        method: 'qr',
        reference: parsed.transactionId || parsed.reference || reference,
        note: parsed.content,
      }, `vietqr:${parsed.provider}`);
      await this.vietqr.logWebhook({
        hotelId: hotel.slug,
        parsed,
        status: 'matched',
        reference,
      });
      return { ok: true, status: 'matched', order: saved };
    } catch (error: any) {
      await this.vietqr.logWebhook({
        hotelId: hotel.slug,
        parsed,
        status: error?.message === 'LAUNDRY_ORDER_NOT_FOUND' ? 'unmatched' : 'error',
        reference,
        error: error?.message,
      });
      throw error;
    }
  }
}
