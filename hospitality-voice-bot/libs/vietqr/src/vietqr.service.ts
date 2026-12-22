import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, timingSafeEqual } from 'crypto';
import { In, Repository } from 'typeorm';
import { PaymentReviewResolution, PaymentTransaction, PaymentTransactionSource, PaymentTransactionStatus, PaymentTransactionTargetType } from './entities/payment-transaction.entity';
import { buildVietqrPayload } from './vietqr-payload';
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
  /** Mức lệch số tiền chấp nhận được (Q28), ví dụ 1000 = lệch ≤ 1.000đ vẫn coi là đã trả đủ. Mặc định 0. */
  toleranceAmount?: number;
};

/** Kết quả so số tiền nhận với số còn phải trả. */
export type ReceivedAmountStatus = 'matched' | 'within_tolerance' | 'partial' | 'overpaid';

export function classifyReceivedAmount(received: number, expected: number, tolerance = 0): ReceivedAmountStatus {
  const diff = Math.round((received - expected) * 100) / 100;
  if (diff === 0) return 'matched';
  if (expected > 0 && Math.abs(diff) <= Math.max(0, tolerance)) return 'within_tolerance';
  return diff < 0 ? 'partial' : 'overpaid';
}

/** Lý do tra soát tương ứng với từng trạng thái. */
export const REVIEW_REASON: Record<Exclude<ReceivedAmountStatus, 'matched'> | 'unmatched', string> = {
  within_tolerance: 'WITHIN_TOLERANCE',
  partial: 'PARTIAL',
  overpaid: 'OVERPAID',
  unmatched: 'REFERENCE_NOT_FOUND',
};

export type VietqrPaymentInput = {
  amount: number | string;
  /** Mã bill/order dùng làm nội dung chuyển khoản. Không đưa tên khách hay thông tin cá nhân vào đây. */
  reference: string;
  currency?: string;
};

export type ParsedVietqrWebhook = {
  provider: VietqrProvider;
  /** `out` = tiền ra khỏi tài khoản; không bao giờ được tính là khách thanh toán. */
  direction: 'in' | 'out';
  amount?: number;
  currency?: string;
  reference?: string;
  content?: string;
  transactionId?: string;
  transactionDate?: string;
  raw: Record<string, any>;
};

/** Header có thể mang secret webhook. Không nhận secret qua query string vì URL bị ghi vào log. */
export type VietqrWebhookHeaders = {
  'x-vietqr-secret'?: string;
  authorization?: string;
  'secure-token'?: string;
};

export type VietqrReferencePattern = {
  /** Tiền tố của mã, ví dụ `DS` (bill nhà hàng) hoặc `LD` (order giặt là). */
  codePrefix: string;
  /** Mã lưu trong DB có dấu `-` sau tiền tố hay không (mã cũ dạng `LD-XXXX`). */
  storedWithHyphen?: boolean;
  /** Độ dài cố định của phần sau tiền tố, nếu có. Giúp tách mã khi ngân hàng xoá khoảng trắng. */
  bodyLength?: number;
};

export const VIETQR_DEFAULT_PREFIX = 'FOOD';

@Injectable()
export class VietqrService {
  constructor(
    @InjectRepository(VietqrWebhookLog) private readonly webhookLogRepo: Repository<VietqrWebhookLog>,
    @InjectRepository(PaymentTransaction) private readonly transactionRepo: Repository<PaymentTransaction>,
  ) {}

  createPaymentRequest(config: VietqrConfig | undefined, input: VietqrPaymentInput) {
    const safeConfig = this.normalizeConfig(config);
    if (!safeConfig.enabled) return { enabled: false as const };
    const currency = (input.currency ?? 'VND').toUpperCase();
    // VietQR chỉ chuyển VND; bill tiền tệ khác không được sinh QR với con số sai đơn vị.
    if (currency !== 'VND') return { enabled: false as const, reason: 'VIETQR_VND_ONLY' };
    if (!safeConfig.bankCode || !safeConfig.accountNo) {
      throw new BadRequestException('VIETQR_CONFIG_INCOMPLETE');
    }

    const amount = Math.max(0, Math.round(Number(input.amount ?? 0)));
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('VIETQR_INVALID_AMOUNT');
    const transferContent = this.transferContent(safeConfig, input.reference);
    const template = safeConfig.template || 'compact2';
    const params = new URLSearchParams({
      amount: String(amount),
      addInfo: transferContent,
    });
    if (safeConfig.accountName) params.set('accountName', safeConfig.accountName);

    // Payload VietQR (EMVCo/NAPAS) để app tự vẽ QR, không cần gửi dữ liệu sang img.vietqr.io (A10).
    // Chỉ sinh được khi `bankCode` là mã BIN 6 số của ngân hàng.
    const qrPayload = buildVietqrPayload({ bankBin: safeConfig.bankCode, accountNo: safeConfig.accountNo, amount, addInfo: transferContent });
    return {
      enabled: true as const,
      bankCode: safeConfig.bankCode,
      accountNo: safeConfig.accountNo,
      accountName: safeConfig.accountName,
      amount,
      currency,
      reference: input.reference,
      transferContent,
      qrPayload,
      qrImageUrl: `https://img.vietqr.io/image/${encodeURIComponent(safeConfig.bankCode)}-${encodeURIComponent(safeConfig.accountNo)}-${encodeURIComponent(template)}.png?${params.toString()}`,
      provider: 'vietqr.io',
    };
  }

  async createOrUpdatePendingTransaction(input: {
    hotelId: string;
    targetType: PaymentTransactionTargetType;
    targetId: string;
    reference: string;
    expectedAmount: string | number;
    currency?: string;
    transferContent?: string;
    source?: PaymentTransactionSource;
    metadata?: Record<string, any>;
    /** Cho phép expectedAmount = 0, dùng khi tiền về cho bill đã trả đủ (sẽ thành amount_mismatch để tra soát). */
    allowZeroExpected?: boolean;
  }) {
    const expectedAmount = Number(input.expectedAmount ?? 0);
    const invalid = !Number.isFinite(expectedAmount) || expectedAmount < 0 || (expectedAmount === 0 && !input.allowZeroExpected);
    if (invalid) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
    const existing = await this.findPendingForTarget(input.hotelId, input.targetType, input.targetId);
    // Không ghi DB khi không có gì đổi (app khách gọi lại endpoint QR nhiều lần) (A12).
    const unchanged = existing
      && Number(existing.expectedAmount) === Number(expectedAmount.toFixed(2))
      && existing.reference === input.reference
      && (existing.transferContent ?? undefined) === (input.transferContent ?? undefined)
      && (existing.currency ?? 'VND') === (input.currency ?? 'VND');
    if (existing && unchanged) return existing;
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
      metadata: { ...(existing?.metadata ?? {}), ...(input.metadata ?? {}) },
    };
    return this.transactionRepo.save(existing ? { ...existing, ...data } : this.transactionRepo.create(data));
  }

  listTransactions(
    hotelId: string,
    query: { status?: PaymentTransactionStatus; targetType?: string | string[]; needsReview?: boolean; limit?: number } = {},
  ) {
    const where: any = { hotelId };
    if (query.status) where.status = query.status;
    if (query.targetType) where.targetType = Array.isArray(query.targetType) ? In(query.targetType) : query.targetType;
    if (query.needsReview !== undefined) where.needsReview = query.needsReview;
    return this.transactionRepo.find({
      where,
      order: { updatedAt: 'DESC', createdAt: 'DESC' },
      take: Math.min(200, Math.max(1, Number(query.limit ?? 100))),
    });
  }

  /** Chỉ trả transaction đang `pending`. Transaction đã matched/mismatch không được dùng lại cho giao dịch mới. */
  findPendingForTarget(hotelId: string, targetType: PaymentTransactionTargetType, targetId: string) {
    return this.transactionRepo.findOne({
      where: { hotelId, targetType, targetId, status: 'pending' },
      order: { createdAt: 'DESC' },
    });
  }

  findTransaction(hotelId: string, id: string) {
    return this.transactionRepo.findOne({ where: { id, hotelId } });
  }

  findByProviderTransactionId(hotelId: string, providerTransactionId: string) {
    return this.transactionRepo.findOne({ where: { hotelId, providerTransactionId } });
  }

  /**
   * Ghi giao dịch ngân hàng vào transaction đang pending của bill/order (Q28).
   * `expectedAmount` là số còn phải trả lúc tiền về. Mọi trạng thái khác `matched` đều cần tra soát.
   */
  applyIncomingToTransaction(transaction: PaymentTransaction, input: {
    parsed: ParsedVietqrWebhook;
    providerTransactionId: string;
    expectedAmount?: number;
    tolerance?: number;
    extraMetadata?: Record<string, any>;
  }) {
    if (transaction.status !== 'pending') throw new BadRequestException('PAYMENT_TRANSACTION_NOT_PENDING');
    const receivedAmount = Number(input.parsed.amount ?? 0);
    if (!Number.isFinite(receivedAmount) || receivedAmount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
    const expectedAmount = Number(input.expectedAmount ?? transaction.expectedAmount ?? 0);
    const status = classifyReceivedAmount(receivedAmount, expectedAmount, input.tolerance);
    transaction.expectedAmount = expectedAmount.toFixed(2);
    transaction.receivedAmount = receivedAmount.toFixed(2);
    transaction.providerTransactionId = input.providerTransactionId;
    transaction.transferContent = input.parsed.content?.trim() || transaction.transferContent;
    transaction.source = this.sourceOf(input.parsed);
    transaction.status = status;
    transaction.matchedAt = new Date();
    transaction.needsReview = status !== 'matched';
    transaction.reviewReason = status === 'matched' ? undefined : REVIEW_REASON[status];
    transaction.metadata = {
      ...(transaction.metadata ?? {}),
      ...(input.extraMetadata ?? {}),
      amountDiff: (receivedAmount - expectedAmount).toFixed(2),
      tolerance: Math.max(0, Number(input.tolerance ?? 0)),
      bankReference: input.parsed.reference,
      transactionDate: input.parsed.transactionDate,
      raw: input.parsed.raw ?? {},
    };
    return this.transactionRepo.save(transaction);
  }

  /** Tiền về nhưng không tìm thấy bill/order: lưu lại để staff tra soát và gán tay (Q28). */
  recordUnmatchedIncoming(input: { hotelId: string; scope: string; parsed: ParsedVietqrWebhook; providerTransactionId: string; reference?: string; reason?: string }) {
    return this.transactionRepo.save(this.transactionRepo.create({
      hotelId: input.hotelId,
      targetType: 'unassigned',
      targetId: '',
      reference: input.reference ?? '',
      expectedAmount: '0',
      receivedAmount: Number(input.parsed.amount ?? 0).toFixed(2),
      currency: input.parsed.currency ?? 'VND',
      status: 'unmatched',
      source: this.sourceOf(input.parsed),
      providerTransactionId: input.providerTransactionId,
      transferContent: input.parsed.content?.trim() || undefined,
      matchedAt: new Date(),
      needsReview: true,
      reviewReason: input.reason ?? REVIEW_REASON.unmatched,
      metadata: {
        scope: input.scope,
        bankReference: input.parsed.reference,
        transactionDate: input.parsed.transactionDate,
        raw: input.parsed.raw ?? {},
      },
    }));
  }

  /**
   * Staff đánh dấu đã tra soát. Chỉ chạy một lần (cập nhật có điều kiện `needsReview = true`).
   * Gán giao dịch chưa khớp vào bill: truyền `assignTo` (nơi gọi tự ghi tiền vào bill).
   */
  async resolveReview(
    hotelId: string,
    id: string,
    input: { resolution: PaymentReviewResolution; note?: string; actor?: string; assignTo?: { targetType: PaymentTransactionTargetType; targetId: string; reference: string } },
  ) {
    const transaction = await this.transactionRepo.findOne({ where: { id, hotelId } });
    if (!transaction) throw new BadRequestException('PAYMENT_TRANSACTION_NOT_FOUND');
    if (!transaction.needsReview) throw new BadRequestException('PAYMENT_TRANSACTION_ALREADY_REVIEWED');
    if (input.resolution === 'assigned' && (!input.assignTo || transaction.status !== 'unmatched')) {
      throw new BadRequestException('PAYMENT_TRANSACTION_CANNOT_ASSIGN');
    }
    const note = input.note?.trim();
    if (!note && input.resolution !== 'accepted') throw new BadRequestException('REVIEW_NOTE_REQUIRED');
    const patch: Partial<PaymentTransaction> = {
      needsReview: false,
      reviewResolution: input.resolution,
      reviewedAt: new Date(),
      reviewedBy: input.actor,
      reviewNote: note || undefined,
    };
    if (input.assignTo) {
      patch.targetType = input.assignTo.targetType;
      patch.targetId = input.assignTo.targetId;
      patch.reference = input.assignTo.reference;
      patch.status = 'manual_confirmed';
      patch.confirmedAt = new Date();
      patch.confirmedBy = input.actor;
    }
    const result = await this.transactionRepo.update({ id, hotelId, needsReview: true }, patch as any);
    if (!result.affected) throw new BadRequestException('PAYMENT_TRANSACTION_ALREADY_REVIEWED');
    return { ...transaction, ...patch };
  }

  private sourceOf(parsed: ParsedVietqrWebhook): PaymentTransactionSource {
    return parsed.provider === 'generic' ? 'vietqr' : parsed.provider;
  }

  /**
   * Xác nhận tay. Chỉ chạy được một lần, từ `pending` hoặc `amount_mismatch`
   * (cập nhật có điều kiện nên hai lần bấm đồng thời chỉ một lần thành công).
   */
  async confirmTransactionManually(hotelId: string, id: string, actor?: string, note?: string) {
    const transaction = await this.transactionRepo.findOne({ where: { id, hotelId } });
    if (!transaction) throw new BadRequestException('PAYMENT_TRANSACTION_NOT_FOUND');
    // partial/overpaid: dùng cho laundry (order chưa được đánh dấu paid). Bill nhà hàng đã ghi tiền thì đi qua resolveReview.
    const confirmable: PaymentTransactionStatus[] = ['pending', 'amount_mismatch', 'partial', 'overpaid'];
    if (!confirmable.includes(transaction.status)) throw new BadRequestException('PAYMENT_TRANSACTION_ALREADY_CONFIRMED');
    const mergedNote = [transaction.note?.trim(), note?.trim()].filter(Boolean).join('\n') || null;
    const confirmedAt = new Date();
    const result = await this.transactionRepo.update(
      { id, hotelId, status: In(confirmable) },
      { status: 'manual_confirmed', confirmedAt, confirmedBy: actor, note: mergedNote as any, needsReview: false, reviewedAt: confirmedAt, reviewedBy: actor, reviewResolution: 'accepted' },
    );
    if (!result.affected) throw new BadRequestException('PAYMENT_TRANSACTION_ALREADY_CONFIRMED');
    return { ...transaction, status: 'manual_confirmed' as const, confirmedAt, confirmedBy: actor, note: mergedNote ?? undefined };
  }

  normalizeConfig(config: VietqrConfig | undefined): VietqrConfig {
    return {
      enabled: config?.enabled === true,
      provider: this.normalizeProvider(config?.provider),
      bankCode: config?.bankCode?.trim(),
      accountNo: config?.accountNo?.trim(),
      accountName: config?.accountName?.trim(),
      template: config?.template?.trim() || 'compact2',
      descriptionPrefix: this.normalizePrefix(config?.descriptionPrefix),
      webhookSecret: config?.webhookSecret?.trim(),
      toleranceAmount: this.normalizeTolerance(config?.toleranceAmount),
    };
  }

  /** Parse payload thành danh sách giao dịch (Casso có thể gửi nhiều giao dịch trong một request). */
  parseWebhook(config: VietqrConfig | undefined, payload: Record<string, any>): ParsedVietqrWebhook[] {
    const provider = this.normalizeConfig(config).provider ?? 'generic';
    if (provider === 'casso') return this.parseCassoWebhook(payload);
    if (provider === 'sepay') return [this.parseSepayWebhook(payload)];
    return [this.parseGenericWebhook(payload)];
  }

  /**
   * Khoá chống trùng cho một giao dịch ngân hàng. Dùng mã giao dịch của provider;
   * nếu provider không gửi mã thì băm (số tiền + nội dung + thời gian giao dịch), không dùng mã bill.
   */
  providerTransactionKey(parsed: ParsedVietqrWebhook) {
    if (parsed.transactionId) return `${parsed.provider}:${parsed.transactionId}`;
    const digest = createHash('sha256')
      .update([parsed.amount ?? '', parsed.content ?? '', parsed.reference ?? '', parsed.transactionDate ?? ''].join('|'))
      .digest('hex')
      .slice(0, 32);
    return `${parsed.provider}:hash:${digest}`;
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

  /** Webhook phải có secret; không cấu hình secret thì từ chối (trước đây là cho qua mọi request). */
  isWebhookConfigured(config: VietqrConfig | undefined) {
    return Boolean(this.normalizeConfig(config).webhookSecret);
  }

  /**
   * Kiểm secret từ header. Nhận:
   * - `x-vietqr-secret: <secret>` (generic);
   * - `Authorization: Apikey <secret>` (SePay) hoặc `Authorization: Bearer <secret>`;
   * - `secure-token: <secret>` (Casso webhook v1).
   * So sánh constant-time.
   */
  verifyWebhookSecret(config: VietqrConfig | undefined, headers: VietqrWebhookHeaders = {}) {
    const expected = this.normalizeConfig(config).webhookSecret;
    if (!expected) return false;
    const candidates = [
      headers['x-vietqr-secret'],
      this.stripAuthScheme(headers.authorization),
      headers['secure-token'],
    ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
    return candidates.some(candidate => this.safeEqual(candidate.trim(), expected));
  }

  /**
   * Tìm mã bill/order trong nội dung chuyển khoản. Chịu được việc ngân hàng bỏ khoảng trắng, dấu `-`
   * hoặc đổi chữ thường. Không tìm thấy thì trả chuỗi rỗng (không lấy cả nội dung làm mã).
   */
  extractReference(config: VietqrConfig | undefined, input: string | undefined, pattern: VietqrReferencePattern) {
    const compact = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!compact) return '';
    const codePrefix = pattern.codePrefix.toUpperCase();
    const body = pattern.bodyLength ? `[A-Z0-9]{${pattern.bodyLength}}` : '[A-Z0-9]{4,16}';
    const codeRegex = new RegExp(`${codePrefix}(${body})`);
    const prefix = this.normalizeConfig(config).descriptionPrefix ?? VIETQR_DEFAULT_PREFIX;
    const afterPrefixIndex = compact.indexOf(prefix);
    const searchAreas = afterPrefixIndex >= 0 ? [compact.slice(afterPrefixIndex + prefix.length), compact] : [compact];
    for (const area of searchAreas) {
      const match = codeRegex.exec(area);
      if (match?.[1]) return pattern.storedWithHyphen ? `${codePrefix}-${match[1]}` : `${codePrefix}${match[1]}`;
    }
    return '';
  }

  private transferContent(config: VietqrConfig, reference: string) {
    const prefix = config.descriptionPrefix || VIETQR_DEFAULT_PREFIX;
    return [prefix, reference.replace(/[^A-Za-z0-9]/g, '').toUpperCase()].filter(Boolean).join(' ');
  }

  private parseGenericWebhook(payload: Record<string, any>): ParsedVietqrWebhook {
    return {
      provider: 'generic',
      direction: 'in',
      amount: this.firstNumber(payload, ['amount', 'transferAmount', 'value']),
      currency: this.firstString(payload, ['currency']) || 'VND',
      reference: this.firstString(payload, ['reference', 'ref']),
      content: this.firstString(payload, ['content', 'description', 'addInfo', 'memo']),
      transactionId: this.firstString(payload, ['transactionId', 'tid', 'id']),
      transactionDate: this.firstString(payload, ['transactionDate', 'when', 'date']),
      raw: payload,
    };
  }

  private parseCassoWebhook(payload: Record<string, any>): ParsedVietqrWebhook[] {
    const rows = Array.isArray(payload?.data) ? payload.data : payload?.data ? [payload.data] : [payload];
    return rows.map((data: Record<string, any>) => {
      const rawAmount = Number(data?.amount ?? data?.creditAmount ?? data?.transferAmount);
      return {
        provider: 'casso' as const,
        // Casso trả số âm cho giao dịch tiền ra.
        direction: Number.isFinite(rawAmount) && rawAmount < 0 ? 'out' as const : 'in' as const,
        amount: Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : undefined,
        currency: this.firstString(data, ['currency']) || 'VND',
        reference: this.firstString(data, ['reference']),
        content: this.firstString(data, ['description', 'content', 'addInfo']),
        transactionId: this.firstString(data, ['tid', 'id', 'transactionId']),
        transactionDate: this.firstString(data, ['when', 'transactionDateTime', 'transactionDate']),
        raw: data ?? {},
      };
    });
  }

  private parseSepayWebhook(payload: Record<string, any>): ParsedVietqrWebhook {
    const transferType = this.firstString(payload, ['transferType']).toLowerCase();
    return {
      provider: 'sepay',
      direction: transferType === 'out' ? 'out' : 'in',
      amount: this.firstNumber(payload, ['transferAmount', 'amount']),
      currency: this.firstString(payload, ['currency']) || 'VND',
      reference: this.firstString(payload, ['referenceCode', 'reference']),
      content: this.firstString(payload, ['content', 'description']),
      transactionId: this.firstString(payload, ['id', 'transactionId']),
      transactionDate: this.firstString(payload, ['transactionDate']),
      raw: payload,
    };
  }

  private normalizeProvider(value?: string): VietqrProvider {
    return value === 'casso' || value === 'sepay' ? value : 'generic';
  }

  private normalizeTolerance(value?: number | string) {
    const numberValue = Number(value ?? 0);
    return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : 0;
  }

  private normalizePrefix(value?: string) {
    const compact = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return compact || VIETQR_DEFAULT_PREFIX;
  }

  private stripAuthScheme(value?: string) {
    if (!value) return undefined;
    const match = /^(Apikey|Bearer)\s+(.+)$/i.exec(value.trim());
    return match ? match[2] : undefined;
  }

  private safeEqual(left: string, right: string) {
    const a = createHash('sha256').update(left).digest();
    const b = createHash('sha256').update(right).digest();
    return timingSafeEqual(a, b);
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
}
