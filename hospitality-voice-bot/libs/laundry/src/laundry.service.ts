import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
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

type LaundryOrderLineInput = { itemId: string; priceId?: string; serviceType?: LaundryServiceType; quantity?: number; note?: string };

@Injectable()
export class LaundryService {
  constructor(
    @InjectRepository(LaundryCategory) private readonly categoryRepo: Repository<LaundryCategory>,
    @InjectRepository(LaundryItem) private readonly itemRepo: Repository<LaundryItem>,
    @InjectRepository(LaundryPrice) private readonly priceRepo: Repository<LaundryPrice>,
    @InjectRepository(LaundryOrder) private readonly orderRepo: Repository<LaundryOrder>,
    @InjectRepository(LaundryOrderLine) private readonly lineRepo: Repository<LaundryOrderLine>,
    @InjectRepository(LaundryStatusLog) private readonly logRepo: Repository<LaundryStatusLog>,
  ) {}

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
      this.priceRepo.find({ where: { hotelId, enabled: true }, order: { createdAt: 'DESC' } }),
    ]);
    return { categories, items, prices };
  }

  async createOrder(hotelId: string, data: Partial<LaundryOrder> & { lines?: LaundryOrderLineInput[] }) {
    const inputLines = data.lines ?? [];
    if (!inputLines.length) throw new BadRequestException('LAUNDRY_ORDER_EMPTY');
    const itemIds = Array.from(new Set(inputLines.map(line => line.itemId).filter(Boolean)));
    const priceIds = Array.from(new Set(inputLines.map(line => line.priceId).filter(Boolean))) as string[];
    const [items, prices] = await Promise.all([
      this.itemRepo.findBy({ hotelId, id: In(itemIds) }),
      priceIds.length
        ? this.priceRepo.findBy({ hotelId, id: In(priceIds) })
        : this.priceRepo.findBy({ hotelId, itemId: In(itemIds), enabled: true }),
    ]);
    const itemsById = new Map(items.filter(item => item.enabled && item.available).map(item => [item.id, item]));
    const pricesById = new Map(prices.filter(price => price.enabled).map(price => [price.id, price]));
    const pricesByItemAndType = new Map(prices.filter(price => price.enabled).map(price => [`${price.itemId}:${price.serviceType}`, price]));
    const builtLines = inputLines.map(line => {
      const item = itemsById.get(line.itemId);
      if (!item) throw new BadRequestException('LAUNDRY_ITEM_UNAVAILABLE');
      const price = line.priceId ? pricesById.get(line.priceId) : pricesByItemAndType.get(`${line.itemId}:${line.serviceType ?? 'wash'}`);
      if (!price) throw new BadRequestException('LAUNDRY_PRICE_NOT_FOUND');
      const quantity = Math.max(1, Number(line.quantity ?? 1));
      const serviceType = line.serviceType ?? price.serviceType;
      const unitPrice = serviceType === 'express' && price.expressAvailable && price.expressPrice
        ? Number(price.expressPrice)
        : Number(price.price);
      const lineTotal = quantity * unitPrice;
      return { input: line, item, price, quantity, serviceType, unitPrice, lineTotal };
    });
    const subtotal = builtLines.reduce((sum, line) => sum + line.lineTotal, 0);
    const order = await this.orderRepo.save(this.orderRepo.create({
      ...data,
      hotelId,
      orderCode: data.orderCode ?? `LD-${Date.now().toString(36).toUpperCase()}`,
      status: data.status ?? 'submitted',
      subtotal: subtotal.toFixed(2),
      total: subtotal.toFixed(2),
      currency: data.currency ?? builtLines[0]?.price.currency ?? 'VND',
      paymentStatus: data.paymentStatus ?? 'unpaid',
      metadata: {
        ...(data.metadata ?? {}),
        snapshotVersion: 1,
        itemCount: builtLines.reduce((sum, line) => sum + line.quantity, 0),
      },
    }));
    await this.lineRepo.save(builtLines.map(line => this.lineRepo.create({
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
    await this.logRepo.save(this.logRepo.create({
      hotelId,
      orderId: order.id,
      fromStatus: 'none',
      toStatus: order.status,
      actor: data.metadata?.actor,
      note: data.note,
    }));
    return this.getOrder(hotelId, order.id);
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
    const order = await this.orderRepo.findOne({ where: { hotelId, orderCode } });
    if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    return this.getOrder(hotelId, order.id);
  }

  async getGuestOrder(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string }) {
    const order = await this.getOrder(hotelId, id);
    const metadata = order.metadata ?? {};
    if (metadata.sourceApiKeyId && context.apiKeyId && metadata.sourceApiKeyId === context.apiKeyId) return order;
    if (metadata.sessionId && context.sessionId && metadata.sessionId === context.sessionId) return order;
    throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
  }

  async listRecentOrdersForSource(hotelId: string, query: { sourceApiKeyId?: string; sessionId?: string; endedSinceDays?: number } = {}) {
    const endedSince = new Date(Date.now() - Math.max(1, Number(query.endedSinceDays ?? 2)) * 24 * 60 * 60 * 1000);
    const qb = this.orderRepo.createQueryBuilder('order').where('order.hotelId = :hotelId', { hotelId });
    if (query.sourceApiKeyId || query.sessionId) {
      qb.andWhere(`((order.metadata ->> 'sourceApiKeyId') = :sourceApiKeyId OR (order.metadata ->> 'sessionId') = :sessionId)`, {
        sourceApiKeyId: query.sourceApiKeyId ?? '',
        sessionId: query.sessionId ?? '',
      });
    }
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

  async cancelGuestOrder(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string; reason?: string }) {
    const order = await this.getGuestOrder(hotelId, id, context);
    if (order.status !== 'submitted') throw new BadRequestException('LAUNDRY_ORDER_CANNOT_CANCEL');
    return this.updateOrderStatus(hotelId, id, 'cancelled', context.reason, 'guest');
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
    const activeStatuses: LaundryOrderStatus[] = ['submitted', 'accepted', 'processing', 'ready', 'delivered'];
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

  async updateOrderStatus(hotelId: string, id: string, status: LaundryOrderStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('LAUNDRY_ORDER_NOT_FOUND');
    const previous = order.status;
    order.status = status;
    order.metadata = {
      ...(order.metadata ?? {}),
      ...(metadataPatch ?? {}),
      lastStatusNote: note,
      lastStatusActor: actor,
      lastStatusAt: new Date().toISOString(),
    };
    const saved = await this.orderRepo.save(order);
    await this.logRepo.save(this.logRepo.create({ hotelId, orderId: id, fromStatus: previous, toStatus: status, actor, note }));
    return this.getOrder(hotelId, saved.id);
  }
}
