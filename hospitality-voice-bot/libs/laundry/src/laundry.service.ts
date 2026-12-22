import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  LAUNDRY_ORDER_STATUS_SEQUENCE,
  LAUNDRY_ORDERABLE_SERVICE_TYPES,
  LAUNDRY_TERMINAL_STATUSES,
  LaundryCategory,
  LaundryItem,
  LaundryOrder,
  LaundryPaymentMethod,
  LaundryPaymentStatus,
  LaundryOrderLine,
  LaundryOrderStatus,
  LaundryPrice,
  LaundryServiceType,
  LaundryStatusLog,
} from './entities/laundry.entity';
import {
  generateLaundryOrderCode,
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

type LaundryOrderLineInput = { itemId: string; priceId?: string; serviceType?: LaundryServiceType; quantity?: number; note?: string };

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
  timeZone?: string;
  now?: Date;
};

/** Chỉ đi tiến (được nhảy bước); huỷ được từ trạng thái chưa kết thúc. */
export function canTransitionLaundryStatus(from: LaundryOrderStatus, to: LaundryOrderStatus) {
  if (LAUNDRY_TERMINAL_STATUSES.includes(from)) return false;
  if (to === 'cancelled') return true;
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
      const lineTotal = quantity * unitPrice;
      return { input: line, item, price, quantity, serviceType, unitPrice, lineTotal };
    });
    const currencies = new Set(builtLines.map(line => line.price.currency || 'VND'));
    if (currencies.size > 1) throw new BadRequestException('LAUNDRY_ORDER_MIXED_CURRENCY');
    const currency = builtLines[0].price.currency || 'VND';
    const subtotal = builtLines.reduce((sum, line) => sum + line.lineTotal, 0);
    const expressSurcharge = express ? expressSurchargeAmount(subtotal, settings.express.surchargePercent, currency) : 0;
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
        total: (subtotal + expressSurcharge).toFixed(2),
        pickupWindowStart: pickupStart,
        pickupWindowEnd: pickupEnd,
        promisedAt,
        currency,
        paymentStatus: 'unpaid',
        metadata: {
          ...(data.metadata ?? {}),
          snapshotVersion: 2,
          expressSurchargePercent: express ? settings.express.surchargePercent : undefined,
          pickupSlotSelected: Boolean(options.pickupSlot),
          itemCount: builtLines.reduce((sum, line) => sum + line.quantity, 0),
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
        },
        quantity: line.quantity,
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
    const [lines, logs] = await Promise.all([
      this.lineRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'ASC' } }),
      this.logRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'DESC' } }),
    ]);
    return { ...order, lines, logs };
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
  async getGuestOrder(hotelId: string, id: string, actor: LaundryGuestActor = {}) {
    const order = await this.getOrder(hotelId, id);
    if (!canGuestAccessLaundryOrder(order, actor)) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    return { ...order, guestPhone: maskPhone(order.guestPhone) };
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

  listOrders(hotelId: string, query: { status?: LaundryOrderStatus; from?: string; to?: string } = {}) {
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('order.status = :status', { status: query.status });
    if (query.from) qb.andWhere('order.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('order.createdAt <= :to', { to: new Date(query.to) });
    return qb.orderBy('order.createdAt', 'DESC').getMany();
  }

  async listBills(hotelId: string, query: { paymentStatus?: LaundryPaymentStatus; from?: string; to?: string } = {}) {
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    if (query.paymentStatus) qb.andWhere('order.paymentStatus = :paymentStatus', { paymentStatus: query.paymentStatus });
    if (query.from) qb.andWhere('order.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('order.createdAt <= :to', { to: new Date(query.to) });
    return qb.orderBy('order.createdAt', 'DESC').getMany();
  }

  async updatePaymentStatus(
    hotelId: string,
    id: string,
    paymentStatus: LaundryPaymentStatus,
    data: { method?: LaundryPaymentMethod; reference?: string; note?: string } = {},
    actor?: string,
  ) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    const previous = order.paymentStatus ?? 'unpaid';
    order.paymentStatus = paymentStatus;
    order.paymentMethod = data.method ?? order.paymentMethod;
    order.paymentReference = data.reference ?? order.paymentReference;
    order.paidAt = paymentStatus === 'paid' ? new Date() : order.paidAt;
    order.metadata = {
      ...(order.metadata ?? {}),
      lastPaymentStatus: paymentStatus,
      lastPaymentStatusAt: new Date().toISOString(),
      lastPaymentStatusActor: actor,
      lastPaymentStatusNote: data.note,
    };
    const saved = await this.orderRepo.save(order);
    await this.logRepo.save(this.logRepo.create({
      hotelId,
      orderId: id,
      fromStatus: `payment.${previous}`,
      toStatus: `payment.${paymentStatus}`,
      actor,
      note: data.note,
      metadata: { paymentMethod: data.method, paymentReference: data.reference },
    }));
    return this.getOrder(hotelId, saved.id);
  }

  async listStaffOrdersInbox(hotelId: string, query: { statusGroup?: 'active' | 'ended' | 'all'; limit?: number } = {}) {
    const statusGroup = query.statusGroup ?? 'active';
    const activeStatuses: LaundryOrderStatus[] = ['submitted', 'accepted', 'inspected', 'processing', 'ready', 'delivered'];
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

  async getReport(hotelId: string, from?: string, to?: string) {
    const orders = await this.listOrders(hotelId, { from, to });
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
    const totalRevenue = orders
      .filter(order => order.paymentStatus === 'paid' && !['cancelled'].includes(order.status))
      .reduce((sum, order) => sum + Number(order.total ?? 0), 0);
    const itemSalesMap = new Map<string, { itemId: string; name: any; quantity: number; revenue: number }>();
    for (const line of lines) {
      const key = line.itemId;
      const current = itemSalesMap.get(key) ?? {
        itemId: line.itemId,
        name: line.itemSnapshot?.name,
        quantity: 0,
        revenue: 0,
      };
      current.quantity += Number(line.quantity ?? 0);
      current.revenue += Number(line.lineTotal ?? 0);
      itemSalesMap.set(key, current);
    }
    return {
      totalOrders: orders.length,
      totalRevenue,
      unpaidAmount: orders
        .filter(order => order.paymentStatus !== 'paid' && !['cancelled'].includes(order.status))
        .reduce((sum, order) => sum + Number(order.total ?? 0), 0),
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
      if (status === 'cancelled' && order.paymentStatus === 'paid') throw new BadRequestException('LAUNDRY_ORDER_HAS_PAYMENT');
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
      .where('order.status IN (:...statuses)', { statuses: ['submitted', 'accepted', 'inspected', 'processing', 'ready'] })
      .andWhere('order.promisedAt IS NOT NULL AND order.promisedAt < :now', { now })
      .andWhere("(order.metadata ->> 'deliveryOverdueWarnedAt') IS NULL")
      .orderBy('order.promisedAt', 'ASC')
      .limit(limit)
      .getMany();
  }

  /** Đánh dấu đã cảnh báo, không đổi `updatedAt` (để không đẩy order lên đầu danh sách). */
  async markOrderWarned(order: LaundryOrder, key: 'pickupOverdueWarnedAt' | 'deliveryOverdueWarnedAt', at: Date) {
    await this.orderRepo.update(
      { id: order.id, hotelId: order.hotelId },
      { metadata: { ...(order.metadata ?? {}), [key]: at.toISOString() } as any, updatedAt: order.updatedAt },
    );
  }
}
