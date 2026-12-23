import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import {
  BillingSnapshot,
  computeBill,
  DEFAULT_BILLING_TIMEZONE,
  HotelBillingPolicy,
  ledgerHasMoney,
  LedgerSummary,
  resolveServiceBilling,
  roundMoney,
  ServiceLedgerService,
  ServicePayment,
  ServicePaymentMethod,
  summarizeLedger,
  summarizeLedgerRows,
  zonedRange,
} from '@app/billing';
import {
  LAUNDRY_ORDER_STATUS_SEQUENCE,
  LAUNDRY_ORDERABLE_SERVICE_TYPES,
  LAUNDRY_TERMINAL_STATUSES,
  LaundryCategory,
  LaundryItem,
  LaundryOrder,
  LaundryPaymentPreference,
  LaundryPaymentStatus,
  LaundryOrderLine,
  LaundryOrderStatus,
  LaundryPrice,
  LaundryServiceType,
  LaundryStatusLog,
} from './entities/laundry.entity';
import {
  generateLaundryOrderCode,
  laundryLineAmount,
  normalizeLaundryWeight,
  LAUNDRY_MAX_LINE_QUANTITY,
  LAUNDRY_MAX_ORDER_LINES,
  legacyLaundryOrderCode,
  verifyLaundryGuestToken,
} from './laundry-utils';
import {
  computePromisedAt,
  DEFAULT_LAUNDRY_SETTINGS,
  expressSurchargeAmount,
  LaundryOrderingSettings,
  LaundryPickupSlot,
} from './laundry-schedule';

type LaundryOrderLineInput = { itemId: string; priceId?: string; serviceType?: LaundryServiceType; quantity?: number; weightKg?: number; note?: string };

export type LaundryGuestActor = {
  apiKeyId?: string;
  /** Key/token gắn cố định với phòng (context có `roomNumber`). */
  locationBound?: boolean;
  /** Token trả về lúc tạo order (header `X-Guest-Token`). */
  guestToken?: string;
};

export function canGuestAccessLaundryOrder(order: Pick<LaundryOrder, 'id' | 'metadata'>, actor: LaundryGuestActor) {
  if (actor.guestToken && verifyLaundryGuestToken(actor.guestToken) === order.id) return true;
  const sourceApiKeyId = order.metadata?.sourceApiKeyId;
  return Boolean(actor.locationBound && actor.apiKeyId && sourceApiKeyId && sourceApiKeyId === actor.apiKeyId);
}

/** Số lượng phải là số nguyên 1–99 (A4). */
export function normalizeLaundryQuantity(value: unknown) {
  const quantity = value === undefined || value === null ? 1 : Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LAUNDRY_MAX_LINE_QUANTITY) {
    throw new BadRequestException('LAUNDRY_QUANTITY_INVALID');
  }
  return quantity;
}

export type CreateLaundryOrderOptions = {
  /** Giặt nhanh (Q33). */
  express?: boolean;
  /** Khung giờ lấy đồ đã kiểm hợp lệ (Q34); không có thì lấy đồ sớm nhất có thể. */
  pickupSlot?: LaundryPickupSlot | null;
  settings?: LaundryOrderingSettings;
  /** Phí/thuế laundry (Q36); không có thì dùng mặc định laundry (VAT 8% đã gồm trong giá). */
  billing?: BillingSnapshot;
  /** Khách chọn ghi vào phòng; chỉ nhận khi phòng đã xác thực. */
  paymentPreference?: LaundryPaymentPreference;
  /** Khách đồng ý phạm vi tự điều chỉnh giá sau kiểm đồ (Q32); không gửi = không đồng ý. */
  acceptPriceAdjust?: boolean;
  timeZone?: string;
  now?: Date;
};

const LEDGER_TARGET = 'laundry_order' as const;

export type RecordLaundryPaymentInput = {
  /** Không có thì thu đúng số còn thiếu. */
  amount?: string | number;
  method: ServicePaymentMethod;
  reference?: string;
  note?: string;
  actor?: string;
  /** Tiền đã về tài khoản (webhook): vẫn ghi dù đơn đã huỷ (đơn thành `refund_due`). */
  allowCancelled?: boolean;
  /** Thu tay: không cho thu quá số còn thiếu. */
  rejectOverBalance?: boolean;
  /** Thiếu ≤ mức này thì ghi điều chỉnh phần thiếu (tolerance VietQR). */
  writeOffShortfallUpTo?: number;
  metadata?: Record<string, any>;
};

/** Giới hạn duyệt: `null` = được làm mọi mức (quản lý); số = mức tối đa không cần quản lý. */
export type ApprovalLimit = number | null;

function assertWithinApproval(amount: number, limit: ApprovalLimit | undefined) {
  if (limit === null || limit === undefined) return;
  if (amount > limit + 0.005) throw new ForbiddenException('REFUND_NEEDS_MANAGER_APPROVAL');
}

function requireReason(reason?: string) {
  const trimmed = reason?.trim();
  if (!trimmed) throw new BadRequestException('REFUND_REASON_REQUIRED');
  return trimmed;
}

/** Dòng sổ trả cho khách: bỏ người làm và metadata nội bộ. */
function guestPaymentView(row: ServicePayment) {
  return { id: row.id, kind: row.kind, amount: row.amount, currency: row.currency, method: row.method, createdAt: row.createdAt };
}

/**
 * Chỉ đi tiến (được nhảy bước); huỷ được từ trạng thái chưa kết thúc.
 * `awaiting_guest` (2c) chỉ vào/ra qua bước kiểm đồ và xác nhận của khách; đổi tay chỉ được huỷ.
 */
export function canTransitionLaundryStatus(from: LaundryOrderStatus, to: LaundryOrderStatus) {
  if (LAUNDRY_TERMINAL_STATUSES.includes(from)) return false;
  if (to === 'cancelled') return true;
  if (to === 'awaiting_guest' || from === 'awaiting_guest') return false;
  const fromIndex = LAUNDRY_ORDER_STATUS_SEQUENCE.indexOf(from);
  const toIndex = LAUNDRY_ORDER_STATUS_SEQUENCE.indexOf(to);
  return fromIndex >= 0 && toIndex > fromIndex;
}

function isUniqueViolation(err: any) {
  return err?.code === '23505' || err?.driverError?.code === '23505';
}

function maskPhone(phone?: string | null) {
  if (!phone) return phone ?? undefined;
  const digits = String(phone);
  if (digits.length <= 6) return '*'.repeat(digits.length);
  return `${digits.slice(0, 3)}${'*'.repeat(digits.length - 6)}${digits.slice(-3)}`;
}

@Injectable()
export class LaundryService implements OnModuleInit {
  private readonly logger = new Logger(LaundryService.name);

  constructor(
    @InjectRepository(LaundryCategory) private readonly categoryRepo: Repository<LaundryCategory>,
    @InjectRepository(LaundryItem) private readonly itemRepo: Repository<LaundryItem>,
    @InjectRepository(LaundryPrice) private readonly priceRepo: Repository<LaundryPrice>,
    @InjectRepository(LaundryOrder) private readonly orderRepo: Repository<LaundryOrder>,
    @InjectRepository(LaundryOrderLine) private readonly lineRepo: Repository<LaundryOrderLine>,
    @InjectRepository(LaundryStatusLog) private readonly logRepo: Repository<LaundryStatusLog>,
    private readonly ledger: ServiceLedgerService,
  ) {}

  /**
   * Đợt 2a (Q33): giặt nhanh thành tuỳ chọn của order. Giá cũ có `serviceType = 'express'` bị tắt
   * (ghi lý do vào metadata) để khách không chọn được nữa; order cũ giữ nguyên.
   */
  async onModuleInit() {
    try {
      const legacy = await this.priceRepo.find({ where: { serviceType: 'express', enabled: true } });
      for (const price of legacy) {
        await this.priceRepo.update({ id: price.id }, {
          enabled: false,
          metadata: { ...(price.metadata ?? {}), disabledReason: 'express_is_order_option', disabledAt: new Date().toISOString() } as any,
        });
      }
      if (legacy.length) this.logger.log(`Đã tắt ${legacy.length} giá giặt nhanh kiểu cũ (giặt nhanh giờ là tuỳ chọn của order).`);
    } catch (err: any) {
      this.logger.warn(`Không chuyển được giá giặt nhanh cũ: ${err?.message}`);
    }
    try {
      const migrated = await this.migrateLegacyPaymentFlags();
      if (migrated) this.logger.log(`Đã tạo dòng sổ chuyển đổi cho ${migrated} order giặt là cũ (cờ paid/refunded).`);
    } catch (err: any) {
      this.logger.warn(`Không chuyển được thanh toán laundry cũ sang sổ: ${err?.message}`);
    }
  }

  /**
   * Đợt 2b (điểm 5): order cũ chỉ có cờ `paid`/`refunded` thì tạo dòng sổ bằng đúng tổng tiền,
   * ngày ghi = lúc trả (để báo cáo không hụt). Chỉ làm với order chưa có dòng sổ nào, nên chạy lại không trùng.
   */
  async migrateLegacyPaymentFlags(limit = 500) {
    const candidates = await this.orderRepo.createQueryBuilder('order')
      .where('order.paymentStatus IN (:...statuses)', { statuses: ['paid', 'refunded'] })
      .andWhere('order.paidTotal = 0')
      .andWhere(`(order.metadata ->> 'ledgerMigratedAt') IS NULL`)
      .orderBy('order.createdAt', 'ASC')
      .limit(limit)
      .getMany();
    let migrated = 0;
    for (const candidate of candidates) {
      const done = await this.orderRepo.manager.transaction(async manager => {
        const orderRepo = manager.getRepository(LaundryOrder);
        const order = await orderRepo.findOne({ where: { id: candidate.id, hotelId: candidate.hotelId }, lock: { mode: 'pessimistic_write' } });
        if (!order || order.metadata?.ledgerMigratedAt) return false;
        const existing = await this.ledger.listForTarget(order.hotelId, LEDGER_TARGET, order.id, manager);
        const at = new Date().toISOString();
        if (existing.length) {
          order.metadata = { ...(order.metadata ?? {}), ledgerMigratedAt: at };
          await orderRepo.save(order);
          return false;
        }
        const total = Number(order.total ?? 0);
        const paidAt = order.paidAt ?? order.updatedAt ?? order.createdAt;
        const base = {
          hotelId: order.hotelId,
          targetType: LEDGER_TARGET,
          targetId: order.id,
          targetCode: order.orderCode,
          roomNumber: order.roomNumber,
          currency: order.currency,
          actor: 'migration',
          metadata: { migratedFrom: 'payment_status_flag', legacyPaymentStatus: order.paymentStatus, legacyMethod: order.paymentMethod },
        };
        if (total > 0) {
          const method: ServicePaymentMethod = order.paymentMethod && ['cash', 'bank_transfer', 'card', 'qr'].includes(order.paymentMethod) ? order.paymentMethod as ServicePaymentMethod : 'other';
          await this.ledger.record(manager, { ...base, kind: 'payment', amount: total, method, reference: order.paymentReference ? `legacy:${order.paymentReference}` : undefined, createdAt: paidAt, note: 'Chuyển từ cờ thanh toán cũ' });
          if (order.paymentStatus === 'refunded') {
            await this.ledger.record(manager, { ...base, kind: 'refund', amount: -total, method, createdAt: order.updatedAt ?? paidAt, note: 'Chuyển từ cờ thanh toán cũ (đã hoàn)' });
          }
        }
        order.metadata = { ...(order.metadata ?? {}), ledgerMigratedAt: at };
        await this.applyLedgerState(manager, order, { silent: true });
        return true;
      });
      if (done) migrated += 1;
    }
    return migrated;
  }

  listCategories(hotelId: string) {
    return this.categoryRepo.find({ where: { hotelId }, order: { priority: 'ASC', createdAt: 'DESC' } });
  }

  saveCategory(hotelId: string, data: Partial<LaundryCategory>) {
    return this.categoryRepo.save(this.categoryRepo.create({ ...data, hotelId }));
  }

  async updateCategory(hotelId: string, id: string, data: Partial<LaundryCategory>) {
    const category = await this.categoryRepo.findOne({ where: { id, hotelId } });
    if (!category) throw new NotFoundException('LAUNDRY_CATEGORY_NOT_FOUND');
    return this.categoryRepo.save({ ...category, ...data, hotelId });
  }

  async deleteCategory(hotelId: string, id: string) {
    const category = await this.categoryRepo.findOne({ where: { id, hotelId } });
    if (!category) throw new NotFoundException('LAUNDRY_CATEGORY_NOT_FOUND');
    await this.itemRepo.update({ hotelId, categoryId: id }, { categoryId: null });
    await this.categoryRepo.delete({ id, hotelId });
    return { success: true };
  }

  listItems(hotelId: string) {
    return this.itemRepo.find({ where: { hotelId }, order: { createdAt: 'DESC' } });
  }

  saveItem(hotelId: string, data: Partial<LaundryItem>) {
    return this.itemRepo.save(this.itemRepo.create({ ...data, hotelId }));
  }

  async updateItem(hotelId: string, id: string, data: Partial<LaundryItem>) {
    const item = await this.itemRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LAUNDRY_ITEM_NOT_FOUND');
    return this.itemRepo.save({ ...item, ...data, hotelId });
  }

  async deleteItem(hotelId: string, id: string) {
    const item = await this.itemRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LAUNDRY_ITEM_NOT_FOUND');
    const used = await this.lineRepo.count({ where: { hotelId, itemId: id } });
    if (used > 0) {
      return this.itemRepo.save({
        ...item,
        enabled: false,
        available: false,
        metadata: { ...(item.metadata ?? {}), archivedAt: new Date().toISOString(), archivedReason: 'used_in_orders' },
      });
    }
    await this.priceRepo.delete({ hotelId, itemId: id });
    await this.itemRepo.delete({ id, hotelId });
    return { success: true };
  }

  listPrices(hotelId: string) {
    return this.priceRepo.find({ where: { hotelId }, order: { createdAt: 'DESC' } });
  }

  savePrice(hotelId: string, data: Partial<LaundryPrice>) {
    return this.priceRepo.save(this.priceRepo.create({ ...data, hotelId }));
  }

  async updatePrice(hotelId: string, id: string, data: Partial<LaundryPrice>) {
    const price = await this.priceRepo.findOne({ where: { id, hotelId } });
    if (!price) throw new NotFoundException('LAUNDRY_PRICE_NOT_FOUND');
    return this.priceRepo.save({ ...price, ...data, hotelId });
  }

  async deletePrice(hotelId: string, id: string) {
    const price = await this.priceRepo.findOne({ where: { id, hotelId } });
    if (!price) throw new NotFoundException('LAUNDRY_PRICE_NOT_FOUND');
    const used = await this.lineRepo.count({ where: { hotelId, priceId: id } });
    if (used > 0) {
      return this.priceRepo.save({
        ...price,
        enabled: false,
        metadata: { ...(price.metadata ?? {}), archivedAt: new Date().toISOString(), archivedReason: 'used_in_orders' },
      });
    }
    await this.priceRepo.delete({ id, hotelId });
    return { success: true };
  }

  async getCatalog(hotelId: string) {
    const [categories, items, prices] = await Promise.all([
      this.categoryRepo.find({ where: { hotelId, enabled: true }, order: { priority: 'ASC', createdAt: 'DESC' } }),
      this.itemRepo.find({ where: { hotelId, enabled: true, available: true }, order: { createdAt: 'DESC' } }),
      this.priceRepo.find({ where: { hotelId, enabled: true, serviceType: In(LAUNDRY_ORDERABLE_SERVICE_TYPES) }, order: { createdAt: 'DESC' } }),
    ]);
    return { categories, items, prices };
  }

  async createOrder(hotelId: string, data: Partial<LaundryOrder> & { lines?: LaundryOrderLineInput[] }, options: CreateLaundryOrderOptions = {}) {
    const settings = options.settings ?? DEFAULT_LAUNDRY_SETTINGS;
    const timeZone = options.timeZone || 'Asia/Ho_Chi_Minh';
    const now = options.now ?? new Date();
    const express = options.express === true;
    if (express && !settings.express.enabled) throw new BadRequestException('LAUNDRY_EXPRESS_UNAVAILABLE');
    const inputLines = data.lines ?? [];
    if (!inputLines.length) throw new BadRequestException('LAUNDRY_ORDER_EMPTY');
    if (inputLines.length > LAUNDRY_MAX_ORDER_LINES) throw new BadRequestException('LAUNDRY_ORDER_TOO_MANY_LINES');
    const itemIds = Array.from(new Set(inputLines.map(line => line.itemId).filter(Boolean)));
    const [items, prices] = await Promise.all([
      this.itemRepo.findBy({ hotelId, id: In(itemIds) }),
      // Luôn lấy giá theo item của order: `priceId` client gửi phải nằm trong tập này (A3).
      this.priceRepo.findBy({ hotelId, itemId: In(itemIds), enabled: true }),
    ]);
    const itemsById = new Map(items.filter(item => item.enabled && item.available).map(item => [item.id, item]));
    const pricesById = new Map(prices.map(price => [price.id, price]));
    const pricesByItemAndType = new Map(prices.map(price => [`${price.itemId}:${price.serviceType}`, price]));
    const builtLines = inputLines.map(line => {
      const item = itemsById.get(line.itemId);
      if (!item) throw new BadRequestException('LAUNDRY_ITEM_UNAVAILABLE');
      const price = line.priceId ? pricesById.get(line.priceId) : pricesByItemAndType.get(`${line.itemId}:${line.serviceType ?? 'wash'}`);
      if (!price || price.itemId !== item.id) throw new BadRequestException('LAUNDRY_PRICE_NOT_FOUND');
      const quantity = normalizeLaundryQuantity(line.quantity);
      const serviceType = price.serviceType;
      // Giá giặt nhanh kiểu cũ (serviceType = 'express') không còn đặt được (Q33).
      if (!LAUNDRY_ORDERABLE_SERVICE_TYPES.includes(serviceType)) throw new BadRequestException('LAUNDRY_SERVICE_TYPE_INVALID');
      if (line.serviceType && line.serviceType !== serviceType) throw new BadRequestException('LAUNDRY_PRICE_NOT_FOUND');
      const unitPrice = Number(price.price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new BadRequestException('LAUNDRY_PRICE_INVALID');
      // Q31 (đợt 2d): giá theo kg cần số kg (khách ước tính, staff cân lại lúc kiểm đồ).
      const unit = price.unit === 'per_kg' ? 'per_kg' : 'per_item';
      const weightKg = unit === 'per_kg' ? normalizeLaundryWeight(line.weightKg) : null;
      if (unit === 'per_kg' && weightKg === null) throw new BadRequestException('LAUNDRY_WEIGHT_REQUIRED');
      const { amount } = laundryLineAmount({ unit, unitPrice, quantity, weightKg, minWeightKg: price.minWeightKg });
      const lineTotal = roundMoney(amount, price.currency || 'VND');
      return { input: line, item, price, quantity, weightKg, unit, serviceType, unitPrice, lineTotal };
    });
    const currencies = new Set(builtLines.map(line => line.price.currency || 'VND'));
    if (currencies.size > 1) throw new BadRequestException('LAUNDRY_ORDER_MIXED_CURRENCY');
    const currency = builtLines[0].price.currency || 'VND';
    const subtotal = builtLines.reduce((sum, line) => sum + line.lineTotal, 0);
    const expressSurcharge = express ? expressSurchargeAmount(subtotal, settings.express.surchargePercent, currency) : 0;
    // Q36: phí phục vụ + VAT tính bằng bộ tính chung, trên (tiền món + phụ phí giặt nhanh).
    const billingSnapshot = options.billing ?? resolveServiceBilling({}, 'laundry');
    const bill = computeBill({ subtotal: subtotal + expressSurcharge, discountTotal: 0, snapshot: billingSnapshot, currency });
    // Ghi vào phòng chỉ khi số phòng đã xác thực (key/tablet gắn phòng).
    const roomVerified = data.metadata?.roomVerified === true && Boolean(data.roomNumber);
    if (options.paymentPreference === 'room_charge' && !roomVerified) throw new BadRequestException('ROOM_NOT_VERIFIED');
    const pickupStart = options.pickupSlot ? new Date(options.pickupSlot.start) : now;
    const pickupEnd = options.pickupSlot
      ? new Date(options.pickupSlot.end)
      : new Date(now.getTime() + settings.schedule.pickupDueMinutes * 60_000);
    const promisedAt = computePromisedAt({
      settings,
      timeZone,
      pickupStart,
      pickupEnd,
      express,
      serviceTypes: builtLines.map(line => line.serviceType),
    });

    const persist = (orderCode: string) => this.orderRepo.manager.transaction(async manager => {
      const orderRepo = manager.getRepository(LaundryOrder);
      const lineRepo = manager.getRepository(LaundryOrderLine);
      const logRepo = manager.getRepository(LaundryStatusLog);
      const order = await orderRepo.save(orderRepo.create({
        hotelId,
        orderCode,
        status: 'submitted',
        guestName: data.guestName,
        guestPhone: data.guestPhone,
        roomNumber: data.roomNumber,
        pickupTime: options.pickupSlot?.label,
        note: data.note,
        subtotal: subtotal.toFixed(2),
        express,
        expressSurcharge: expressSurcharge.toFixed(2),
        serviceChargeTotal: bill.serviceChargeTotal.toFixed(2),
        vatTotal: bill.vatTotal.toFixed(2),
        roundingTotal: bill.roundingTotal.toFixed(2),
        billingSnapshot,
        total: bill.total.toFixed(2),
        pickupWindowStart: pickupStart,
        pickupWindowEnd: pickupEnd,
        promisedAt,
        currency,
        paymentStatus: 'unpaid',
        metadata: {
          ...(data.metadata ?? {}),
          snapshotVersion: 3,
          paymentPreference: options.paymentPreference ?? 'pay_on_delivery',
          // Q32: mốc so sánh khi kiểm đồ và phạm vi khách đã đồng ý, chụp lúc đặt.
          declaredTotal: bill.total.toFixed(2),
          priceAdjustConsent: {
            accepted: options.acceptPriceAdjust === true,
            percent: settings.priceAdjust.percent,
            amount: settings.priceAdjust.amount,
          },
          expressSurchargePercent: express ? settings.express.surchargePercent : undefined,
          pickupSlotSelected: Boolean(options.pickupSlot),
          itemCount: builtLines.reduce((sum, line) => sum + line.quantity, 0),
          weightKg: builtLines.some(line => line.weightKg !== null)
            ? Math.round(builtLines.reduce((sum, line) => sum + (line.weightKg ?? 0), 0) * 10) / 10
            : undefined,
        },
      }));
      await lineRepo.save(builtLines.map(line => lineRepo.create({
        hotelId,
        orderId: order.id,
        itemId: line.item.id,
        priceId: line.price.id,
        serviceType: line.serviceType,
        itemSnapshot: {
          itemId: line.item.id,
          sku: line.item.sku,
          name: line.item.name,
          categoryId: line.item.categoryId,
          serviceType: line.serviceType,
          priceId: line.price.id,
          unitPrice: line.unitPrice.toFixed(2),
          currency: line.price.currency,
          unit: line.unit,
          minWeightKg: line.unit === 'per_kg' && line.price.minWeightKg ? Number(line.price.minWeightKg) : undefined,
        },
        quantity: line.quantity,
        weightKg: line.weightKg === null ? null : line.weightKg.toFixed(1),
        unitPrice: line.unitPrice.toFixed(2),
        lineTotal: line.lineTotal.toFixed(2),
        note: line.input.note,
      })));
      await logRepo.save(logRepo.create({
        hotelId,
        orderId: order.id,
        fromStatus: 'none',
        toStatus: order.status,
        actor: data.metadata?.actor,
        note: data.note,
      }));
      return order;
    });

    // Mã trùng (rất hiếm) thì sinh mã khác và chạy lại cả transaction.
    for (let attempt = 1; ; attempt += 1) {
      try {
        const order = await persist(generateLaundryOrderCode());
        return this.getOrder(hotelId, order.id);
      } catch (err: any) {
        if (attempt < 3 && isUniqueViolation(err)) continue;
        throw err;
      }
    }
  }

  async getOrder(hotelId: string, id: string) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    const [lines, logs, payments] = await Promise.all([
      this.lineRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'ASC' } }),
      this.logRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'DESC' } }),
      this.ledger.listForTarget(hotelId, LEDGER_TARGET, id),
    ]);
    const balance = summarizeLedger({ total: order.total, cancelled: order.status === 'cancelled', currency: order.currency, rows: payments });
    return { ...order, lines, logs, payments, balance };
  }

  async getOrderByCode(hotelId: string, orderCode: string) {
    let order = await this.orderRepo.findOne({ where: { hotelId, orderCode } });
    // Order cũ lưu mã `LD-XXXX`; nội dung chuyển khoản không có `-`.
    const legacyCode = order ? null : legacyLaundryOrderCode(orderCode);
    if (legacyCode) order = await this.orderRepo.findOne({ where: { hotelId, orderCode: legacyCode } });
    if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    return this.getOrder(hotelId, order.id);
  }

  /**
   * Khách chỉ xem được order khi:
   * - có guest token của đúng order (trả về lúc tạo order), hoặc
   * - gọi bằng key/token gắn cố định với phòng và chính key đó đã tạo order.
   * Không nhận `sessionId` client gửi làm bằng chứng (A5). Không tìm thấy và không có quyền đều trả 404.
   */
  /** Số order khách ngoài chưa kết thúc của một số điện thoại (chống spam QR công khai, Q39). */
  countOpenExternalOrders(hotelId: string, guestPhone: string) {
    return this.orderRepo.createQueryBuilder('order')
      .where('order.hotelId = :hotelId', { hotelId })
      .andWhere('order.guestPhone = :guestPhone', { guestPhone })
      .andWhere(`(order.metadata ->> 'externalGuest') = 'true'`)
      .andWhere('order.status NOT IN (:...terminal)', { terminal: LAUNDRY_TERMINAL_STATUSES })
      .getCount();
  }

  async getGuestOrder(hotelId: string, id: string, actor: LaundryGuestActor = {}) {
    const order = await this.getOrder(hotelId, id);
    if (!canGuestAccessLaundryOrder(order, actor)) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    return { ...order, guestPhone: maskPhone(order.guestPhone), payments: order.payments.map(guestPaymentView) };
  }

  async listRecentOrdersForSource(hotelId: string, query: { sourceApiKeyId?: string; sessionId?: string; endedSinceDays?: number } = {}) {
    const endedSince = new Date(Date.now() - Math.max(1, Number(query.endedSinceDays ?? 2)) * 24 * 60 * 60 * 1000);
    // Không có nguồn để lọc thì không trả gì (tránh trả mọi order của khách sạn).
    if (!query.sourceApiKeyId && !query.sessionId) return [];
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    qb.andWhere(`((order.metadata ->> 'sourceApiKeyId') = :sourceApiKeyId OR (order.metadata ->> 'sessionId') = :sessionId)`, {
      sourceApiKeyId: query.sourceApiKeyId ?? '',
      sessionId: query.sessionId ?? '',
    });
    qb.andWhere('(order.status NOT IN (:...endedStatuses) OR order.updatedAt >= :endedSince)', {
      endedStatuses: ['completed', 'cancelled'],
      endedSince,
    });
    const orders = await qb.orderBy('order.updatedAt', 'DESC').limit(80).getMany();
    const orderIds = orders.map(order => order.id);
    const lines = orderIds.length
      ? await this.lineRepo.find({ where: { hotelId, orderId: In(orderIds) }, order: { createdAt: 'ASC' } })
      : [];
    const linesByOrderId = new Map<string, LaundryOrderLine[]>();
    for (const line of lines) {
      linesByOrderId.set(line.orderId, [...(linesByOrderId.get(line.orderId) ?? []), line]);
    }
    return orders.map(order => ({ ...order, lines: linesByOrderId.get(order.id) ?? [] }));
  }

  async cancelGuestOrder(hotelId: string, id: string, actor: LaundryGuestActor & { reason?: string } = {}) {
    const order = await this.getGuestOrder(hotelId, id, actor);
    if (order.status !== 'submitted') throw new BadRequestException('LAUNDRY_ORDER_CANNOT_CANCEL');
    // Kiểm lại trong transaction có khoá dòng: staff có thể vừa nhận order.
    const result = await this.transitionOrderStatus(hotelId, id, 'cancelled', { note: actor.reason, actor: 'guest', onlyFrom: ['submitted'] });
    return result.order;
  }

  /** `from`/`to` dạng `YYYY-MM-DD` hiểu theo ngày của khách sạn (C5). */
  listOrders(hotelId: string, query: { status?: LaundryOrderStatus; from?: string; to?: string; timeZone?: string } = {}) {
    const range = zonedRange(query.from, query.to, query.timeZone || DEFAULT_BILLING_TIMEZONE);
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('order.status = :status', { status: query.status });
    if (range.from) qb.andWhere('order.createdAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('order.createdAt <= :to', { to: range.to });
    return qb.orderBy('order.createdAt', 'DESC').getMany();
  }

  async listBills(hotelId: string, query: { paymentStatus?: LaundryPaymentStatus; from?: string; to?: string; timeZone?: string } = {}) {
    const range = zonedRange(query.from, query.to, query.timeZone || DEFAULT_BILLING_TIMEZONE);
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    if (query.paymentStatus) qb.andWhere('order.paymentStatus = :paymentStatus', { paymentStatus: query.paymentStatus });
    if (range.from) qb.andWhere('order.createdAt >= :from', { from: range.from });
    if (range.to) qb.andWhere('order.createdAt <= :to', { to: range.to });
    return qb.orderBy('order.createdAt', 'DESC').getMany();
  }

  // ─── Thu tiền qua sổ giao dịch (đợt 2b) ────────────────────────────────────

  /** Khoá dòng order, đọc sổ của order trong cùng transaction. */
  /** Dùng chung với bước kiểm đồ/sự cố (`LaundryInspectionService`). */
  withLockedOrder<T>(hotelId: string, id: string, fn: (manager: EntityManager, order: LaundryOrder, rows: ServicePayment[]) => Promise<T>) {
    return this.orderRepo.manager.transaction(async manager => {
      const order = await manager.getRepository(LaundryOrder).findOne({ where: { id, hotelId }, lock: { mode: 'pessimistic_write' } });
      if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
      const rows = await this.ledger.listForTarget(hotelId, LEDGER_TARGET, id, manager);
      return fn(manager, order, rows);
    });
  }

  summarize(order: LaundryOrder, rows: Array<Pick<ServicePayment, 'kind' | 'amount'>>): LedgerSummary {
    return summarizeLedger({ total: order.total, cancelled: order.status === 'cancelled', currency: order.currency, rows });
  }

  /** Tính lại số dư từ sổ, lưu vào order và ghi log khi trạng thái thanh toán đổi. */
  async applyLedgerState(manager: EntityManager, order: LaundryOrder, options: { actor?: string; note?: string; last?: ServicePayment; silent?: boolean } = {}) {
    const rows = await this.ledger.listForTarget(order.hotelId, LEDGER_TARGET, order.id, manager);
    const summary = this.summarize(order, rows);
    const previous = order.paymentStatus ?? 'unpaid';
    order.paymentStatus = summary.status;
    order.paidTotal = summary.paidTotal.toFixed(2);
    order.roomChargeOpen = summary.roomChargeOpen.toFixed(2);
    order.adjustmentTotal = summary.adjustmentTotal.toFixed(2);
    if (summary.status === 'paid' || summary.status === 'room_charged') order.paidAt = order.paidAt ?? options.last?.createdAt ?? new Date();
    else if (['unpaid', 'refunded', 'voided'].includes(summary.status)) order.paidAt = null as any;
    if (options.last) {
      order.paymentMethod = options.last.method === 'room' ? 'room' : options.last.method;
      order.paymentReference = options.last.reference ?? order.paymentReference;
    }
    await manager.getRepository(LaundryOrder).save(order);
    if (!options.silent && previous !== summary.status) {
      await manager.getRepository(LaundryStatusLog).save(manager.getRepository(LaundryStatusLog).create({
        hotelId: order.hotelId,
        orderId: order.id,
        fromStatus: `payment.${previous}`,
        toStatus: `payment.${summary.status}`,
        actor: options.actor,
        note: options.note,
        metadata: { paymentId: options.last?.id, kind: options.last?.kind, amount: options.last?.amount, method: options.last?.method },
      }));
    }
    return { summary, previousPaymentStatus: previous };
  }

  rowBase(order: LaundryOrder) {
    return { hotelId: order.hotelId, targetType: LEDGER_TARGET, targetId: order.id, targetCode: order.orderCode, roomNumber: order.roomNumber, currency: order.currency };
  }

  async getPaymentSummary(hotelId: string, id: string) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    const rows = await this.ledger.listForTarget(hotelId, LEDGER_TARGET, id);
    return this.summarize(order, rows);
  }

  findPaymentByQrReference(hotelId: string, reference: string) {
    return this.ledger.findQrReference(hotelId, reference);
  }

  /**
   * Ghi một khoản thu đúng số thực nhận (Q28): thiếu → `partial`, thừa → hiện tiền thừa.
   * Mã giao dịch QR trùng trả `duplicate`.
   */
  async recordPayment(hotelId: string, id: string, input: RecordLaundryPaymentInput) {
    const reference = input.reference?.trim() || undefined;
    try {
      const result = await this.withLockedOrder(hotelId, id, async (manager, order, rows) => {
        if (input.method === 'qr' && reference) {
          const existing = await this.ledger.findQrReference(hotelId, reference, manager);
          if (existing) return { status: 'duplicate' as const, paymentId: existing.id };
        }
        if (order.status === 'cancelled' && !input.allowCancelled) throw new BadRequestException('LAUNDRY_ORDER_CANCELLED');
        if ((input.method as string) === 'room') throw new BadRequestException('PAYMENT_METHOD_INVALID');
        const before = this.summarize(order, rows);
        const amount = roundMoney(Number(input.amount ?? before.remaining), order.currency);
        if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
        if (input.rejectOverBalance && amount > before.remaining + 0.005) throw new BadRequestException('PAYMENT_EXCEEDS_BALANCE');
        const payment = await this.ledger.record(manager, {
          ...this.rowBase(order),
          kind: 'payment',
          amount,
          method: input.method,
          reference,
          note: input.note,
          actor: input.actor,
          metadata: input.metadata,
        });
        const shortfall = roundMoney(before.remaining - amount, order.currency);
        const writeOffLimit = Math.max(0, Number(input.writeOffShortfallUpTo ?? 0));
        let writtenOff = 0;
        if (order.status !== 'cancelled' && shortfall > 0 && writeOffLimit > 0 && shortfall <= writeOffLimit + 0.005) {
          writtenOff = shortfall;
          await this.ledger.record(manager, {
            ...this.rowBase(order),
            kind: 'adjustment',
            amount: shortfall,
            method: 'other',
            note: 'Bỏ qua phần thiếu trong ngưỡng tolerance',
            actor: input.actor,
            metadata: { reason: 'tolerance_write_off', paymentId: payment.id },
          });
        }
        const { summary } = await this.applyLedgerState(manager, order, { actor: input.actor, note: input.note, last: payment });
        return { status: 'recorded' as const, paymentId: payment.id, remainingBefore: before.remaining, writtenOff, summary };
      });
      return result;
    } catch (error: any) {
      // Hai request ghi cùng một giao dịch QR đồng thời: unique index chặn bản thứ hai.
      if (isUniqueViolation(error) && input.method === 'qr') return { status: 'duplicate' as const };
      throw error;
    }
  }

  /** Bỏ phần còn thiếu (staff chấp nhận khách trả thiếu): ghi dòng điều chỉnh, bắt buộc lý do. */
  async writeOffShortfall(hotelId: string, id: string, input: { amount?: number; reason?: string; actor?: string; approvalLimit?: ApprovalLimit; metadata?: Record<string, any> }) {
    const reason = requireReason(input.reason);
    await this.withLockedOrder(hotelId, id, async (manager, order, rows) => {
      const before = this.summarize(order, rows);
      const amount = roundMoney(Math.min(before.remaining, Number(input.amount ?? before.remaining)), order.currency);
      if (!(amount > 0)) throw new BadRequestException('NOTHING_TO_WRITE_OFF');
      assertWithinApproval(amount, input.approvalLimit);
      const row = await this.ledger.record(manager, {
        ...this.rowBase(order), kind: 'adjustment', amount, method: 'other', note: reason, actor: input.actor,
        metadata: { reason: 'shortfall_accepted', ...(input.metadata ?? {}) },
      });
      await this.applyLedgerState(manager, order, { actor: input.actor, note: reason, last: row });
    });
    return this.getOrder(hotelId, id);
  }

  /**
   * Hoàn tiền (ghi dòng âm, không sửa dòng cũ). Hệ thống chỉ ghi nhận: lễ tân hoàn ngoài hệ thống.
   * - `voidPaymentId`: huỷ đúng một khoản thu nhập nhầm (mỗi khoản chỉ huỷ một lần);
   * - không có: hoàn `amount` (mặc định toàn bộ tiền đã thu), không quá số đã thu.
   */
  async refundPayment(hotelId: string, id: string, input: { amount?: string | number; voidPaymentId?: string; method?: ServicePaymentMethod; reason?: string; actor?: string; approvalLimit?: ApprovalLimit }) {
    const reason = requireReason(input.reason);
    await this.withLockedOrder(hotelId, id, async (manager, order, rows) => {
      const before = this.summarize(order, rows);
      let amount: number;
      let method: ServicePaymentMethod = input.method ?? 'cash';
      let original: ServicePayment | undefined;
      if (input.voidPaymentId) {
        original = rows.find(row => row.id === input.voidPaymentId);
        if (!original || !['payment', 'room_settlement'].includes(original.kind)) throw new NotFoundException('LAUNDRY_PAYMENT_NOT_FOUND');
        if (original.metadata?.voidedByPaymentId) throw new BadRequestException('LAUNDRY_PAYMENT_ALREADY_VOIDED');
        amount = Number(original.amount);
        method = original.method;
      } else {
        amount = roundMoney(Number(input.amount ?? before.paidTotal), order.currency);
      }
      if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
      if (method === 'room') throw new BadRequestException('PAYMENT_METHOD_INVALID');
      if (amount > before.paidTotal + 0.005) throw new BadRequestException('REFUND_EXCEEDS_PAID');
      assertWithinApproval(amount, input.approvalLimit);
      const refund = await this.ledger.record(manager, {
        ...this.rowBase(order),
        kind: 'refund',
        amount: -amount,
        method,
        reference: original ? `void:${original.id}` : undefined,
        note: reason,
        actor: input.actor,
        metadata: { reason, voidOfPaymentId: original?.id },
      });
      if (original) await this.ledger.markMetadata(manager, original, { voidedByPaymentId: refund.id });
      await this.applyLedgerState(manager, order, { actor: input.actor, note: reason, last: refund });
    });
    return this.getOrder(hotelId, id);
  }

  /**
   * Ghi số còn thiếu vào phòng, thu lúc checkout (Q35).
   * Chỉ khi phòng đã xác thực (key gắn phòng) hoặc staff xác nhận khách ở phòng này; không vượt hạn mức phòng.
   */
  async chargeToRoom(hotelId: string, id: string, input: { policy: HotelBillingPolicy; verifyRoom?: boolean; note?: string; actor?: string }) {
    if (!input.policy.roomCharge.enabled) throw new BadRequestException('ROOM_CHARGE_DISABLED');
    await this.withLockedOrder(hotelId, id, async (manager, order, rows) => {
      if (order.status === 'cancelled') throw new BadRequestException('LAUNDRY_ORDER_CANCELLED');
      if (!order.roomNumber) throw new BadRequestException('ROOM_CHARGE_NO_ROOM');
      const verified = order.metadata?.roomVerified === true;
      if (!verified && !input.verifyRoom) throw new BadRequestException('ROOM_NOT_VERIFIED');
      const before = this.summarize(order, rows);
      const amount = before.remaining;
      if (!(amount > 0)) throw new BadRequestException('NOTHING_TO_CHARGE');
      const limit = input.policy.roomCharge.limitPerRoom;
      if (limit > 0) {
        const open = await this.ledger.openRoomChargeTotal(hotelId, order.roomNumber, manager);
        if (open + amount > limit + 0.005) throw new BadRequestException('ROOM_CHARGE_LIMIT_EXCEEDED');
      }
      if (!verified) {
        order.metadata = { ...(order.metadata ?? {}), roomVerified: true, roomVerifiedBy: input.actor, roomVerifiedAt: new Date().toISOString() };
      }
      const row = await this.ledger.record(manager, {
        ...this.rowBase(order), kind: 'room_charge', amount, method: 'room', note: input.note, actor: input.actor,
        metadata: { roomVerifiedBy: verified ? 'source_key' : input.actor },
      });
      await this.applyLedgerState(manager, order, { actor: input.actor, note: input.note, last: row });
    });
    return this.getOrder(hotelId, id);
  }

  /** Huỷ khoản ghi phòng còn mở (bắt buộc lý do). */
  async voidRoomCharge(hotelId: string, id: string, input: { reason?: string; actor?: string; approvalLimit?: ApprovalLimit }) {
    const reason = requireReason(input.reason);
    await this.withLockedOrder(hotelId, id, async (manager, order, rows) => {
      const open = this.summarize(order, rows).roomChargeOpen;
      if (!(open > 0)) throw new BadRequestException('NO_OPEN_ROOM_CHARGE');
      assertWithinApproval(open, input.approvalLimit);
      const row = await this.ledger.record(manager, { ...this.rowBase(order), kind: 'room_charge_void', amount: -open, method: 'room', note: reason, actor: input.actor, metadata: { reason } });
      await this.applyLedgerState(manager, order, { actor: input.actor, note: reason, last: row });
    });
    return this.getOrder(hotelId, id);
  }

  /** Lễ tân thu khoản ghi phòng còn mở của order (lúc checkout). */
  async settleRoomCharge(hotelId: string, id: string, input: { method: ServicePaymentMethod; reference?: string; note?: string; actor?: string }) {
    if (input.method === 'room') throw new BadRequestException('PAYMENT_METHOD_INVALID');
    return this.withLockedOrder(hotelId, id, async (manager, order, rows) => {
      const open = this.summarize(order, rows).roomChargeOpen;
      if (!(open > 0)) return { settled: 0, orderId: id };
      const row = await this.ledger.record(manager, {
        ...this.rowBase(order),
        roomNumber: rows.find(r => r.kind === 'room_charge')?.roomNumber ?? order.roomNumber,
        kind: 'room_settlement', amount: open, method: input.method, reference: input.reference?.trim() || undefined, note: input.note, actor: input.actor,
      });
      await this.applyLedgerState(manager, order, { actor: input.actor, note: input.note, last: row });
      return { settled: open, orderId: id };
    });
  }

  async listStaffOrdersInbox(hotelId: string, query: { statusGroup?: 'active' | 'ended' | 'all'; limit?: number } = {}) {
    const statusGroup = query.statusGroup ?? 'active';
    const activeStatuses: LaundryOrderStatus[] = ['submitted', 'accepted', 'awaiting_guest', 'inspected', 'processing', 'ready', 'delivered'];
    const endedStatuses: LaundryOrderStatus[] = ['completed', 'cancelled'];
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    if (statusGroup === 'active') qb.andWhere('order.status IN (:...statuses)', { statuses: activeStatuses });
    if (statusGroup === 'ended') qb.andWhere('order.status IN (:...statuses)', { statuses: endedStatuses });
    const orders = await qb.orderBy('order.createdAt', 'DESC').limit(Math.min(100, Math.max(1, Number(query.limit ?? 50)))).getMany();
    const orderIds = orders.map(order => order.id);
    const lines = orderIds.length
      ? await this.lineRepo.find({ where: { hotelId, orderId: In(orderIds) }, order: { createdAt: 'ASC' } })
      : [];
    const linesByOrderId = new Map<string, LaundryOrderLine[]>();
    for (const line of lines) {
      linesByOrderId.set(line.orderId, [...(linesByOrderId.get(line.orderId) ?? []), line]);
    }
    return orders.map(order => ({
      ...order,
      lines: linesByOrderId.get(order.id) ?? [],
      statusGroup: endedStatuses.includes(order.status) ? 'ended' : 'active',
    }));
  }

  /**
   * Báo cáo (C5, đợt 2b):
   * - số order, trạng thái, món, VAT/phí phục vụ: theo order tạo trong khoảng;
   * - tiền: đọc từ sổ theo ngày ghi (thu, hoàn, điều chỉnh, ghi phòng), giờ khách sạn;
   * - còn phải thu: số còn thiếu của order (chưa huỷ) tạo trong khoảng; đang ghi phòng: toàn khách sạn hiện tại.
   */
  async getReport(hotelId: string, from?: string, to?: string, timeZone?: string) {
    const tz = timeZone || DEFAULT_BILLING_TIMEZONE;
    const range = zonedRange(from, to, tz);
    const [orders, ledgerRows, openRoomCharges] = await Promise.all([
      this.listOrders(hotelId, { from, to, timeZone: tz }),
      this.ledger.listInRange(hotelId, { targetType: LEDGER_TARGET, from: range.from, to: range.to }),
      this.ledger.listOpenRoomCharges(hotelId),
    ]);
    const orderIds = orders.map(order => order.id);
    const lines = orderIds.length
      ? await this.lineRepo.find({ where: { hotelId, orderId: In(orderIds) } })
      : [];
    const byStatus = orders.reduce<Record<string, number>>((acc, order) => {
      acc[order.status] = (acc[order.status] ?? 0) + 1;
      return acc;
    }, {});
    const byPaymentStatus = orders.reduce<Record<string, number>>((acc, order) => {
      const status = order.paymentStatus ?? 'unpaid';
      acc[status] = (acc[status] ?? 0) + 1;
      return acc;
    }, {});
    const itemSalesMap = new Map<string, { itemId: string; name: any; quantity: number; weightKg: number; revenue: number }>();
    for (const line of lines) {
      const key = line.itemId;
      const current = itemSalesMap.get(key) ?? {
        itemId: line.itemId,
        name: line.itemSnapshot?.name,
        quantity: 0,
        weightKg: 0,
        revenue: 0,
      };
      current.quantity += Number(line.quantity ?? 0);
      current.weightKg = Math.round((current.weightKg + Number(line.weightKg ?? 0)) * 10) / 10;
      current.revenue += Number(line.lineTotal ?? 0);
      itemSalesMap.set(key, current);
    }
    const active = orders.filter(order => order.status !== 'cancelled');
    const money = summarizeLedgerRows(ledgerRows);
    const sum = (list: LaundryOrder[], pick: (order: LaundryOrder) => number) => roundMoney(list.reduce((acc, order) => acc + pick(order), 0));
    return {
      timeZone: tz,
      totalOrders: orders.length,
      /** Tiền thật thu trong khoảng, trừ hoàn (từ sổ). */
      totalRevenue: money.netCollected,
      money,
      orderValue: sum(active, order => Number(order.total ?? 0)),
      vatTotal: sum(active, order => Number(order.vatTotal ?? 0)),
      serviceChargeTotal: sum(active, order => Number(order.serviceChargeTotal ?? 0)),
      unpaidAmount: sum(active, order => Math.max(0, Number(order.total ?? 0) - Number(order.paidTotal ?? 0) - Number(order.roomChargeOpen ?? 0) - Number(order.adjustmentTotal ?? 0))),
      refundDueAmount: sum(orders.filter(order => order.paymentStatus === 'refund_due'), order => Number(order.paidTotal ?? 0) + Number(order.roomChargeOpen ?? 0)),
      roomChargeOpen: roundMoney(openRoomCharges.filter(row => row.targetType === LEDGER_TARGET).reduce((acc, row) => acc + row.amount, 0)),
      byStatus,
      byPaymentStatus,
      itemSales: Array.from(itemSalesMap.values()).sort((a, b) => b.quantity - a.quantity),
    };
  }

  /**
   * Đổi trạng thái theo luật chỉ đi tiến (B2), chạy trong transaction có khoá dòng.
   * - Huỷ được từ trạng thái chưa kết thúc; order đã thu tiền phải hoàn trước (`LAUNDRY_ORDER_HAS_PAYMENT`).
   * - `onlyFrom`: giới hạn trạng thái xuất phát (khách chỉ huỷ được order mới gửi).
   * - Gửi lại đúng trạng thái hiện tại: không đổi trạng thái (`changed: false`), chỉ lưu ghi chú nếu có.
   */
  async transitionOrderStatus(
    hotelId: string,
    id: string,
    status: LaundryOrderStatus,
    input: { note?: string; actor?: string; metadataPatch?: Record<string, any>; onlyFrom?: LaundryOrderStatus[] } = {},
  ) {
    const result = await this.orderRepo.manager.transaction(async manager => {
      const orderRepo = manager.getRepository(LaundryOrder);
      const logRepo = manager.getRepository(LaundryStatusLog);
      const order = await orderRepo.findOne({ where: { id, hotelId }, lock: { mode: 'pessimistic_write' } });
      if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
      const previous = order.status;
      if (previous === status) {
        // Giữ nguyên trạng thái nhưng có ghi chú (ví dụ báo cáo nhanh "thiếu 1 áo"): chỉ ghi vào timeline.
        if (input.note || input.metadataPatch) {
          order.metadata = { ...(order.metadata ?? {}), ...(input.metadataPatch ?? {}), lastStatusNote: input.note ?? order.metadata?.lastStatusNote };
          await orderRepo.save(order);
          if (input.note) await logRepo.save(logRepo.create({ hotelId, orderId: id, fromStatus: previous, toStatus: status, actor: input.actor, note: input.note }));
        }
        return { changed: false, previousStatus: previous };
      }
      if (input.onlyFrom && !input.onlyFrom.includes(previous)) throw new BadRequestException('LAUNDRY_ORDER_CANNOT_CANCEL');
      if (!canTransitionLaundryStatus(previous, status)) throw new BadRequestException('LAUNDRY_STATUS_TRANSITION_INVALID');
      // Còn tiền của khách hoặc khoản ghi phòng: phải hoàn/huỷ ghi phòng trước (đợt 2b, đọc từ sổ).
      if (status === 'cancelled') {
        const rows = await this.ledger.listForTarget(hotelId, LEDGER_TARGET, id, manager);
        if (ledgerHasMoney(this.summarize(order, rows))) throw new BadRequestException('LAUNDRY_ORDER_HAS_PAYMENT');
      }
      order.status = status;
      order.metadata = {
        ...(order.metadata ?? {}),
        ...(input.metadataPatch ?? {}),
        lastStatusNote: input.note,
        lastStatusActor: input.actor,
        lastStatusAt: new Date().toISOString(),
        [`${status}At`]: new Date().toISOString(),
      };
      await orderRepo.save(order);
      await logRepo.save(logRepo.create({ hotelId, orderId: id, fromStatus: previous, toStatus: status, actor: input.actor, note: input.note }));
      // Huỷ đơn chưa thu → `voided`.
      if (status === 'cancelled') await this.applyLedgerState(manager, order, { actor: input.actor, silent: true });
      return { changed: true, previousStatus: previous };
    });
    return { ...result, order: await this.getOrder(hotelId, id) };
  }

  /** Giữ chữ ký cũ cho các chỗ gọi chỉ cần order sau khi đổi. */
  async updateOrderStatus(hotelId: string, id: string, status: LaundryOrderStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    const { order } = await this.transitionOrderStatus(hotelId, id, status, { note, actor, metadataPatch });
    return order;
  }

  // ─── Cảnh báo trễ (B8) ──────────────────────────────────────────────────────

  /** Order chưa lấy đồ khi đã hết khung giờ lấy, chưa cảnh báo. */
  listPickupOverdueOrders(now: Date, limit = 100) {
    return this.orderRepo.createQueryBuilder('order')
      .where('order.status IN (:...statuses)', { statuses: ['submitted', 'accepted'] })
      .andWhere('order.pickupWindowEnd IS NOT NULL AND order.pickupWindowEnd < :now', { now })
      .andWhere("(order.metadata ->> 'pickupOverdueWarnedAt') IS NULL")
      .orderBy('order.pickupWindowEnd', 'ASC')
      .limit(limit)
      .getMany();
  }

  /** Order quá hạn trả mà chưa trả đồ, chưa cảnh báo. */
  listDeliveryOverdueOrders(now: Date, limit = 100) {
    return this.orderRepo.createQueryBuilder('order')
      .where('order.status IN (:...statuses)', { statuses: ['submitted', 'accepted', 'awaiting_guest', 'inspected', 'processing', 'ready'] })
      .andWhere('order.promisedAt IS NOT NULL AND order.promisedAt < :now', { now })
      .andWhere("(order.metadata ->> 'deliveryOverdueWarnedAt') IS NULL")
      .orderBy('order.promisedAt', 'ASC')
      .limit(limit)
      .getMany();
  }

  orderQuery() {
    return this.orderRepo.createQueryBuilder('order');
  }

  /** Cập nhật vài cột mà không đổi `updatedAt` (cờ đã cảnh báo…). */
  async patchOrderQuietly(order: LaundryOrder, patch: Partial<LaundryOrder>) {
    await this.orderRepo.update({ id: order.id, hotelId: order.hotelId }, { ...patch, updatedAt: order.updatedAt } as any);
  }

  /** Đánh dấu đã cảnh báo, không đổi `updatedAt` (để không đẩy order lên đầu danh sách). */
  async markOrderWarned(order: LaundryOrder, key: 'pickupOverdueWarnedAt' | 'deliveryOverdueWarnedAt', at: Date) {
    await this.orderRepo.update(
      { id: order.id, hotelId: order.hotelId },
      { metadata: { ...(order.metadata ?? {}), [key]: at.toISOString() } as any, updatedAt: order.updatedAt },
    );
  }
}
