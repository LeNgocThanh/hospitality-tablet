import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Brackets, DataSource, EntityManager, In, Repository } from 'typeorm';
import { FoodCategory } from './entities/food-category.entity';
import { FoodItem } from './entities/food-item.entity';
import { FoodMenu, FoodMenuEntry } from './entities/food-menu.entity';
import { FoodOrder, FoodOrderItem, FoodOrderPaymentMethod, FoodOrderPaymentStatus, FoodOrderStatus, FoodOrderStatusLog } from './entities/food-order.entity';
import { FoodPromotionRule } from './entities/food-promotion.entity';
import { RestaurantTable } from './entities/restaurant-table.entity';
import { DiningPayment, DiningPaymentMethod, DiningSession, DiningSessionEvent, DiningSessionStatus } from './entities/dining-session.entity';
import { createDiningGuestToken, generateRestaurantCode, maskPhone, verifyDiningGuestToken, zonedClock } from './restaurant-utils';

export const MAX_ORDER_LINES = 50;
export const MAX_LINE_QUANTITY = 50;

/** Ai đang xem bill/order phía khách. */
export type GuestActor = {
  apiKeyId?: string;
  /** Key gắn cố định với phòng/bàn (context có roomNumber hoặc tableCode). */
  locationBound?: boolean;
  /** Token bill trả về lúc tạo order (header `X-Guest-Token`). */
  guestToken?: string;
};

export type CreateOrderOptions = {
  timezone?: string;
  /** Bill đã được xác thực bằng guest token, order mới gộp vào bill này nếu bill còn mở. */
  joinDiningSessionId?: string;
  /** Số phòng lấy từ context của key (true) hay do khách tự nhập (false). */
  roomVerified?: boolean;
};

type OrderItemInput = { itemId: string; quantity?: number; note?: string; options?: Record<string, any>; menuId?: string };
type ComboItemInput = { itemId: string; quantity?: number; groupKey?: string; required?: boolean };
type ModifierOption = {
  value: string;
  label?: Record<string, string> | string;
  priceDelta?: number | string;
  station?: 'kitchen' | 'bar';
  default?: boolean;
};
type ModifierGroup = {
  key: string;
  label?: Record<string, string> | string;
  type?: 'single' | 'multi';
  required?: boolean;
  options?: ModifierOption[];
};
type OrderLineBuild = {
  item: FoodItem;
  input: OrderItemInput;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  menuEntry?: FoodMenuEntry | null;
  appliedOptions: Array<ModifierOption & { groupKey: string; groupLabel?: Record<string, string> | string }>;
  station: 'kitchen' | 'bar';
};
type PromotionApplication = {
  id: string;
  code: string;
  name: Record<string, string> | string;
  discountType: string;
  discountValue: string;
  applyMode: string;
  stackable: boolean;
  stackGroup?: string;
  discountTotal: string;
  rawDiscountTotal: string;
  matchedSubtotal: string;
  matchedQuantity: number;
  appliedAt: string;
};

@Injectable()
export class RestaurantService {
  constructor(
    @InjectRepository(FoodCategory) private readonly categoryRepo: Repository<FoodCategory>,
    @InjectRepository(FoodItem) private readonly itemRepo: Repository<FoodItem>,
    @InjectRepository(FoodMenu) private readonly menuRepo: Repository<FoodMenu>,
    @InjectRepository(FoodMenuEntry) private readonly menuEntryRepo: Repository<FoodMenuEntry>,
    @InjectRepository(RestaurantTable) private readonly tableRepo: Repository<RestaurantTable>,
    @InjectRepository(FoodOrder) private readonly orderRepo: Repository<FoodOrder>,
    @InjectRepository(FoodOrderItem) private readonly orderItemRepo: Repository<FoodOrderItem>,
    @InjectRepository(FoodOrderStatusLog) private readonly statusLogRepo: Repository<FoodOrderStatusLog>,
    @InjectRepository(FoodPromotionRule) private readonly promotionRepo: Repository<FoodPromotionRule>,
    @InjectRepository(DiningSession) private readonly diningSessionRepo: Repository<DiningSession>,
    @InjectRepository(DiningPayment) private readonly diningPaymentRepo: Repository<DiningPayment>,
    @InjectRepository(DiningSessionEvent) private readonly diningEventRepo: Repository<DiningSessionEvent>,
    private readonly dataSource: DataSource,
  ) {}

  listCategories(hotelId: string) {
    return this.categoryRepo.find({ where: { hotelId }, order: { priority: 'ASC', createdAt: 'DESC' } });
  }

  saveCategory(hotelId: string, data: Partial<FoodCategory>) {
    return this.categoryRepo.save(this.categoryRepo.create({ ...data, hotelId }));
  }

  async updateCategory(hotelId: string, id: string, data: Partial<FoodCategory>) {
    const category = await this.categoryRepo.findOne({ where: { id, hotelId } });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    return this.categoryRepo.save({ ...category, ...data, hotelId });
  }

  async deleteCategory(hotelId: string, id: string) {
    const category = await this.categoryRepo.findOne({ where: { id, hotelId } });
    if (!category) throw new NotFoundException('CATEGORY_NOT_FOUND');
    await this.itemRepo.update({ hotelId, categoryId: id }, { categoryId: null });
    await this.categoryRepo.delete({ id, hotelId });
    return { success: true };
  }

  listItems(hotelId: string) {
    return this.itemRepo.find({ where: { hotelId }, order: { createdAt: 'DESC' } });
  }

  saveItem(hotelId: string, data: Partial<FoodItem>) {
    return this.itemRepo.save(this.itemRepo.create({ ...data, hotelId }));
  }

  async updateItem(hotelId: string, id: string, data: Partial<FoodItem>) {
    const item = await this.itemRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('ITEM_NOT_FOUND');
    return this.itemRepo.save({ ...item, ...data, hotelId });
  }

  async deleteItem(hotelId: string, id: string) {
    const item = await this.itemRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('ITEM_NOT_FOUND');
    const usedInOrders = await this.orderItemRepo.count({ where: { hotelId, itemId: id } });
    if (usedInOrders > 0) {
      return this.itemRepo.save({
        ...item,
        enabled: false,
        available: false,
        metadata: {
          ...(item.metadata ?? {}),
          archivedAt: new Date().toISOString(),
          archivedReason: 'used_in_orders',
        },
      });
    }
    await this.menuEntryRepo.delete({ hotelId, itemId: id });
    await this.itemRepo.delete({ id, hotelId });
    return { success: true };
  }

  listMenus(hotelId: string) {
    return this.menuRepo.find({ where: { hotelId }, order: { isDefault: 'DESC', createdAt: 'DESC' } });
  }

  saveMenu(hotelId: string, data: Partial<FoodMenu>) {
    return this.menuRepo.save(this.menuRepo.create({ ...data, hotelId }));
  }

  async updateMenu(hotelId: string, id: string, data: Partial<FoodMenu>) {
    const menu = await this.menuRepo.findOne({ where: { id, hotelId } });
    if (!menu) throw new NotFoundException('MENU_NOT_FOUND');
    return this.menuRepo.save({ ...menu, ...data, hotelId });
  }

  async deleteMenu(hotelId: string, id: string) {
    const menu = await this.menuRepo.findOne({ where: { id, hotelId } });
    if (!menu) throw new NotFoundException('MENU_NOT_FOUND');
    const usedInOrders = await this.countOrdersByMenuId(hotelId, id);
    if (usedInOrders > 0) {
      return this.menuRepo.save({
        ...menu,
        enabled: false,
        metadata: {
          ...(menu.metadata ?? {}),
          archivedAt: new Date().toISOString(),
          archivedReason: 'used_in_orders',
        },
      });
    }
    await this.menuEntryRepo.delete({ hotelId, menuId: id });
    await this.menuRepo.delete({ id, hotelId });
    return { success: true };
  }

  async listMenuEntries(hotelId: string, menuId: string) {
    const entries = await this.menuEntryRepo.find({ where: { hotelId, menuId, enabled: true }, order: { priority: 'ASC' } });
    const itemIds = entries.map(entry => entry.itemId);
    const itemsById = await this.loadItemsWithComboChildren(hotelId, itemIds);
    return entries
      .map(entry => {
        const item = itemsById.get(entry.itemId);
        return item ? { ...entry, item: this.enrichComboItem(item, itemsById) } : null;
      })
      .filter(Boolean);
  }

  async replaceMenuEntries(hotelId: string, menuId: string, entries: Array<Partial<FoodMenuEntry>>) {
    await this.menuEntryRepo.delete({ hotelId, menuId });
    const next = entries.map((entry, index) => this.menuEntryRepo.create({
      ...entry,
      hotelId,
      menuId,
      priority: entry.priority ?? index + 1,
      enabled: entry.enabled ?? true,
    }));
    return this.menuEntryRepo.save(next);
  }

  async getActiveMenu(hotelId: string, timezone?: string) {
    const menus = await this.menuRepo.find({
      where: { hotelId, enabled: true },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
    const menu = menus.find(item => this.isMenuActiveNow(item, new Date(), timezone)) ?? menus.find(item => item.isDefault) ?? menus[0] ?? null;
    if (!menu) return null;
    return { ...menu, entries: await this.listMenuEntries(hotelId, menu.id) };
  }

  async listEnabledMenusWithEntries(hotelId: string, timezone?: string) {
    const menus = await this.menuRepo.find({
      where: { hotelId, enabled: true },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
    return Promise.all(menus.map(async menu => ({
      ...menu,
      isActiveNow: this.isMenuActiveNow(menu, new Date(), timezone),
      entries: await this.listMenuEntries(hotelId, menu.id),
    })));
  }

  listTables(hotelId: string) {
    return this.tableRepo.find({ where: { hotelId }, order: { area: 'ASC', tableCode: 'ASC' } });
  }

  saveTable(hotelId: string, data: Partial<RestaurantTable>) {
    return this.tableRepo.save(this.tableRepo.create({ ...data, hotelId }));
  }

  async updateTable(hotelId: string, id: string, data: Partial<RestaurantTable>) {
    const table = await this.tableRepo.findOne({ where: { id, hotelId } });
    if (!table) throw new NotFoundException('TABLE_NOT_FOUND');
    return this.tableRepo.save({ ...table, ...data, hotelId });
  }

  async deleteTable(hotelId: string, id: string) {
    const table = await this.tableRepo.findOne({ where: { id, hotelId } });
    if (!table) throw new NotFoundException('TABLE_NOT_FOUND');
    await this.tableRepo.delete({ id, hotelId });
    return { success: true };
  }

  listPromotions(hotelId: string) {
    return this.promotionRepo.find({ where: { hotelId }, order: { priority: 'ASC', createdAt: 'DESC' } });
  }

  async listActivePromotions(hotelId: string, timezone?: string) {
    const now = new Date();
    const rows = await this.promotionRepo.find({
      where: { hotelId, enabled: true },
      order: { priority: 'ASC', createdAt: 'DESC' },
    });
    return rows
      .filter(rule => this.isPromotionVisible(rule, now))
      .map(rule => ({
        id: rule.id,
        code: rule.code,
        name: rule.name,
        description: rule.description,
        media: rule.media ?? [],
        isActiveNow: this.isPromotionActive(rule, now, timezone),
        autoApply: rule.autoApply,
        discountType: rule.discountType,
        applyMode: rule.applyMode,
        discountValue: rule.discountValue,
        maxDiscount: rule.maxDiscount,
        minSubtotal: rule.minSubtotal,
        stackable: rule.stackable,
        stackGroup: rule.stackGroup,
        limits: rule.limits ?? {},
        usageCount: rule.usageCount,
        budgetUsed: rule.budgetUsed,
        startsAt: rule.startsAt,
        endsAt: rule.endsAt,
        schedule: rule.schedule ?? {},
        priority: rule.priority,
      }));
  }

  async savePromotion(hotelId: string, data: Partial<FoodPromotionRule>) {
    const entity = this.promotionRepo.create({
      ...data,
      hotelId,
      code: String(data.code ?? '').trim(),
      media: Array.isArray(data.media) ? data.media : [],
      applyMode: data.applyMode ?? 'order',
      stackable: data.stackable ?? false,
      stackGroup: data.stackGroup?.trim() || undefined,
      limits: data.limits ?? {},
      discountValue: String(data.discountValue ?? 0),
      maxDiscount: String(data.maxDiscount ?? 0),
      minSubtotal: String(data.minSubtotal ?? 0),
    });
    if (!entity.code) throw new BadRequestException('PROMOTION_CODE_REQUIRED');
    return this.promotionRepo.save(entity);
  }

  async updatePromotion(hotelId: string, id: string, data: Partial<FoodPromotionRule>) {
    const entity = await this.promotionRepo.findOne({ where: { id, hotelId } });
    if (!entity) throw new NotFoundException('PROMOTION_NOT_FOUND');
    return this.promotionRepo.save({
      ...entity,
      ...data,
      hotelId,
      code: data.code !== undefined ? String(data.code).trim() : entity.code,
      media: data.media !== undefined ? (Array.isArray(data.media) ? data.media : []) : entity.media,
      applyMode: data.applyMode ?? entity.applyMode,
      stackable: data.stackable ?? entity.stackable,
      stackGroup: data.stackGroup !== undefined ? data.stackGroup?.trim() || undefined : entity.stackGroup,
      limits: data.limits !== undefined ? data.limits ?? {} : entity.limits,
      discountValue: data.discountValue !== undefined ? String(data.discountValue) : entity.discountValue,
      maxDiscount: data.maxDiscount !== undefined ? String(data.maxDiscount) : entity.maxDiscount,
      minSubtotal: data.minSubtotal !== undefined ? String(data.minSubtotal) : entity.minSubtotal,
    });
  }

  async deletePromotion(hotelId: string, id: string) {
    const entity = await this.promotionRepo.findOne({ where: { id, hotelId } });
    if (!entity) throw new NotFoundException('PROMOTION_NOT_FOUND');
    await this.promotionRepo.delete({ id, hotelId });
    return { success: true };
  }

  private async resolvePromotions(hotelId: string, subtotal: number, data: Partial<FoodOrder>, lines: OrderLineBuild[], timezone?: string) {
    if (Number(data.discountTotal ?? 0) > 0) {
      return { discountTotal: 0, applications: [] as PromotionApplication[], maxTotalDiscount: 0 };
    }
    const now = new Date();
    const rules = await this.promotionRepo.find({
      where: { hotelId, enabled: true, autoApply: true },
      order: { priority: 'ASC', createdAt: 'DESC' },
    });
    const menuIds = new Set([
      data.metadata?.menuId,
      ...lines.map(line => line.input.menuId),
    ].filter(Boolean));
    const itemIds = new Set(lines.map(line => line.item.id));
    const candidates = rules
      .filter(rule => this.isPromotionActive(rule, now, timezone))
      .filter(rule => subtotal >= Number(rule.minSubtotal ?? 0))
      .filter(rule => this.isPromotionUsageAvailable(rule))
      .filter(rule => this.isPromotionScopeMatched(rule, { menuIds, itemIds, source: data.source, roomNumber: data.roomNumber, tableCode: data.tableCode }))
      .map(rule => {
        const calculation = this.calculatePromotionDiscount(rule, subtotal, lines);
        return { rule, ...calculation };
      })
      .filter(item => item.discountTotal > 0)
      .sort((left, right) => left.rule.priority - right.rule.priority || right.discountTotal - left.discountTotal);
    const selected: typeof candidates = [];
    for (const candidate of candidates) {
      if (!selected.length) {
        selected.push(candidate);
        continue;
      }
      const canStack = candidate.rule.stackable
        && selected.every(item => item.rule.stackable)
        && !selected.some(item => item.rule.stackGroup && item.rule.stackGroup === candidate.rule.stackGroup);
      if (canStack) selected.push(candidate);
    }
    if (!selected.length) return { discountTotal: 0, applications: [] as PromotionApplication[], maxTotalDiscount: 0 };
    const rawDiscountTotal = selected.reduce((sum, item) => sum + item.discountTotal, 0);
    const caps = selected
      .map(item => Number(item.rule.limits?.maxTotalDiscount ?? 0))
      .filter(value => Number.isFinite(value) && value > 0);
    const maxTotalDiscount = Math.min(subtotal, ...(caps.length ? caps : [subtotal]));
    const discountTotal = Math.min(rawDiscountTotal, maxTotalDiscount);
    const ratio = rawDiscountTotal > 0 ? discountTotal / rawDiscountTotal : 0;
    const applications = selected.map(item => ({
      id: item.rule.id,
      code: item.rule.code,
      name: item.rule.name,
      discountType: item.rule.discountType,
      discountValue: item.rule.discountValue,
      applyMode: item.rule.applyMode,
      stackable: item.rule.stackable,
      stackGroup: item.rule.stackGroup,
      discountTotal: (item.discountTotal * ratio).toFixed(2),
      rawDiscountTotal: item.discountTotal.toFixed(2),
      matchedSubtotal: item.matchedSubtotal.toFixed(2),
      matchedQuantity: item.matchedQuantity,
      appliedAt: now.toISOString(),
    }));
    return {
      discountTotal,
      applications,
      maxTotalDiscount,
    };
  }

  private isPromotionActive(rule: FoodPromotionRule, now: Date, timezone?: string) {
    if (rule.startsAt && new Date(rule.startsAt).getTime() > now.getTime()) return false;
    if (rule.endsAt && new Date(rule.endsAt).getTime() < now.getTime()) return false;
    // Lịch theo giờ của khách sạn, không theo múi giờ máy chủ.
    const clock = zonedClock(now, timezone);
    const days = Array.isArray(rule.schedule?.days) ? rule.schedule.days.map(Number) : [];
    if (days.length && !days.includes(clock.dayIndex)) return false;
    const timeFrom = String(rule.schedule?.timeFrom ?? '');
    const timeTo = String(rule.schedule?.timeTo ?? '');
    if (timeFrom || timeTo) {
      const current = `${String(clock.hours).padStart(2, '0')}:${String(clock.minutes).padStart(2, '0')}`;
      if (timeFrom && current < timeFrom) return false;
      if (timeTo && current > timeTo) return false;
    }
    return true;
  }

  private isPromotionVisible(rule: FoodPromotionRule, now: Date) {
    if (rule.endsAt && new Date(rule.endsAt).getTime() < now.getTime()) return false;
    return this.isPromotionUsageAvailable(rule);
  }

  private isPromotionScopeMatched(rule: FoodPromotionRule, context: { menuIds: Set<string>; itemIds: Set<string>; source?: string; roomNumber?: string; tableCode?: string }) {
    const menuIds = Array.isArray(rule.scope?.menuIds) ? rule.scope.menuIds : [];
    const itemIds = Array.isArray(rule.scope?.itemIds) ? rule.scope.itemIds : [];
    const sources = Array.isArray(rule.scope?.sources) ? rule.scope.sources : [];
    if (menuIds.length && !menuIds.some((id: string) => context.menuIds.has(id))) return false;
    if (itemIds.length && !itemIds.some((id: string) => context.itemIds.has(id))) return false;
    if (sources.length && !sources.includes(context.source)) return false;
    return true;
  }

  private isPromotionLineMatched(rule: FoodPromotionRule, line: OrderLineBuild) {
    const menuIds = Array.isArray(rule.scope?.menuIds) ? rule.scope.menuIds : [];
    const itemIds = Array.isArray(rule.scope?.itemIds) ? rule.scope.itemIds : [];
    const comboIds = Array.isArray(rule.scope?.comboIds) ? rule.scope.comboIds : [];
    const categoryIds = Array.isArray(rule.scope?.categoryIds) ? rule.scope.categoryIds : [];
    const tags = Array.isArray(rule.scope?.tags) ? rule.scope.tags.map((tag: string) => tag.toLowerCase()) : [];
    const lineTags = [...(line.item.tags ?? []), ...(line.menuEntry?.tags ?? [])].map(tag => tag.toLowerCase());
    if (menuIds.length && !menuIds.includes(line.input.menuId)) return false;
    if (itemIds.length && !itemIds.includes(line.item.id)) return false;
    if (comboIds.length && (line.item.type !== 'combo' || !comboIds.includes(line.item.id))) return false;
    if (categoryIds.length && !categoryIds.includes(line.item.categoryId)) return false;
    if (tags.length && !tags.some((tag: string) => lineTags.includes(tag))) return false;
    return true;
  }

  private isPromotionUsageAvailable(rule: FoodPromotionRule) {
    const usageLimit = Number(rule.limits?.usageLimit ?? 0);
    if (usageLimit > 0 && Number(rule.usageCount ?? 0) >= usageLimit) return false;
    const budgetLimit = Number(rule.limits?.budgetLimit ?? 0);
    if (budgetLimit > 0 && Number(rule.budgetUsed ?? 0) >= budgetLimit) return false;
    return true;
  }

  private calculatePromotionDiscount(rule: FoodPromotionRule, subtotal: number, lines: OrderLineBuild[]) {
    const matchingLines = lines.filter(line => this.isPromotionLineMatched(rule, line));
    const matchedSubtotal = rule.applyMode === 'order'
      ? subtotal
      : matchingLines.reduce((sum, line) => sum + line.lineTotal, 0);
    const matchedQuantity = matchingLines.reduce((sum, line) => sum + line.quantity, 0);
    if (matchedSubtotal <= 0 || matchedQuantity <= 0) return { discountTotal: 0, matchedSubtotal: 0, matchedQuantity: 0 };
    const quantityLimit = Number(rule.limits?.quantityLimit ?? rule.limits?.firstN ?? 0);
    if (rule.applyMode === 'first_n_items') {
      const limitedSubtotal = this.firstNItemsSubtotal(matchingLines, quantityLimit);
      return {
        discountTotal: this.promotionDiscount(rule, limitedSubtotal),
        matchedSubtotal: limitedSubtotal,
        matchedQuantity: Math.min(matchedQuantity, quantityLimit > 0 ? quantityLimit : matchedQuantity),
      };
    }
    return {
      discountTotal: this.promotionDiscount(rule, matchedSubtotal),
      matchedSubtotal,
      matchedQuantity,
    };
  }

  private firstNItemsSubtotal(lines: OrderLineBuild[], quantityLimit: number) {
    const maxQuantity = quantityLimit > 0 ? quantityLimit : lines.reduce((sum, line) => sum + line.quantity, 0);
    let remaining = maxQuantity;
    let subtotal = 0;
    for (const line of lines) {
      if (remaining <= 0) break;
      const quantity = Math.min(line.quantity, remaining);
      subtotal += line.unitPrice * quantity;
      remaining -= quantity;
    }
    return subtotal;
  }

  private promotionDiscount(rule: FoodPromotionRule, subtotal: number) {
    const raw = Number(rule.discountValue ?? 0);
    const discount = rule.discountType === 'percent' ? subtotal * raw / 100 : raw;
    const budgetLimit = Number(rule.limits?.budgetLimit ?? 0);
    const budgetLeft = budgetLimit > 0 ? Math.max(0, budgetLimit - Number(rule.budgetUsed ?? 0)) : 0;
    const maxDiscount = Number(rule.maxDiscount ?? 0);
    const caps = [subtotal];
    if (budgetLeft > 0) caps.push(budgetLeft);
    if (maxDiscount > 0) caps.push(maxDiscount);
    return Math.max(0, Math.min(discount, ...caps));
  }

  private async incrementPromotionUsage(hotelId: string, applications: PromotionApplication[]) {
    await Promise.all(applications.map(application => this.promotionRepo.increment({ id: application.id, hotelId }, 'usageCount', 1)
      .then(() => this.promotionRepo.increment({ id: application.id, hotelId }, 'budgetUsed', Number(application.discountTotal ?? 0)))));
  }

  findTableByCode(hotelId: string, tableCode: string) {
    return this.tableRepo.findOne({ where: { hotelId, tableCode, status: 'active' } });
  }

  private async findOrCreateDiningSession(hotelId: string, data: Partial<FoodOrder>, options: CreateOrderOptions = {}) {
    const metadata = data.metadata ?? {};
    // Chỉ gộp vào bill do server xác thực (guest token), không nhận diningSessionId từ client.
    if (options.joinDiningSessionId) {
      const existing = await this.diningSessionRepo.findOne({ where: { id: options.joinDiningSessionId, hotelId } });
      if (existing && ['open', 'payment_pending'].includes(existing.status)) return existing;
    }

    const qb = this.diningSessionRepo
      .createQueryBuilder('session')
      .where('session.hotelId = :hotelId', { hotelId })
      .andWhere('session.status IN (:...statuses)', { statuses: ['open', 'payment_pending'] });

    if (data.tableCode) {
      // Tạm thời: gộp theo bàn cho tới khi có phiên bàn (Q25/T2).
      qb.andWhere('session.tableCode = :tableCode', { tableCode: data.tableCode });
    } else if (data.roomNumber && options.roomVerified) {
      qb.andWhere('session.roomNumber = :roomNumber', { roomNumber: data.roomNumber });
    } else if (data.roomNumber) {
      // Số phòng do khách tự nhập: không gộp vào bill đang mở của phòng đó.
      return this.createDiningSession(hotelId, data);
    } else if (metadata.sessionId) {
      qb.andWhere('session.sourceSessionId = :sessionId', { sessionId: metadata.sessionId });
    } else if (metadata.sourceApiKeyId) {
      qb.andWhere('session.sourceApiKeyId = :sourceApiKeyId', { sourceApiKeyId: metadata.sourceApiKeyId });
    } else {
      return this.createDiningSession(hotelId, data);
    }

    const existing = await qb.orderBy('session.updatedAt', 'DESC').getOne();
    if (existing) return existing;
    return this.createDiningSession(hotelId, data);
  }

  private async createDiningSession(hotelId: string, data: Partial<FoodOrder>) {
    const metadata = data.metadata ?? {};
    const session = await this.diningSessionRepo.save(this.diningSessionRepo.create({
      hotelId,
      sessionCode: generateRestaurantCode('DS'),
      status: 'open',
      paymentStatus: 'unpaid',
      source: data.source ?? 'table',
      tableCode: data.tableCode,
      roomNumber: data.roomNumber,
      guestName: data.guestName,
      guestPhone: data.guestPhone,
      sourceApiKeyId: metadata.sourceApiKeyId,
      sourceSessionId: metadata.sessionId,
      subtotal: '0',
      discountTotal: '0',
      total: '0',
      paidTotal: '0',
      currency: data.currency ?? 'VND',
      metadata: {
        sourceApiKeyLabel: metadata.sourceApiKeyLabel,
        sourceApiKeyType: metadata.sourceApiKeyType,
        fulfillmentType: metadata.fulfillmentType,
        roomVerified: metadata.roomVerified,
      },
    }));
    await this.addDiningEvent(hotelId, session.id, 'session.created', { sessionCode: session.sessionCode }, 'system');
    return session;
  }

  private addDiningEvent(hotelId: string, diningSessionId: string, event: string, payload: Record<string, any> = {}, actor?: string, manager?: EntityManager) {
    const repo = manager ? manager.getRepository(DiningSessionEvent) : this.diningEventRepo;
    return repo.save(repo.create({ hotelId, diningSessionId, event, payload, actor }));
  }

  async createOrder(hotelId: string, data: Partial<FoodOrder> & { items?: OrderItemInput[] }, options: CreateOrderOptions = {}) {
    const itemsInput = data.items ?? [];
    this.assertOrderItemsShape(itemsInput);
    const itemIds = itemsInput.map(item => item.itemId);
    const itemsById = await this.loadItemsWithComboChildren(hotelId, itemIds);
    const categoriesById = await this.loadCategoriesForItems(hotelId, Array.from(itemsById.values()));
    const menuIds = Array.from(new Set([
      data.metadata?.menuId,
      ...itemsInput.map(item => item.menuId),
    ].filter(Boolean))) as string[];
    const menuSnapshots = await this.buildMenuSnapshots(hotelId, menuIds);
    const menuEntriesByKey = await this.loadMenuEntriesForOrder(hotelId, itemsInput);
    const purchasableItemsById = new Map(
      Array.from(itemsById.values())
        .filter(item => item.enabled && item.available && itemIds.includes(item.id))
        .map(item => [item.id, item]),
    );
    const unavailableItemIds = Array.from(new Set(itemIds.filter(id => !purchasableItemsById.has(id))));
    if (unavailableItemIds.length) {
      // Từ chối cả order và báo rõ món nào không bán được, thay vì lặng lẽ bỏ món hoặc tạo order 0đ.
      throw new BadRequestException({ message: 'ITEMS_UNAVAILABLE', itemIds: unavailableItemIds });
    }
    await this.assertItemsOrderableFromMenus(hotelId, itemsInput, menuEntriesByKey, options.timezone);
    const orderCode = generateRestaurantCode('FO');
    const orderLines = itemsInput
      .map(input => this.buildOrderLine(input, purchasableItemsById, categoriesById, menuEntriesByKey))
      .filter(Boolean) as OrderLineBuild[];
    if (!orderLines.length) throw new BadRequestException('ORDER_EMPTY');
    const diningSession = await this.findOrCreateDiningSession(hotelId, data, options);
    const subtotal = orderLines.reduce((sum, line) => sum + line.lineTotal, 0);
    const promotionResult = await this.resolvePromotions(hotelId, subtotal, data, orderLines, options.timezone);
    const discountTotal = Math.max(0, Math.min(subtotal, Number(data.discountTotal ?? promotionResult.discountTotal ?? 0)));
    const total = subtotal - discountTotal;
    const rawStatus = (data as any).status;

    const order = await this.orderRepo.save(this.orderRepo.create({
      ...data,
      hotelId,
      diningSessionId: diningSession.id,
      orderCode,
      status: rawStatus === 'paid' ? 'completed' : rawStatus ?? 'submitted',
      paymentStatus: (data as any).paymentStatus ?? (rawStatus === 'paid' ? 'paid' : 'unpaid'),
      subtotal: subtotal.toFixed(2),
      discountTotal: discountTotal.toFixed(2),
      total: total.toFixed(2),
      currency: data.currency ?? 'VND',
      metadata: {
        ...(data.metadata ?? {}),
        menuSnapshot: menuSnapshots[0] ?? null,
        menuSnapshots,
        menuIds,
        promotion: promotionResult.applications[0] ?? null,
        promotionApplications: promotionResult.applications,
        promotionSummary: {
          discountTotal: discountTotal.toFixed(2),
          maxTotalDiscount: promotionResult.maxTotalDiscount.toFixed(2),
          applicationCount: promotionResult.applications.length,
          stackable: promotionResult.applications.length > 1,
        },
        diningSessionId: diningSession.id,
        diningSessionCode: diningSession.sessionCode,
        snapshotVersion: 2,
        fulfillmentType: data.metadata?.fulfillmentType ?? (data.roomNumber ? 'room_delivery' : data.tableCode ? 'table' : 'online'),
        billSummary: {
          itemCount: orderLines.reduce((sum, line) => sum + line.quantity, 0),
          subtotal: subtotal.toFixed(2),
          discountTotal: discountTotal.toFixed(2),
          total: total.toFixed(2),
          currency: data.currency ?? 'VND',
          stations: Array.from(new Set(orderLines.map(line => line.station))),
        },
      },
    }));

    const orderItems = orderLines
      .map(line => {
        const item = line.item;
        return this.orderItemRepo.create({
          hotelId,
          orderId: order.id,
          itemId: item.id,
          itemSnapshot: {
            ...this.buildOrderItemSnapshot(item, itemsById, categoriesById),
            menuId: line.input.menuId,
            menuSnapshot: line.input.menuId ? menuSnapshots.find(menu => menu.id === line.input.menuId) ?? null : null,
            menuEntrySnapshot: line.menuEntry ? {
              id: line.menuEntry.id,
              menuId: line.menuEntry.menuId,
              priceOverride: line.menuEntry.priceOverride,
              tags: line.menuEntry.tags,
            } : null,
            appliedOptions: line.appliedOptions,
            station: line.station,
          },
          quantity: line.quantity,
          unitPrice: line.unitPrice.toFixed(2),
          lineTotal: line.lineTotal.toFixed(2),
          note: line.input.note,
          options: line.input.options ?? {},
        });
      })
      .filter(Boolean) as FoodOrderItem[];

    await this.orderItemRepo.save(orderItems);
    await this.statusLogRepo.save(this.statusLogRepo.create({
      hotelId,
      orderId: order.id,
      fromStatus: 'none',
      toStatus: order.status,
      actor: data.metadata?.actor,
      note: data.note,
    }));
    await this.addDiningEvent(hotelId, diningSession.id, 'order.created', {
      orderId: order.id,
      orderCode: order.orderCode,
      total: order.total,
      itemCount: orderLines.reduce((sum, line) => sum + line.quantity, 0),
    }, data.metadata?.actor ?? data.metadata?.sourceApiKeyLabel ?? 'guest');
    await this.recalculateDiningSessionTotals(hotelId, diningSession.id);
    if (promotionResult.applications.length) {
      await this.incrementPromotionUsage(hotelId, promotionResult.applications);
    }

    return this.getOrder(hotelId, order.id);
  }

  /** Kiểm hình dạng `items` ở tầng service (phòng khi có nơi gọi không qua DTO). */
  private assertOrderItemsShape(itemsInput: OrderItemInput[]) {
    if (!Array.isArray(itemsInput) || !itemsInput.length) throw new BadRequestException('ORDER_EMPTY');
    if (itemsInput.length > MAX_ORDER_LINES) throw new BadRequestException('ORDER_TOO_MANY_LINES');
    for (const input of itemsInput) {
      if (!input?.itemId || typeof input.itemId !== 'string') throw new BadRequestException('INVALID_ITEM_ID');
      const quantity = input.quantity ?? 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
        throw new BadRequestException('INVALID_QUANTITY');
      }
    }
  }

  /**
   * Món phải thuộc một menu đang bật và đang trong giờ (theo múi giờ khách sạn).
   * Nếu khách gửi `menuId` thì menu đó phải đang mở và chứa món; giá override chỉ lấy từ menu đó.
   * Khách sạn chưa cấu hình menu nào thì cho đặt mọi món đang bán (giữ hành vi cũ).
   */
  private async assertItemsOrderableFromMenus(
    hotelId: string,
    itemsInput: OrderItemInput[],
    menuEntriesByKey: Map<string, FoodMenuEntry>,
    timezone?: string,
  ) {
    const menus = await this.menuRepo.find({ where: { hotelId, enabled: true } });
    if (!menus.length) {
      if (itemsInput.some(input => input.menuId)) throw new BadRequestException('MENU_NOT_AVAILABLE');
      return;
    }
    const now = new Date();
    const activeMenuIds = new Set(menus.filter(menu => this.isMenuActiveNow(menu, now, timezone)).map(menu => menu.id));
    const itemsWithoutMenu = itemsInput.filter(input => !input.menuId).map(input => input.itemId);
    const activeEntries = itemsWithoutMenu.length && activeMenuIds.size
      ? await this.menuEntryRepo.find({ where: { hotelId, menuId: In(Array.from(activeMenuIds)), itemId: In(itemsWithoutMenu), enabled: true } })
      : [];
    const itemsInActiveMenus = new Set(activeEntries.map(entry => entry.itemId));
    const notOrderable: string[] = [];
    for (const input of itemsInput) {
      if (input.menuId) {
        const ok = activeMenuIds.has(input.menuId) && menuEntriesByKey.has(`${input.menuId}:${input.itemId}`);
        if (!ok) notOrderable.push(input.itemId);
      } else if (!itemsInActiveMenus.has(input.itemId)) {
        notOrderable.push(input.itemId);
      }
    }
    if (notOrderable.length) {
      throw new BadRequestException({ message: 'ITEMS_NOT_IN_ACTIVE_MENU', itemIds: Array.from(new Set(notOrderable)) });
    }
  }

  private async loadItemsWithComboChildren(hotelId: string, itemIds: string[]) {
    const uniqueItemIds = Array.from(new Set(itemIds.filter(Boolean)));
    const items = uniqueItemIds.length ? await this.itemRepo.findBy({ id: In(uniqueItemIds) }) : [];
    const hotelItems = items.filter(item => item.hotelId === hotelId);
    const childIds = hotelItems.flatMap(item => (item.comboItems ?? []).map(combo => combo.itemId)).filter(Boolean);
    const missingChildIds = Array.from(new Set(childIds.filter(id => !hotelItems.some(item => item.id === id))));
    const childItems = missingChildIds.length ? await this.itemRepo.findBy({ id: In(missingChildIds) }) : [];
    return new Map(
      [...hotelItems, ...childItems.filter(item => item.hotelId === hotelId)]
        .map(item => [item.id, item] as const),
    );
  }

  private async loadCategoriesForItems(hotelId: string, items: FoodItem[]) {
    const categoryIds = Array.from(new Set(items.map(item => item.categoryId).filter(Boolean))) as string[];
    const categories = categoryIds.length ? await this.categoryRepo.findBy({ id: In(categoryIds) }) : [];
    return new Map(categories.filter(category => category.hotelId === hotelId).map(category => [category.id, category]));
  }

  private async buildMenuSnapshot(hotelId: string, menuId?: string) {
    if (!menuId) return null;
    const menu = await this.menuRepo.findOne({ where: { id: menuId, hotelId } });
    if (!menu) return null;
    return {
      id: menu.id,
      key: menu.key,
      name: menu.name,
      description: menu.description,
      serviceWindow: menu.serviceWindow,
      schedule: menu.schedule,
      isDefault: menu.isDefault,
    };
  }

  private async buildMenuSnapshots(hotelId: string, menuIds: string[]) {
    if (!menuIds.length) return [];
    const menus = await this.menuRepo.findBy({ hotelId, id: In(menuIds) });
    return menus.map(menu => ({
      id: menu.id,
      key: menu.key,
      name: menu.name,
      description: menu.description,
      serviceWindow: menu.serviceWindow,
      schedule: menu.schedule,
      isDefault: menu.isDefault,
    }));
  }

  private async loadMenuEntriesForOrder(hotelId: string, itemsInput: OrderItemInput[]) {
    const menuIds = Array.from(new Set(itemsInput.map(item => item.menuId).filter(Boolean))) as string[];
    const itemIds = Array.from(new Set(itemsInput.map(item => item.itemId).filter(Boolean)));
    if (!menuIds.length || !itemIds.length) return new Map<string, FoodMenuEntry>();
    const entries = await this.menuEntryRepo.find({ where: { hotelId, menuId: In(menuIds), itemId: In(itemIds), enabled: true } });
    return new Map(entries.map(entry => [`${entry.menuId}:${entry.itemId}`, entry]));
  }

  private primaryMedia(item: FoodItem, type: 'image' | 'video') {
    return (item.media ?? []).find(media => media.type === type) ?? null;
  }

  private basicItemSnapshot(item: FoodItem, categoriesById?: Map<string, FoodCategory>) {
    const category = item.categoryId ? categoriesById?.get(item.categoryId) : null;
    return {
      id: item.id,
      sku: item.sku,
      type: item.type,
      name: item.name,
      description: item.description,
      categoryId: item.categoryId,
      categorySnapshot: category ? {
        id: category.id,
        key: category.key,
        name: category.name,
      } : null,
      price: item.price,
      currency: item.currency,
      tags: item.tags,
      media: item.media,
      image: this.primaryMedia(item, 'image'),
      video: this.primaryMedia(item, 'video'),
      options: item.options,
    };
  }

  private buildComboDetails(item: FoodItem, itemsById: Map<string, FoodItem>, categoriesById?: Map<string, FoodCategory>) {
    const comboItems = ((item.comboItems ?? []) as ComboItemInput[])
      .map(combo => {
        const child = itemsById.get(combo.itemId);
        const quantity = Math.max(1, Number(combo.quantity ?? 1));
        const lineTotal = child ? Number(child.price ?? 0) * quantity : 0;
        return {
          itemId: combo.itemId,
          quantity,
          groupKey: combo.groupKey,
          required: combo.required ?? true,
          itemSnapshot: child ? this.basicItemSnapshot(child, categoriesById) : null,
          lineTotal: lineTotal.toFixed(2),
        };
      });
    const originalTotal = comboItems.reduce((sum, combo) => sum + Number(combo.lineTotal ?? 0), 0);
    const saving = Math.max(0, originalTotal - Number(item.price ?? 0));
    return { comboItems, originalTotal: originalTotal.toFixed(2), saving: saving.toFixed(2) };
  }

  private enrichComboItem(item: FoodItem, itemsById: Map<string, FoodItem>) {
    if (item.type !== 'combo') return item;
    const combo = this.buildComboDetails(item, itemsById);
    return {
      ...item,
      comboItems: combo.comboItems,
      metadata: {
        ...(item.metadata ?? {}),
        comboOriginalTotal: combo.originalTotal,
        comboSaving: combo.saving,
      },
    };
  }

  private buildOrderItemSnapshot(item: FoodItem, itemsById: Map<string, FoodItem>, categoriesById: Map<string, FoodCategory>) {
    const snapshot: Record<string, any> = this.basicItemSnapshot(item, categoriesById);
    if (item.type === 'combo') {
      const combo = this.buildComboDetails(item, itemsById, categoriesById);
      snapshot.comboItems = combo.comboItems;
      snapshot.comboOriginalTotal = combo.originalTotal;
      snapshot.comboSaving = combo.saving;
    }
    return snapshot;
  }

  private buildOrderLine(
    input: OrderItemInput,
    purchasableItemsById: Map<string, FoodItem>,
    categoriesById: Map<string, FoodCategory>,
    menuEntriesByKey: Map<string, FoodMenuEntry> = new Map(),
  ): OrderLineBuild | null {
    const item = purchasableItemsById.get(input.itemId);
    if (!item) return null;
    const quantity = input.quantity ?? 1;
    const menuEntry = input.menuId ? menuEntriesByKey.get(`${input.menuId}:${input.itemId}`) ?? null : null;
    const appliedOptions = this.resolveAppliedOptions(item, input.options ?? {});
    const optionDelta = appliedOptions.reduce((sum, option) => sum + Number(option.priceDelta ?? 0), 0);
    const hasMenuPrice = menuEntry?.priceOverride !== undefined
      && menuEntry?.priceOverride !== null
      && `${menuEntry.priceOverride}`.trim() !== '';
    const basePrice = hasMenuPrice
      ? Number(menuEntry.priceOverride)
      : Number(item.price ?? 0);
    const unitPrice = basePrice + optionDelta;
    return {
      item,
      input,
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
      menuEntry,
      appliedOptions,
      station: this.stationForItem(item, categoriesById, appliedOptions),
    };
  }

  private resolveAppliedOptions(item: FoodItem, selectedOptions: Record<string, any>) {
    const groups = this.modifierGroupsForItem(item);
    return groups.flatMap(group => {
      const rawValue = selectedOptions[group.key];
      const values = Array.isArray(rawValue) ? rawValue : rawValue !== undefined && rawValue !== null ? [rawValue] : [];
      const defaults = values.length ? [] : (group.options ?? []).filter(option => option.default);
      return [...values.map(String), ...defaults.map(option => option.value)]
        .map(value => (group.options ?? []).find(option => option.value === value))
        .filter(Boolean)
        .map(option => ({
          ...option!,
          groupKey: group.key,
          groupLabel: group.label,
        }));
    });
  }

  private modifierGroupsForItem(item: FoodItem): ModifierGroup[] {
    const options = item.options ?? {};
    const sizes = Array.isArray(options.sizes)
      ? [{
        key: 'size',
        label: { vi: 'Kich co', en: 'Size' },
        type: 'single' as const,
        options: options.sizes,
      }]
      : [];
    const toppings = Array.isArray(options.toppings)
      ? [{
        key: 'toppings',
        label: { vi: 'Topping', en: 'Topping' },
        type: 'multi' as const,
        options: options.toppings,
      }]
      : [];
    const groups = Array.isArray(options.groups) ? options.groups : [];
    return [...sizes, ...toppings, ...groups].filter(group => group?.key);
  }

  private stationForItem(item: FoodItem, categoriesById: Map<string, FoodCategory>, appliedOptions: ModifierOption[]): 'kitchen' | 'bar' {
    const explicitStation = item.metadata?.station ?? item.options?.station;
    if (explicitStation === 'bar' || explicitStation === 'kitchen') return explicitStation;
    if (appliedOptions.some(option => option.station === 'bar')) return 'bar';
    const category = item.categoryId ? categoriesById.get(item.categoryId) : null;
    const categoryKey = `${category?.key ?? ''}`.toLowerCase();
    const tags = (item.tags ?? []).map(tag => tag.toLowerCase());
    if (['bar', 'drink', 'drinks', 'beverage', 'coffee', 'cocktail'].some(key => categoryKey.includes(key) || tags.includes(key))) {
      return 'bar';
    }
    return 'kitchen';
  }

  private stationForSnapshot(snapshot: Record<string, any>): 'kitchen' | 'bar' {
    return snapshot?.station === 'bar' ? 'bar' : 'kitchen';
  }

  private countOrdersByMenuId(hotelId: string, menuId: string) {
    return this.orderRepo
      .createQueryBuilder('foodOrder')
      .where('foodOrder.hotelId = :hotelId', { hotelId })
      .andWhere("foodOrder.metadata ->> 'menuId' = :menuId", { menuId })
      .getCount();
  }

  async getOrder(hotelId: string, id: string) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    const items = await this.orderItemRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'ASC' } });
    const statusLogs = await this.statusLogRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'ASC' } });
    return { ...order, items, statusLogs };
  }

  private async recalculateDiningSessionTotals(hotelId: string, diningSessionId: string, manager?: EntityManager) {
    const orderRepo = manager ? manager.getRepository(FoodOrder) : this.orderRepo;
    const paymentRepo = manager ? manager.getRepository(DiningPayment) : this.diningPaymentRepo;
    const sessionRepo = manager ? manager.getRepository(DiningSession) : this.diningSessionRepo;
    const [orders, payments, session] = await Promise.all([
      orderRepo.find({ where: { hotelId, diningSessionId } }),
      paymentRepo.find({ where: { hotelId, diningSessionId } }),
      sessionRepo.findOne({ where: { id: diningSessionId, hotelId } }),
    ]);
    if (!session) return null;
    const billableOrders = orders.filter(order => !['cancelled', 'draft'].includes(order.status));
    const subtotal = billableOrders.reduce((sum, order) => sum + Number(order.subtotal ?? 0), 0);
    const discountTotal = billableOrders.reduce((sum, order) => sum + Number(order.discountTotal ?? 0), 0);
    const total = billableOrders.reduce((sum, order) => sum + Number(order.total ?? 0), 0);
    const paidTotal = payments.reduce((sum, payment) => sum + Number(payment.amount ?? 0), 0);
    session.subtotal = subtotal.toFixed(2);
    session.discountTotal = discountTotal.toFixed(2);
    session.total = total.toFixed(2);
    session.paidTotal = paidTotal.toFixed(2);
    session.paymentStatus = paidTotal <= 0 ? 'unpaid' : paidTotal >= total && total > 0 ? 'paid' : 'partially_paid';
    if (session.status === 'open' && paidTotal > 0) session.status = session.paymentStatus === 'paid' ? 'paid' : 'payment_pending';
    if (session.status === 'paid' && session.paymentStatus !== 'paid') session.status = 'payment_pending';
    const latestPayment = payments
      .slice()
      .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime())
      .pop();
    const saved = await sessionRepo.save(session);
    await this.syncDiningSessionOrderPayments(hotelId, diningSessionId, saved.paymentStatus, latestPayment, manager);
    return saved;
  }

  private async syncDiningSessionOrderPayments(
    hotelId: string,
    diningSessionId: string,
    paymentStatus: FoodOrderPaymentStatus,
    latestPayment?: DiningPayment,
    manager?: EntityManager,
  ) {
    const orderRepo = manager ? manager.getRepository(FoodOrder) : this.orderRepo;
    const orders = await orderRepo.find({ where: { hotelId, diningSessionId } });
    const billableOrders = orders.filter(order => !['cancelled', 'draft'].includes(order.status));
    if (!billableOrders.length) return;

    await Promise.all(billableOrders.map(order => {
      if (order.paymentStatus === paymentStatus) return Promise.resolve(order);
      order.paymentStatus = paymentStatus;
      if (latestPayment && ['partially_paid', 'paid'].includes(paymentStatus)) {
        order.paymentMethod = latestPayment.method as FoodOrderPaymentMethod;
        order.paymentReference = latestPayment.reference;
        order.paymentNote = latestPayment.note;
      }
      return orderRepo.save(order);
    }));
  }

  async listDiningSessions(hotelId: string, query: { status?: DiningSessionStatus; from?: string; to?: string } = {}) {
    const where: any = { hotelId };
    if (query.status) where.status = query.status;
    if (query.from || query.to) {
      where.createdAt = Between(
        query.from ? new Date(query.from) : new Date('2000-01-01T00:00:00.000Z'),
        query.to ? new Date(query.to) : new Date(),
      );
    }
    return this.diningSessionRepo.find({ where, order: { updatedAt: 'DESC', createdAt: 'DESC' }, take: 200 });
  }

  async getDiningSession(hotelId: string, id: string) {
    const session = await this.diningSessionRepo.findOne({ where: { id, hotelId } });
    if (!session) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
    const orders = await this.orderRepo.find({ where: { hotelId, diningSessionId: id }, order: { createdAt: 'ASC' } });
    const orderIds = orders.map(order => order.id);
    const items = orderIds.length ? await this.orderItemRepo.find({ where: { hotelId, orderId: In(orderIds) }, order: { createdAt: 'ASC' } }) : [];
    const itemsByOrderId = items.reduce((map, item) => {
      const rows = map.get(item.orderId) ?? [];
      rows.push(item);
      map.set(item.orderId, rows);
      return map;
    }, new Map<string, FoodOrderItem[]>());
    const [payments, events] = await Promise.all([
      this.diningPaymentRepo.find({ where: { hotelId, diningSessionId: id }, order: { createdAt: 'ASC' } }),
      this.diningEventRepo.find({ where: { hotelId, diningSessionId: id }, order: { createdAt: 'DESC' } }),
    ]);
    return {
      ...session,
      orders: orders.map(order => ({ ...order, items: itemsByOrderId.get(order.id) ?? [] })),
      payments,
      events,
    };
  }

  /** Tìm bill theo mã (dùng cho đối soát). Trả `null` nếu không có. */
  findDiningSessionByCode(hotelId: string, sessionCode: string) {
    return this.diningSessionRepo.findOne({ where: { hotelId, sessionCode } });
  }

  /**
   * Thêm thanh toán vào bill. Chạy trong một transaction DB, khoá dòng bill để hai thanh toán
   * đồng thời không làm sai tổng. Thanh toán QR trùng `reference` (mã giao dịch ngân hàng) trả `duplicate`.
   */
  async addDiningPayment(
    hotelId: string,
    diningSessionId: string,
    data: { amount?: string | number; method?: DiningPaymentMethod; reference?: string; note?: string; actor?: string; allowClosedSession?: boolean },
  ) {
    const result = await this.recordDiningPayment(hotelId, diningSessionId, data);
    if (result.status === 'duplicate') throw new BadRequestException('PAYMENT_ALREADY_RECORDED');
    return this.getDiningSession(hotelId, diningSessionId);
  }

  async recordDiningPayment(
    hotelId: string,
    diningSessionId: string,
    data: { amount?: string | number; method?: DiningPaymentMethod; reference?: string; note?: string; actor?: string; allowClosedSession?: boolean },
  ): Promise<{ status: 'recorded' | 'duplicate'; paymentId?: string }> {
    const method = data.method ?? 'cash';
    const reference = data.reference?.trim() || undefined;
    try {
      return await this.dataSource.transaction(async manager => {
        const session = await manager.getRepository(DiningSession).findOne({
          where: { id: diningSessionId, hotelId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!session) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
        // Tiền đã về tài khoản (webhook) thì vẫn ghi dù bill đã đóng; thao tác tay thì không.
        if (!data.allowClosedSession && ['completed', 'cancelled'].includes(session.status)) {
          throw new BadRequestException('DINING_SESSION_CLOSED');
        }
        const paymentRepo = manager.getRepository(DiningPayment);
        if (method === 'qr' && reference) {
          const existing = await paymentRepo.findOne({ where: { hotelId, method, reference } });
          if (existing) return { status: 'duplicate' as const, paymentId: existing.id };
        }
        const remaining = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
        const amount = Number(data.amount ?? remaining);
        if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
        const payment = await paymentRepo.save(paymentRepo.create({
          hotelId,
          diningSessionId,
          amount: amount.toFixed(2),
          currency: session.currency,
          method,
          reference,
          note: data.note?.trim() || undefined,
          actor: data.actor,
        }));
        await this.addDiningEvent(hotelId, diningSessionId, 'payment.created', {
          paymentId: payment.id,
          amount: payment.amount,
          method: payment.method,
          reference: payment.reference,
        }, data.actor, manager);
        await this.recalculateDiningSessionTotals(hotelId, diningSessionId, manager);
        return { status: 'recorded' as const, paymentId: payment.id };
      });
    } catch (error: any) {
      // Hai request ghi cùng một giao dịch QR đồng thời: unique index chặn bản thứ hai.
      if (error?.code === '23505' && method === 'qr') return { status: 'duplicate' };
      throw error;
    }
  }

  async updateDiningSessionStatus(hotelId: string, id: string, status: DiningSessionStatus, actor?: string, note?: string) {
    const session = await this.diningSessionRepo.findOne({ where: { id, hotelId } });
    if (!session) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
    if (status === 'completed' && session.paymentStatus !== 'paid') throw new BadRequestException('DINING_SESSION_PAYMENT_REQUIRED');
    const fromStatus = session.status;
    session.status = status;
    const saved = await this.diningSessionRepo.save(session);
    await this.addDiningEvent(hotelId, id, 'session.status_changed', { fromStatus, toStatus: status, note }, actor);
    return saved;
  }

  /** Token bill trả cho khách lúc tạo order; dùng ở header `X-Guest-Token`. */
  guestTokenForSession(diningSessionId: string) {
    return createDiningGuestToken(diningSessionId);
  }

  /** Trả id bill nếu guest token hợp lệ. */
  resolveGuestToken(token?: string) {
    return verifyDiningGuestToken(token);
  }

  /**
   * Khách chỉ xem được bill của mình:
   * - có guest token đúng của bill đó; hoặc
   * - dùng key gắn cố định với phòng/bàn và bill do chính key đó tạo.
   * Không còn nhận `tableCode`/`sessionId` trên query làm bằng chứng sở hữu.
   */
  private canGuestAccessSession(session: Pick<DiningSession, 'id' | 'sourceApiKeyId'>, actor: GuestActor) {
    if (actor.guestToken && verifyDiningGuestToken(actor.guestToken) === session.id) return true;
    return Boolean(actor.locationBound && actor.apiKeyId && session.sourceApiKeyId === actor.apiKeyId);
  }

  async getGuestOrder(hotelId: string, id: string, actor: GuestActor = {}) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    const sessionLike = { id: order.diningSessionId ?? '', sourceApiKeyId: order.metadata?.sourceApiKeyId };
    if (!this.canGuestAccessSession(sessionLike, actor)) throw new NotFoundException('ORDER_NOT_FOUND');
    const full = await this.getOrder(hotelId, id);
    return { ...full, guestPhone: maskPhone(full.guestPhone) };
  }

  async getGuestDiningSession(hotelId: string, id: string, actor: GuestActor = {}) {
    const session = await this.diningSessionRepo.findOne({ where: { id, hotelId } });
    if (!session) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
    if (!this.canGuestAccessSession(session, actor)) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
    const full = await this.getDiningSession(hotelId, id);
    return {
      ...full,
      guestPhone: maskPhone(full.guestPhone),
      orders: full.orders.map(order => ({ ...order, guestPhone: maskPhone(order.guestPhone) })),
      // Sự kiện nội bộ (actor, ghi chú staff) không trả cho khách.
      events: [],
    };
  }

  async listOrders(hotelId: string, query: { status?: FoodOrderStatus; from?: string; to?: string; station?: 'kitchen' | 'bar' | 'all' } = {}) {
    const where: any = { hotelId };
    if (query.status) where.status = query.status;
    if (query.from || query.to) {
      where.createdAt = Between(
        query.from ? new Date(query.from) : new Date('2000-01-01T00:00:00.000Z'),
        query.to ? new Date(query.to) : new Date(),
      );
    }
    const orders = await this.orderRepo.find({ where, order: { createdAt: 'DESC' } });
    const orderIds = orders.map(order => order.id);
    if (!orderIds.length) return [];
    const items = await this.orderItemRepo.find({ where: { hotelId, orderId: In(orderIds) } });
    const itemsByOrderId = items.reduce((map, item) => {
      const rows = map.get(item.orderId) ?? [];
      rows.push(item);
      map.set(item.orderId, rows);
      return map;
    }, new Map<string, FoodOrderItem[]>());
    const ordersWithItems = orders.map(order => ({
      ...order,
      items: (itemsByOrderId.get(order.id) ?? []).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    }));
    if (!query.station || query.station === 'all') return ordersWithItems;
    const matchingOrderIds = new Set(
      items
        .filter(item => this.stationForSnapshot(item.itemSnapshot) === query.station)
        .map(item => item.orderId),
    );
    return ordersWithItems.filter(order => matchingOrderIds.has(order.id));
  }

  async listStaffOrdersInbox(hotelId: string, query: { statusGroup?: 'active' | 'ended' | 'all'; limit?: number } = {}) {
    const activeStatuses: FoodOrderStatus[] = ['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served'];
    const endedStatuses: FoodOrderStatus[] = ['completed', 'cancelled'];
    const limit = Math.min(100, Math.max(1, Number(query.limit ?? 50)));
    const qb = this.orderRepo
      .createQueryBuilder('foodOrder')
      .where('foodOrder.hotelId = :hotelId', { hotelId })
      .orderBy('foodOrder.updatedAt', 'DESC')
      .addOrderBy('foodOrder.createdAt', 'DESC')
      .take(limit);

    if ((query.statusGroup ?? 'active') === 'active') {
      qb.andWhere('foodOrder.status IN (:...statuses)', { statuses: activeStatuses });
    } else if (query.statusGroup === 'ended') {
      qb.andWhere('foodOrder.status IN (:...statuses)', { statuses: endedStatuses });
    }

    const orders = await qb.getMany();
    const orderIds = orders.map(order => order.id);
    const items = orderIds.length
      ? await this.orderItemRepo.find({ where: { hotelId, orderId: In(orderIds) }, order: { createdAt: 'ASC' } })
      : [];
    const itemsByOrderId = items.reduce((map, item) => {
      const rows = map.get(item.orderId) ?? [];
      rows.push(item);
      map.set(item.orderId, rows);
      return map;
    }, new Map<string, FoodOrderItem[]>());
    return orders.map(order => ({
      ...order,
      items: itemsByOrderId.get(order.id) ?? [],
    }));
  }

  async listRecentOrdersForSource(
    hotelId: string,
    filter: { sourceApiKeyId?: string; sessionId?: string; tableCode?: string; endedSinceDays?: number } = {},
  ) {
    if (!filter.sourceApiKeyId && !filter.sessionId && !filter.tableCode) return [];
    const activeStatuses: FoodOrderStatus[] = ['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served'];
    const terminalStatuses: FoodOrderStatus[] = ['completed', 'cancelled'];
    const endedSince = new Date(Date.now() - Math.max(1, Number(filter.endedSinceDays ?? 2)) * 24 * 60 * 60 * 1000);

    const orders = await this.orderRepo
      .createQueryBuilder('foodOrder')
      .where('foodOrder.hotelId = :hotelId', { hotelId })
      .andWhere(new Brackets(source => {
        if (filter.sourceApiKeyId) {
          source.orWhere("foodOrder.metadata ->> 'sourceApiKeyId' = :sourceApiKeyId", { sourceApiKeyId: filter.sourceApiKeyId });
        }
        if (filter.sessionId) {
          source.orWhere("foodOrder.metadata ->> 'sessionId' = :sessionId", { sessionId: filter.sessionId });
        }
        if (filter.tableCode) {
          source.orWhere('foodOrder.tableCode = :tableCode', { tableCode: filter.tableCode });
        }
      }))
      .andWhere(new Brackets(status => {
        status.where('foodOrder.status IN (:...activeStatuses)', { activeStatuses });
        status.orWhere('(foodOrder.status IN (:...terminalStatuses) AND foodOrder.updatedAt >= :endedSince)', {
          terminalStatuses,
          endedSince,
        });
      }))
      .orderBy('foodOrder.updatedAt', 'DESC')
      .addOrderBy('foodOrder.createdAt', 'DESC')
      .take(50)
      .getMany();
    const orderIds = orders.map(order => order.id);
    if (!orderIds.length) return [];
    const items = await this.orderItemRepo.find({ where: { hotelId, orderId: In(orderIds) }, order: { createdAt: 'ASC' } });
    const itemsByOrderId = items.reduce((map, item) => {
      const rows = map.get(item.orderId) ?? [];
      rows.push(item);
      map.set(item.orderId, rows);
      return map;
    }, new Map<string, FoodOrderItem[]>());
    return orders.map(order => ({
      ...order,
      items: itemsByOrderId.get(order.id) ?? [],
    }));
  }

  async updateOrderStatus(hotelId: string, id: string, status: FoodOrderStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    if (order.status === 'completed' || order.status === 'cancelled') return order;
    if (status === 'completed' && order.paymentStatus !== 'paid') {
      throw new BadRequestException('ORDER_PAYMENT_REQUIRED');
    }
    const fromStatus = order.status;
    order.status = status;
    if (metadataPatch && Object.keys(metadataPatch).length) {
      order.metadata = {
        ...(order.metadata ?? {}),
        ...metadataPatch,
      };
    }
    const transitionNote = `Chuyển trạng thái: ${fromStatus} → ${status}${note?.trim() ? ` - ${note.trim()}` : ''}`;
    order.note = [order.note?.trim(), transitionNote].filter(Boolean).join('\n');
    const saved = await this.orderRepo.save(order);
    await this.statusLogRepo.save(this.statusLogRepo.create({ hotelId, orderId: id, fromStatus, toStatus: status, note: note?.trim() || transitionNote, actor }));
    if (order.diningSessionId) {
      await this.addDiningEvent(hotelId, order.diningSessionId, 'order.status_changed', { orderId: id, orderCode: order.orderCode, fromStatus, toStatus: status, note }, actor);
      await this.recalculateDiningSessionTotals(hotelId, order.diningSessionId);
    }
    return saved;
  }

  async cancelGuestOrder(hotelId: string, id: string, reason?: string, actor?: string) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    if (!['draft', 'submitted'].includes(order.status)) {
      throw new BadRequestException('ORDER_CANNOT_BE_CANCELLED');
    }
    const fromStatus = order.status;
    order.status = 'cancelled';
    const transitionNote = `Khách huỷ order${reason?.trim() ? ` - ${reason.trim()}` : ''}`;
    order.note = [order.note?.trim(), transitionNote].filter(Boolean).join('\n');
    const saved = await this.orderRepo.save(order);
    await this.statusLogRepo.save(this.statusLogRepo.create({
      hotelId,
      orderId: id,
      fromStatus,
      toStatus: 'cancelled',
      note: reason?.trim() || transitionNote,
      actor: actor ?? 'guest',
    }));
    if (order.diningSessionId) {
      await this.addDiningEvent(hotelId, order.diningSessionId, 'order.cancelled', { orderId: id, orderCode: order.orderCode, reason }, actor ?? 'guest');
      await this.recalculateDiningSessionTotals(hotelId, order.diningSessionId);
    }
    return this.getOrder(hotelId, saved.id);
  }

  async updateOrderPaymentStatus(
    hotelId: string,
    id: string,
    paymentStatus: FoodOrderPaymentStatus,
    note?: string,
    actor?: string,
    payment?: { method?: FoodOrderPaymentMethod; reference?: string; paymentNote?: string },
  ) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    const fromStatus = order.paymentStatus ?? 'unpaid';
    order.paymentStatus = paymentStatus;
    if (payment?.method !== undefined) order.paymentMethod = payment.method || undefined;
    if (payment?.reference !== undefined) order.paymentReference = payment.reference?.trim() || undefined;
    if (payment?.paymentNote !== undefined) order.paymentNote = payment.paymentNote?.trim() || undefined;
    const paymentDetails = [
      payment?.method ? `method=${payment.method}` : '',
      payment?.reference?.trim() ? `ref=${payment.reference.trim()}` : '',
      payment?.paymentNote?.trim() ? `note=${payment.paymentNote.trim()}` : '',
    ].filter(Boolean).join(', ');
    const transitionNote = `Thanh toán: ${fromStatus} → ${paymentStatus}${paymentDetails ? ` (${paymentDetails})` : ''}${note?.trim() ? ` - ${note.trim()}` : ''}`;
    order.note = [order.note?.trim(), transitionNote].filter(Boolean).join('\n');
    const saved = await this.orderRepo.save(order);
    await this.statusLogRepo.save(this.statusLogRepo.create({
      hotelId,
      orderId: id,
      fromStatus: `payment:${fromStatus}`,
      toStatus: `payment:${paymentStatus}`,
      note: note?.trim() || transitionNote,
      actor,
    }));
    return saved;
  }

  async getReport(hotelId: string, from?: string, to?: string) {
    const orders = await this.listOrders(hotelId, { from, to });
    const byStatus = orders.reduce<Record<string, number>>((acc, order) => {
      acc[order.status] = (acc[order.status] ?? 0) + 1;
      return acc;
    }, {});
    const totalRevenue = orders
      .filter(order => order.paymentStatus === 'paid')
      .reduce((sum, order) => sum + Number(order.total ?? 0), 0);
    const itemSalesMap = new Map<string, {
      itemId: string;
      name: string | Record<string, string>;
      sku?: string;
      quantity: number;
      revenue: number;
      orderCount: number;
    }>();
    orders
      .filter(order => !['cancelled', 'draft'].includes(order.status))
      .forEach(order => {
        const countedItems = new Set<string>();
        (order.items ?? []).forEach(item => {
          const key = item.itemId;
          const snapshot = item.itemSnapshot ?? {};
          const current = itemSalesMap.get(key) ?? {
            itemId: key,
            name: snapshot.name ?? key,
            sku: snapshot.sku,
            quantity: 0,
            revenue: 0,
            orderCount: 0,
          };
          current.quantity += Number(item.quantity ?? 0);
          current.revenue += Number(item.lineTotal ?? 0);
          if (!countedItems.has(key)) {
            current.orderCount += 1;
            countedItems.add(key);
          }
          itemSalesMap.set(key, current);
        });
      });
    const itemSales = Array.from(itemSalesMap.values())
      .sort((left, right) => right.quantity - left.quantity || right.revenue - left.revenue);
    return { totalOrders: orders.length, totalRevenue, byStatus, itemSales };
  }

  private isMenuActiveNow(menu: FoodMenu, now = new Date(), timezone?: string) {
    const schedule = menu.schedule ?? {};
    // Lịch menu theo giờ của khách sạn, không theo múi giờ máy chủ.
    const clock = zonedClock(now, timezone);
    const dayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][clock.dayIndex];
    const enabledDays = Array.isArray(schedule.days) ? schedule.days : [];
    if (enabledDays.length && !enabledDays.includes(dayKey)) return false;

    const windows = Array.isArray(schedule.timeWindows) && schedule.timeWindows.length
      ? schedule.timeWindows
      : menu.serviceWindow
        ? [{ from: menu.serviceWindow.split('-')[0], to: menu.serviceWindow.split('-')[1] }]
        : [];
    if (!windows.length) return true;

    const minutes = clock.hours * 60 + clock.minutes;
    return windows.some(window => this.isMinuteInWindow(minutes, window.from, window.to));
  }

  private isMinuteInWindow(currentMinutes: number, from?: string, to?: string) {
    const start = this.timeTextToMinutes(from);
    const end = this.timeTextToMinutes(to);
    if (start === null || end === null) return true;
    if (start <= end) return currentMinutes >= start && currentMinutes <= end;
    return currentMinutes >= start || currentMinutes <= end;
  }

  private timeTextToMinutes(value?: string) {
    if (!value) return null;
    const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    return Math.min(23, Number(match[1])) * 60 + Math.min(59, Number(match[2]));
  }
}
