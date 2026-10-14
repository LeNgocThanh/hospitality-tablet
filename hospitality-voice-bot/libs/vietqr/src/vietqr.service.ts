import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaymentTransaction, PaymentTransactionSource, PaymentTransactionStatus } from './entities/payment-transaction.entity';
import { VietqrWebhookLog, VietqrWebhookLogStatus } from './entities/vietqr-webhook-log.entity';

export type VietqrProvider = 'generic' | 'casso' | 'sepay';
export type VietqrConfig = {
  enabled?: boolean;
  provider?: VietqrProvider;
  bankCode?: string;
  accountNo?: string;
  accountName?: string;
  template?: string;
  descriptionPrefix?: string;
  webhookSecret?: string;
};

export type VietqrPaymentInput = {
  amount: number | string;
  reference: string;
  description?: string;
  currency?: string;
};

export type ParsedVietqrWebhook = {
  provider: VietqrProvider;
  amount?: number;
  currency?: string;
  reference?: string;
  content?: string;
  transactionId?: string;
  raw: Record<string, any>;
};

@Injectable()
export class VietqrService {
  constructor(
    @InjectRepository(VietqrWebhookLog) private readonly webhookLogRepo: Repository<VietqrWebhookLog>,
    @InjectRepository(PaymentTransaction) private readonly transactionRepo: Repository<PaymentTransaction>,
  ) {}

  createPaymentRequest(config: VietqrConfig | undefined, input: VietqrPaymentInput) {
    const safeConfig = this.normalizeConfig(config);
    if (!safeConfig.enabled) return { enabled: false };
    if (!safeConfig.bankCode || !safeConfig.accountNo) {
      throw new BadRequestException('VIETQR_CONFIG_INCOMPLETE');
    }

    const amount = Math.max(0, Math.round(Number(input.amount ?? 0)));
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('VIETQR_INVALID_AMOUNT');
    const transferContent = this.transferContent(safeConfig, input.reference, input.description);
    const template = safeConfig.template || 'compact2';
    const params = new URLSearchParams({
      amount: String(amount),
      addInfo: transferContent,
    });
    if (safeConfig.accountName) params.set('accountName', safeConfig.accountName);

    return {
      enabled: true,
      bankCode: safeConfig.bankCode,
      accountNo: safeConfig.accountNo,
      accountName: safeConfig.accountName,
      amount,
      currency: input.currency ?? 'VND',
      reference: input.reference,
      transferContent,
      qrImageUrl: `https://img.vietqr.io/image/${encodeURIComponent(safeConfig.bankCode)}-${encodeURIComponent(safeConfig.accountNo)}-${encodeURIComponent(template)}.png?${params.toString()}`,
      provider: 'vietqr.io',
    };
  }

  async createOrUpdatePendingTransaction(input: {
    hotelId: string;
    targetType: 'dining_session' | 'service_submission' | 'laundry_order';
    targetId: string;
    reference: string;
    expectedAmount: string | number;
    currency?: string;
    transferContent?: string;
    source?: PaymentTransactionSource;
    metadata?: Record<string, any>;
  }) {
    const expectedAmount = Number(input.expectedAmount ?? 0);
    if (!Number.isFinite(expectedAmount) || expectedAmount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
    const existing = await this.transactionRepo.findOne({
      where: {
        hotelId: input.hotelId,
        targetType: input.targetType,
        targetId: input.targetId,
        status: 'pending',
      },
      order: { createdAt: 'DESC' },
    });
    const data = {
      hotelId: input.hotelId,
      targetType: input.targetType,
      targetId: input.targetId,
      reference: input.reference,
      expectedAmount: expectedAmount.toFixed(2),
      currency: input.currency ?? 'VND',
      status: 'pending' as PaymentTransactionStatus,
      source: input.source ?? 'vietqr',
      transferContent: input.transferContent,
      metadata: input.metadata ?? {},
    };
    return this.transactionRepo.save(existing ? { ...existing, ...data } : this.transactionRepo.create(data));
  }

  listTransactions(hotelId: string, query: { status?: PaymentTransactionStatus; targetType?: string; limit?: number } = {}) {
    const where: any = { hotelId };
    if (query.status) where.status = query.status;
    if (query.targetType) where.targetType = query.targetType;
    return this.transactionRepo.find({
      where,
      order: { updatedAt: 'DESC', createdAt: 'DESC' },
      take: Math.min(200, Math.max(1, Number(query.limit ?? 100))),
    });
  }

  async findTransactionForIncoming(input: {
    hotelId: string;
    reference: string;
    transactionId?: string;
  }) {
    if (input.transactionId) {
      const existingByTxn = await this.transactionRepo.findOne({
        where: { hotelId: input.hotelId, providerTransactionId: input.transactionId },
      });
      if (existingByTxn) return existingByTxn;
    }
    return this.transactionRepo.findOne({
      where: { hotelId: input.hotelId, reference: input.reference },
      order: { createdAt: 'DESC' },
    });
  }

  async markTransactionFromIncoming(input: {
    hotelId: string;
    reference: string;
    amount?: number;
    transactionId?: string;
    content?: string;
    source?: PaymentTransactionSource;
    metadata?: Record<string, any>;
    tolerance?: number;
  }) {
    const transaction = await this.findTransactionForIncoming(input);
    if (!transaction) return null;
    if (['matched', 'manual_confirmed'].includes(transaction.status)) return transaction;
    const receivedAmount = Number(input.amount ?? 0);
    if (!Number.isFinite(receivedAmount) || receivedAmount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
    const expectedAmount = Number(transaction.expectedAmount ?? 0);
    const tolerance = Math.max(0, Number(input.tolerance ?? 0));
    const amountOk = Math.abs(receivedAmount - expectedAmount) <= tolerance;
    transaction.receivedAmount = receivedAmount.toFixed(2);
    transaction.providerTransactionId = input.transactionId?.trim() || transaction.providerTransactionId;
    transaction.transferContent = input.content?.trim() || transaction.transferContent;
    transaction.source = input.source ?? transaction.source;
    transaction.status = amountOk ? 'matched' : 'amount_mismatch';
    transaction.matchedAt = new Date();
    transaction.metadata = {
      ...(transaction.metadata ?? {}),
      ...(input.metadata ?? {}),
      amountDiff: (receivedAmount - expectedAmount).toFixed(2),
    };
    return this.transactionRepo.save(transaction);
  }

  async confirmTransactionManually(hotelId: string, id: string, actor?: string, note?: string) {
    const transaction = await this.transactionRepo.findOne({ where: { id, hotelId } });
    if (!transaction) throw new BadRequestException('PAYMENT_TRANSACTION_NOT_FOUND');
    transaction.status = 'manual_confirmed';
    transaction.confirmedAt = new Date();
    transaction.confirmedBy = actor;
    transaction.note = [transaction.note?.trim(), note?.trim()].filter(Boolean).join('\n') || undefined;
    return this.transactionRepo.save(transaction);
  }

  normalizeConfig(config: VietqrConfig | undefined): VietqrConfig {
    return {
      enabled: config?.enabled === true,
      provider: this.normalizeProvider(config?.provider),
      bankCode: config?.bankCode?.trim(),
      accountNo: config?.accountNo?.trim(),
      accountName: config?.accountName?.trim(),
      template: config?.template?.trim() || 'compact2',
      descriptionPrefix: config?.descriptionPrefix?.trim() || 'FOOD',
      webhookSecret: config?.webhookSecret?.trim(),
    };
  }

  parseWebhook(config: VietqrConfig | undefined, payload: Record<string, any>): ParsedVietqrWebhook {
    const provider = this.normalizeConfig(config).provider ?? 'generic';
    if (provider === 'casso') return this.parseCassoWebhook(payload);
    if (provider === 'sepay') return this.parseSepayWebhook(payload);
    return this.parseGenericWebhook(payload);
  }

  logWebhook(input: {
    hotelId: string;
    parsed: ParsedVietqrWebhook;
    status: VietqrWebhookLogStatus;
    diningSessionId?: string;
    reference?: string;
    error?: string;
  }) {
    return this.webhookLogRepo.save(this.webhookLogRepo.create({
      hotelId: input.hotelId,
      provider: input.parsed.provider,
      status: input.status,
      diningSessionId: input.diningSessionId,
      transactionId: input.parsed.transactionId,
      reference: input.reference ?? input.parsed.reference,
      content: input.parsed.content,
      amount: input.parsed.amount !== undefined ? String(input.parsed.amount) : undefined,
      currency: input.parsed.currency,
      error: input.error,
      payload: input.parsed.raw ?? {},
    }));
  }

  verifyWebhookSecret(config: VietqrConfig | undefined, provided?: string) {
    const expected = this.normalizeConfig(config).webhookSecret;
    if (!expected) return true;
    return Boolean(provided && provided === expected);
  }

  extractReference(config: VietqrConfig | undefined, input: string | undefined) {
    const text = String(input ?? '').trim();
    if (!text) return '';
    const prefix = this.normalizeConfig(config).descriptionPrefix || 'FOOD';
    const prefixed = new RegExp(`${this.escapeRegExp(prefix)}\\s+([A-Z0-9-]+)`, 'i').exec(text);
    if (prefixed?.[1]) return prefixed[1].toUpperCase();
    const diningCode = /\bDS-[A-Z0-9]+\b/i.exec(text);
    if (diningCode?.[0]) return diningCode[0].toUpperCase();
    return text.toUpperCase();
  }

  private transferContent(config: VietqrConfig, reference: string, description?: string) {
    const prefix = config.descriptionPrefix || 'FOOD';
    return [prefix, reference, description].map(item => String(item ?? '').trim()).filter(Boolean).join(' ');
  }

  private parseGenericWebhook(payload: Record<string, any>): ParsedVietqrWebhook {
    return {
      provider: 'generic',
      amount: this.firstNumber(payload, ['amount', 'transferAmount', 'value']),
      currency: this.firstString(payload, ['currency']) || 'VND',
      reference: this.firstString(payload, ['reference', 'ref', 'transactionId', 'id']),
      content: this.firstString(payload, ['content', 'description', 'addInfo', 'memo']),
      transactionId: this.firstString(payload, ['transactionId', 'tid', 'id', 'reference']),
      raw: payload,
    };
  }

  private parseCassoWebhook(payload: Record<string, any>): ParsedVietqrWebhook {
    const data = Array.isArray(payload.data) ? payload.data[0] ?? {} : payload.data ?? payload;
    return {
      provider: 'casso',
      amount: this.firstNumber(data, ['amount', 'creditAmount', 'transferAmount']),
      currency: this.firstString(data, ['currency']) || 'VND',
      reference: this.firstString(data, ['tid', 'reference', 'id', 'transactionId']),
      content: this.firstString(data, ['description', 'content', 'addInfo']),
      transactionId: this.firstString(data, ['tid', 'id', 'transactionId', 'reference']),
      raw: payload,
    };
  }

  private parseSepayWebhook(payload: Record<string, any>): ParsedVietqrWebhook {
    return {
      provider: 'sepay',
      amount: this.firstNumber(payload, ['transferAmount', 'amount', 'value']),
      currency: this.firstString(payload, ['currency']) || 'VND',
      reference: this.firstString(payload, ['referenceCode', 'reference', 'id', 'transactionId']),
      content: this.firstString(payload, ['content', 'description', 'transferContent']),
      transactionId: this.firstString(payload, ['id', 'transactionId', 'referenceCode', 'reference']),
      raw: payload,
    };
  }

  private normalizeProvider(value?: string): VietqrProvider {
    return value === 'casso' || value === 'sepay' ? value : 'generic';
  }

  private firstString(payload: Record<string, any>, keys: string[]) {
    for (const key of keys) {
      const value = payload?.[key];
      if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
    }
    return '';
  }

  private firstNumber(payload: Record<string, any>, keys: string[]) {
    for (const key of keys) {
      const value = payload?.[key];
      const numberValue = Number(value);
      if (Number.isFinite(numberValue) && numberValue > 0) return numberValue;
    }
    return undefined;
  }

  private escapeRegExp(value: string) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
