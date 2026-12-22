import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Brackets, DataSource, EntityManager, In, Repository } from 'typeorm';
import { FoodCategory } from './entities/food-category.entity';
import { FoodItem } from './entities/food-item.entity';
import { FoodMenu, FoodMenuEntry } from './entities/food-menu.entity';
import { FoodOrder, FoodOrderItem, FoodOrderPaymentMethod, FoodOrderPaymentStatus, FoodOrderStatus, FoodOrderStatusLog } from './entities/food-order.entity';
import { FoodPromotionRule } from './entities/food-promotion.entity';
import { RestaurantTable } from './entities/restaurant-table.entity';
import { DiningBillingSnapshot, DiningPayment, DiningPaymentKind, DiningPaymentMethod, DiningSession, DiningSessionEvent, DiningSessionStatus } from './entities/dining-session.entity';
import { createDiningGuestToken, generateRestaurantCode, maskPhone, signTableQr, verifyDiningGuestToken, verifyTableQr, zonedClock } from './restaurant-utils';
import { computeBill, normalizeBillingSettings, RestaurantBillingSettings, roundMoney, zonedRange } from './restaurant-billing';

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
  /** `hotel.settings.restaurant.billing`; chụp vào bill khi bill được tạo (Q29). */
  billing?: RestaurantBillingSettings | null;
  /** Chỉ truyền cho order bàn do khách tự đặt (Q25/T2). */
  tableOrderingMode?: TableOrderingMode;
};

/**
 * Cách khách gọi món tại bàn (Q25), `hotel.settings.restaurant.tableOrderingMode`:
 * - `confirm_first_order` (mặc định, T2): khách tự mở bill; order đầu tiên của bill chờ staff xác nhận (`draft`),
 *   các order sau của bill đã xác nhận vào thẳng bếp;
 * - `staff_open` (T1): staff phải mở bàn trước, chưa mở thì `TABLE_NOT_OPEN`;
 * - `open` (T3): không cần xác nhận.
 */
export type TableOrderingMode = 'staff_open' | 'confirm_first_order' | 'open';

export function normalizeTableOrderingMode(value?: string | null): TableOrderingMode {
  return value === 'staff_open' || value === 'open' ? value : 'confirm_first_order';
}

/**
 * Thứ tự trạng thái order. Chỉ được đi tới (có thể bỏ bước), không quay lui.
 * `cancelled` được từ mọi trạng thái chưa kết thúc. `completed`/`cancelled` là trạng thái cuối.
 */
const ORDER_STATUS_SEQUENCE: FoodOrderStatus[] = ['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served', 'completed'];
const TERMINAL_ORDER_STATUSES: FoodOrderStatus[] = ['completed', 'cancelled'];
const GUEST_CANCELLABLE_STATUSES: FoodOrderStatus[] = ['draft', 'submitted'];

export function canTransitionOrderStatus(from: FoodOrderStatus, to: FoodOrderStatus) {
  if (TERMINAL_ORDER_STATUSES.includes(from)) return false;
  if (to === 'cancelled') return true;
  const fromIndex = ORDER_STATUS_SEQUENCE.indexOf(from);
  const toIndex = ORDER_STATUS_SEQUENCE.indexOf(to);
  return fromIndex >= 0 && toIndex > fromIndex;
}

export type RecordDiningPaymentInput = {
  amount?: string | number;
  method?: DiningPaymentMethod;
  reference?: string;
  note?: string;
  actor?: string;
  allowClosedSession?: boolean;
  /**
   * Nếu tiền nhận thiếu so với số còn phải trả nhưng phần thiếu ≤ giá trị này (tolerance),
   * ghi thêm một dòng `adjustment` cho phần thiếu để bill thành đã trả.
   */
  writeOffShortfallUpTo?: number;
  /** Thu tay (staff): từ chối nếu số tiền vượt số còn phải trả lúc đã khoá bill → `PAYMENT_EXCEEDS_BALANCE`. */
  rejectOverBalance?: boolean;
  metadata?: Record<string, any>;
};

export type RecordDiningPaymentResult = {
  status: 'recorded' | 'duplicate';
  paymentId?: string;
  /** Số còn phải trả của bill ngay trước khi ghi khoản này (đọc trong cùng transaction có khoá). */
  remainingBefore?: number;
  /** Phần thiếu đã ghi điều chỉnh (nếu có). */
  writtenOff?: number;
};

/** Promotion hết lượt/ngân sách giữa lúc tính và lúc ghi: tính lại order không có promotion này. */
class PromotionExhaustedError extends Error {
  constructor(readonly promotionId: string) {
    super('PROMOTION_EXHAUSTED');
  }
}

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
    this.assertItemOptionsValid(data.options);
    return this.itemRepo.save(this.itemRepo.create({ ...data, hotelId }));
  }

  async updateItem(hotelId: string, id: string, data: Partial<FoodItem>) {
    this.assertItemOptionsValid(data.options);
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

  private async resolvePromotions(
    hotelId: string,
    subtotal: number,
    data: Partial<FoodOrder>,
    lines: OrderLineBuild[],
    timezone?: string,
    excludedIds: Set<string> = new Set(),
  ) {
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
      .filter(rule => !excludedIds.has(rule.id))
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

  /**
   * Cộng lượt dùng và ngân sách bằng một câu UPDATE có điều kiện, nên hai order đồng thời
   * không vượt `usageLimit`/`budgetLimit`. Không còn chỗ thì ném PromotionExhaustedError.
   */
  private async claimPromotionUsage(manager: EntityManager, hotelId: string, application: PromotionApplication) {
    const amount = Number(application.discountTotal ?? 0);
    const numericLimit = (key: string) => `(CASE WHEN ("limits"->>'${key}') ~ '^[0-9]+(\\.[0-9]+)?$' THEN ("limits"->>'${key}')::numeric ELSE 0 END)`;
    const result = await manager
      .createQueryBuilder()
      .update(FoodPromotionRule)
      .set({
        usageCount: () => '"usageCount" + 1',
        budgetUsed: () => '"budgetUsed" + :amount',
      })
      .where('id = :id AND "hotelId" = :hotelId', { id: application.id, hotelId })
      .andWhere(`(${numericLimit('usageLimit')} <= 0 OR "usageCount" < ${numericLimit('usageLimit')})`)
      .andWhere(`(${numericLimit('budgetLimit')} <= 0 OR "budgetUsed" + :amount <= ${numericLimit('budgetLimit')} + 0.005)`)
      .setParameters({ amount })
      .execute();
    if (!result.affected) throw new PromotionExhaustedError(application.id);
  }

  /** Hoàn lượt dùng và ngân sách khi order bị huỷ. Chỉ gọi một lần cho mỗi order (sau cập nhật trạng thái có điều kiện). */
  private async releasePromotionUsage(manager: EntityManager, hotelId: string, order: FoodOrder) {
    const applications: PromotionApplication[] = Array.isArray(order.metadata?.promotionApplications) ? order.metadata.promotionApplications : [];
    if (!applications.length || order.metadata?.promotionReleasedAt) return;
    for (const application of applications) {
      await manager
        .createQueryBuilder()
        .update(FoodPromotionRule)
        .set({
          usageCount: () => 'GREATEST(0, "usageCount" - 1)',
          budgetUsed: () => 'GREATEST(0, "budgetUsed" - :amount)',
        })
        .where('id = :id AND "hotelId" = :hotelId', { id: application.id, hotelId })
        .setParameters({ amount: Number(application.discountTotal ?? 0) })
        .execute();
    }
    await manager.getRepository(FoodOrder).update(
      { id: order.id, hotelId },
      { metadata: { ...(order.metadata ?? {}), promotionReleasedAt: new Date().toISOString() } as any },
    );
  }

  findTableByCode(hotelId: string, tableCode: string) {
    return this.tableRepo.findOne({ where: { hotelId, tableCode, status: 'active' } });
  }

  /** Tham số in lên QR bàn: không có API key, chỉ hotel + bàn + version + chữ ký. */
  async getTableQrLink(hotelId: string, tableId: string) {
    const table = await this.tableRepo.findOne({ where: { id: tableId, hotelId } });
    if (!table) throw new NotFoundException('TABLE_NOT_FOUND');
    const version = table.qrVersion ?? 1;
    return { hotelId, tableCode: table.tableCode, v: version, sig: signTableQr(hotelId, table.tableCode, version) };
  }

  /** Vô hiệu mọi QR đã in của bàn (tăng version) và trả tham số QR mới. */
  async rotateTableQr(hotelId: string, tableId: string) {
    const table = await this.tableRepo.findOne({ where: { id: tableId, hotelId } });
    if (!table) throw new NotFoundException('TABLE_NOT_FOUND');
    await this.tableRepo.update({ id: tableId, hotelId }, { qrVersion: (table.qrVersion ?? 1) + 1 });
    return this.getTableQrLink(hotelId, tableId);
  }

  /** Kiểm QR bàn khách quét. Sai chữ ký, QR cũ hoặc bàn không hoạt động → `TABLE_QR_INVALID`. */
  async resolveTableQr(hotelId: string, tableCode: string, version: number, signature?: string) {
    const table = await this.findTableByCode(hotelId, tableCode);
    const valid = table
      && Number(version) === (table.qrVersion ?? 1)
      && verifyTableQr(hotelId, tableCode, Number(version), signature);
    if (!valid) throw new BadRequestException('TABLE_QR_INVALID');
    return table;
  }

  /**
   * Staff mở bàn (bắt buộc với `staff_open`, dùng được với mọi chế độ): tạo bill bàn đã xác nhận,
   * hoặc xác nhận bill đang mở của bàn. Order của khách vào bill này đi thẳng vào bếp.
   */
  async openTableSession(hotelId: string, tableId: string, input: { actor?: string; billing?: RestaurantBillingSettings | null } = {}) {
    const table = await this.tableRepo.findOne({ where: { id: tableId, hotelId, status: 'active' } });
    if (!table) throw new NotFoundException('TABLE_NOT_FOUND');
    const sessionId = await this.dataSource.transaction(async manager => {
      const sessionRepo = manager.getRepository(DiningSession);
      const existing = await sessionRepo
        .createQueryBuilder('session')
        .where('session.hotelId = :hotelId', { hotelId })
        .andWhere('session.tableCode = :tableCode', { tableCode: table.tableCode })
        .andWhere('session.status IN (:...statuses)', { statuses: ['open', 'payment_pending'] })
        .orderBy('session.updatedAt', 'DESC')
        .getOne();
      const session = existing ?? await this.createDiningSession(
        hotelId,
        { tableCode: table.tableCode, source: 'staff', metadata: { fulfillmentType: 'table' } } as Partial<FoodOrder>,
        { billing: input.billing },
        manager,
      );
      await this.markTableSessionConfirmed(manager, hotelId, session.id, input.actor);
      return session.id;
    });
    return this.getDiningSession(hotelId, sessionId);
  }

  private async markTableSessionConfirmed(manager: EntityManager, hotelId: string, diningSessionId: string, actor?: string) {
    const sessionRepo = manager.getRepository(DiningSession);
    const session = await sessionRepo.findOne({ where: { id: diningSessionId, hotelId } });
    if (!session || session.metadata?.tableConfirmedAt) return;
    session.metadata = { ...(session.metadata ?? {}), tableConfirmedAt: new Date().toISOString(), tableConfirmedBy: actor };
    await sessionRepo.save(session);
    await this.addDiningEvent(hotelId, diningSessionId, 'table.confirmed', {}, actor, manager);
  }

  /**
   * Bảng bàn cho staff: mỗi bàn đang hoạt động kèm bill đang mở (nếu có), số order chờ xác nhận
   * và thời điểm hoạt động cuối (đổi khi có order/thanh toán mới).
   */
  async listTableBoard(hotelId: string) {
    const tables = await this.tableRepo.find({ where: { hotelId, status: 'active' }, order: { area: 'ASC', tableCode: 'ASC' } });
    const sessions = tables.length
      ? await this.diningSessionRepo.find({
          where: { hotelId, tableCode: In(tables.map(table => table.tableCode)), status: In(['open', 'payment_pending']) },
          order: { updatedAt: 'DESC' },
        })
      : [];
    const sessionByTable = new Map<string, DiningSession>();
    for (const session of sessions) {
      if (session.tableCode && !sessionByTable.has(session.tableCode)) sessionByTable.set(session.tableCode, session);
    }
    const draftCounts = new Map<string, number>();
    const sessionIds = Array.from(sessionByTable.values()).map(session => session.id);
    if (sessionIds.length) {
      const drafts = await this.orderRepo.find({ where: { hotelId, diningSessionId: In(sessionIds), status: 'draft' } });
      for (const order of drafts) {
        if (order.diningSessionId) draftCounts.set(order.diningSessionId, (draftCounts.get(order.diningSessionId) ?? 0) + 1);
      }
    }
    return tables.map(table => {
      const session = sessionByTable.get(table.tableCode);
      return {
        id: table.id,
        tableCode: table.tableCode,
        label: table.label,
        area: table.area,
        seats: table.seats,
        session: session
          ? {
              id: session.id,
              sessionCode: session.sessionCode,
              status: session.status,
              paymentStatus: session.paymentStatus,
              confirmed: Boolean(session.metadata?.tableConfirmedAt),
              openedAt: session.createdAt,
              lastActivityAt: session.updatedAt,
              total: session.total,
              currency: session.currency,
              balance: this.sessionBalance(session),
              draftOrders: draftCounts.get(session.id) ?? 0,
              idleWarnedAt: session.metadata?.idleWarnedAt ?? null,
            }
          : null,
      };
    });
  }

  /**
   * Bill bàn đang mở mà không có hoạt động (order/thanh toán) từ trước `before` và chưa được cảnh báo
   * cho lần hoạt động cuối này. Dùng cho cron cảnh báo bàn mở quá lâu; không tự đóng bill.
   */
  listIdleTableSessions(before: Date, limit = 200) {
    return this.diningSessionRepo
      .createQueryBuilder('session')
      .where('session.status IN (:...statuses)', { statuses: ['open', 'payment_pending'] })
      .andWhere('session.tableCode IS NOT NULL')
      .andWhere('session.updatedAt < :before', { before })
      .orderBy('session.updatedAt', 'ASC')
      .take(limit)
      .getMany()
      .then(sessions => sessions.filter(session => session.metadata?.idleWarnedActivityAt !== new Date(session.updatedAt).toISOString()));
  }

  /** Đánh dấu đã cảnh báo, giữ nguyên `updatedAt` để mốc "hoạt động cuối" không bị đổi bởi chính cảnh báo. */
  async markTableSessionIdleWarned(session: DiningSession) {
    const activityAt = new Date(session.updatedAt);
    await this.diningSessionRepo.update(
      { id: session.id, hotelId: session.hotelId },
      {
        metadata: { ...(session.metadata ?? {}), idleWarnedAt: new Date().toISOString(), idleWarnedActivityAt: activityAt.toISOString() } as any,
        updatedAt: activityAt,
      },
    );
  }

  private async findOrCreateDiningSession(hotelId: string, data: Partial<FoodOrder>, options: CreateOrderOptions, manager: EntityManager) {
    const sessionRepo = manager.getRepository(DiningSession);
    const lockOpen = async (id: string) => {
      // Khoá dòng bill tới hết transaction; bill vừa bị đóng thì không gộp vào.
      const locked = await sessionRepo.findOne({ where: { id, hotelId }, lock: { mode: 'pessimistic_write' } });
      return locked && ['open', 'payment_pending'].includes(locked.status) ? locked : null;
    };
    const metadata = data.metadata ?? {};
    // Chỉ gộp vào bill do server xác thực (guest token), không nhận diningSessionId từ client.
    if (options.joinDiningSessionId) {
      const existing = await lockOpen(options.joinDiningSessionId);
      if (existing) return existing;
    }

    const qb = sessionRepo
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
      return this.createDiningSession(hotelId, data, options, manager);
    } else if (metadata.sessionId) {
      qb.andWhere('session.sourceSessionId = :sessionId', { sessionId: metadata.sessionId });
    } else if (metadata.sourceApiKeyId) {
      qb.andWhere('session.sourceApiKeyId = :sourceApiKeyId', { sourceApiKeyId: metadata.sourceApiKeyId });
    } else {
      return this.createDiningSession(hotelId, data, options, manager);
    }

    const found = await qb.orderBy('session.updatedAt', 'DESC').getOne();
    const existing = found ? await lockOpen(found.id) : null;
    if (existing) return existing;
    // T1: bàn phải được staff mở trước.
    if (data.tableCode && options.tableOrderingMode === 'staff_open') throw new BadRequestException('TABLE_NOT_OPEN');
    return this.createDiningSession(hotelId, data, options, manager);
  }

  private async createDiningSession(hotelId: string, data: Partial<FoodOrder>, options: CreateOrderOptions, manager: EntityManager) {
    const sessionRepo = manager.getRepository(DiningSession);
    const metadata = data.metadata ?? {};
    const session = await sessionRepo.save(sessionRepo.create({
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
      billingSnapshot: normalizeBillingSettings(options.billing),
      metadata: {
        sourceApiKeyLabel: metadata.sourceApiKeyLabel,
        sourceApiKeyType: metadata.sourceApiKeyType,
        fulfillmentType: metadata.fulfillmentType,
        roomVerified: metadata.roomVerified,
      },
    }));
    await this.addDiningEvent(hotelId, session.id, 'session.created', { sessionCode: session.sessionCode }, 'system', manager);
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
        .filter(item => item.enabled && item.available && itemIds.includes(item.id) && this.comboChildrenAvailable(item, itemsById))
        .map(item => [item.id, item]),
    );
    const unavailableItemIds = Array.from(new Set(itemIds.filter(id => !purchasableItemsById.has(id))));
    if (unavailableItemIds.length) {
      // Từ chối cả order và báo rõ món nào không bán được (kể cả combo có món con hết hàng).
      throw new BadRequestException({ message: 'ITEMS_UNAVAILABLE', itemIds: unavailableItemIds });
    }
    await this.assertItemsOrderableFromMenus(hotelId, itemsInput, menuEntriesByKey, options.timezone);
    const orderLines = itemsInput
      .map(input => this.buildOrderLine(input, purchasableItemsById, categoriesById, menuEntriesByKey))
      .filter(Boolean) as OrderLineBuild[];
    if (!orderLines.length) throw new BadRequestException('ORDER_EMPTY');
    const subtotal = orderLines.reduce((sum, line) => sum + line.lineTotal, 0);

    // Promotion bị người khác dùng hết giữa chừng thì tính lại không có nó (mỗi vòng loại ít nhất một promotion).
    const excludedPromotionIds = new Set<string>();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const promotionResult = await this.resolvePromotions(hotelId, subtotal, data, orderLines, options.timezone, excludedPromotionIds);
      try {
        const orderId = await this.dataSource.transaction(manager => this.persistOrder(manager, hotelId, data, options, {
          orderLines,
          itemsById,
          categoriesById,
          menuIds,
          menuSnapshots,
          subtotal,
          promotionResult,
        }));
        return this.getOrder(hotelId, orderId);
      } catch (error) {
        if (error instanceof PromotionExhaustedError) {
          excludedPromotionIds.add(error.promotionId);
          continue;
        }
        throw error;
      }
    }
    throw new BadRequestException('PROMOTION_UNAVAILABLE');
  }

  /** Ghi order, món, log, sự kiện, lượt dùng promotion và tổng bill trong một transaction DB. */
  private async persistOrder(
    manager: EntityManager,
    hotelId: string,
    data: Partial<FoodOrder> & { items?: OrderItemInput[] },
    options: CreateOrderOptions,
    build: {
      orderLines: OrderLineBuild[];
      itemsById: Map<string, FoodItem>;
      categoriesById: Map<string, FoodCategory>;
      menuIds: string[];
      menuSnapshots: Array<Record<string, any>>;
      subtotal: number;
      promotionResult: { discountTotal: number; applications: PromotionApplication[]; maxTotalDiscount: number };
    },
  ) {
    const { orderLines, itemsById, categoriesById, menuIds, menuSnapshots, subtotal, promotionResult } = build;
    const orderRepo = manager.getRepository(FoodOrder);
    const orderItemRepo = manager.getRepository(FoodOrderItem);
    const statusLogRepo = manager.getRepository(FoodOrderStatusLog);
    const diningSession = await this.findOrCreateDiningSession(hotelId, data, options, manager);
    const discountTotal = Math.max(0, Math.min(subtotal, Number(data.discountTotal ?? promotionResult.discountTotal ?? 0)));
    const total = subtotal - discountTotal;
    const rawStatus = (data as any).status;
    // T2: bill bàn chưa được staff xác nhận thì order chờ xác nhận (`draft`), chưa vào bếp và chưa tính vào bill.
    const awaitingTableConfirmation = Boolean(
      data.tableCode && options.tableOrderingMode === 'confirm_first_order' && !diningSession.metadata?.tableConfirmedAt,
    );

    const order = await orderRepo.save(orderRepo.create({
      ...data,
      hotelId,
      diningSessionId: diningSession.id,
      orderCode: generateRestaurantCode('FO'),
      status: awaitingTableConfirmation ? 'draft' : rawStatus === 'paid' ? 'completed' : rawStatus ?? 'submitted',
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
        awaitingTableConfirmation: awaitingTableConfirmation || undefined,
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

    const orderItems = orderLines.map(line => orderItemRepo.create({
      hotelId,
      orderId: order.id,
      itemId: line.item.id,
      itemSnapshot: {
        ...this.buildOrderItemSnapshot(line.item, itemsById, categoriesById),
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
    }));

    await orderItemRepo.save(orderItems);
    await statusLogRepo.save(statusLogRepo.create({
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
    }, data.metadata?.actor ?? data.metadata?.sourceApiKeyLabel ?? 'guest', manager);
    for (const application of promotionResult.applications) {
      await this.claimPromotionUsage(manager, hotelId, application);
    }
    await this.recalculateDiningSessionTotals(hotelId, diningSession.id, manager);
    return order.id;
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

  /**
   * Kiểm option khách chọn (C4):
   * - nhóm `required` phải có ít nhất một giá trị (tính cả mặc định) → `OPTION_REQUIRED`;
   * - nhóm `single` chỉ một giá trị → `OPTION_SINGLE_ONLY`;
   * - giá trị không có trong nhóm → `OPTION_INVALID`;
   * - `priceDelta` âm hoặc không phải số coi như 0 (admin đã chặn khi lưu).
   */
  private resolveAppliedOptions(item: FoodItem, selectedOptions: Record<string, any>) {
    const groups = this.modifierGroupsForItem(item);
    return groups.flatMap(group => {
      const rawValue = selectedOptions?.[group.key];
      const values = (Array.isArray(rawValue) ? rawValue : rawValue !== undefined && rawValue !== null && rawValue !== '' ? [rawValue] : [])
        .map(String);
      const uniqueValues = Array.from(new Set(values));
      const defaults = uniqueValues.length ? [] : (group.options ?? []).filter(option => option.default).map(option => option.value);
      const chosen = [...uniqueValues, ...defaults];
      const fail = (message: string) => new BadRequestException({ message, itemId: item.id, group: group.key });
      if (group.type === 'single' && chosen.length > 1) throw fail('OPTION_SINGLE_ONLY');
      if (group.required && !chosen.length) throw fail('OPTION_REQUIRED');
      return chosen.map(value => {
        const option = (group.options ?? []).find(candidate => String(candidate.value) === value);
        if (!option) throw fail('OPTION_INVALID');
        const delta = Number(option.priceDelta ?? 0);
        return {
          ...option,
          priceDelta: Number.isFinite(delta) && delta > 0 ? delta : 0,
          groupKey: group.key,
          groupLabel: group.label,
        };
      });
    });
  }

  /** Combo chỉ bán được khi mọi món con bắt buộc còn bán. */
  private comboChildrenAvailable(item: FoodItem, itemsById: Map<string, FoodItem>) {
    if (item.type !== 'combo') return true;
    return ((item.comboItems ?? []) as ComboItemInput[])
      .filter(combo => combo.required !== false)
      .every(combo => {
        const child = itemsById.get(combo.itemId);
        return Boolean(child && child.enabled && child.available);
      });
  }

  /** Admin không được lưu option có `priceDelta` âm hoặc không phải số. */
  private assertItemOptionsValid(options?: Record<string, any>) {
    if (!options) return;
    const groups = [
      ...(Array.isArray(options.sizes) ? [{ options: options.sizes }] : []),
      ...(Array.isArray(options.toppings) ? [{ options: options.toppings }] : []),
      ...(Array.isArray(options.groups) ? options.groups : []),
    ];
    for (const group of groups) {
      for (const option of Array.isArray(group?.options) ? group.options : []) {
        if (option?.priceDelta === undefined || option?.priceDelta === null || option?.priceDelta === '') continue;
        const delta = Number(option.priceDelta);
        if (!Number.isFinite(delta) || delta < 0) throw new BadRequestException('INVALID_OPTION_PRICE');
      }
    }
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

  /**
   * Tính lại tổng bill từ các order và các dòng thanh toán. Gọi trong transaction đã khoá dòng bill
   * (createOrder, recordDiningPayment, đổi trạng thái order) để hai thao tác đồng thời không ghi đè nhau.
   */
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
    const bill = computeBill({
      subtotal: billableOrders.reduce((sum, order) => sum + Number(order.subtotal ?? 0), 0),
      discountTotal: billableOrders.reduce((sum, order) => sum + Number(order.discountTotal ?? 0), 0),
      snapshot: session.billingSnapshot,
      currency: session.currency,
    });
    const total = bill.total;
    const paidTotal = roundMoney(payments.reduce((sum, payment) => sum + Number(payment.amount ?? 0), 0), session.currency);
    const hasRefund = payments.some(payment => payment.kind === 'refund');
    session.subtotal = bill.subtotal.toFixed(2);
    session.discountTotal = bill.discountTotal.toFixed(2);
    session.serviceChargeTotal = bill.serviceChargeTotal.toFixed(2);
    session.vatTotal = bill.vatTotal.toFixed(2);
    session.roundingTotal = bill.roundingTotal.toFixed(2);
    session.total = total.toFixed(2);
    session.paidTotal = paidTotal.toFixed(2);
    session.paymentStatus = paidTotal <= 0
      ? (hasRefund ? 'refunded' : 'unpaid')
      : paidTotal >= total && total > 0 ? 'paid' : 'partially_paid';
    if (session.status === 'open' && paidTotal > 0) session.status = session.paymentStatus === 'paid' ? 'paid' : 'payment_pending';
    if (session.status === 'payment_pending' && session.paymentStatus === 'paid') session.status = 'paid';
    if (session.status === 'paid' && session.paymentStatus !== 'paid') session.status = paidTotal > 0 ? 'payment_pending' : 'open';
    const latestPayment = payments
      .filter(payment => payment.kind !== 'refund')
      .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime())
      .pop();
    const saved = await sessionRepo.save(session);
    await this.syncDiningSessionOrderPayments(hotelId, diningSessionId, saved.paymentStatus, latestPayment, manager);
    return saved;
  }

  /** Chạy `work` trong transaction đã khoá dòng bill (`SELECT ... FOR UPDATE`). */
  private withLockedSession<T>(hotelId: string, diningSessionId: string, work: (manager: EntityManager, session: DiningSession) => Promise<T>) {
    return this.dataSource.transaction(async manager => {
      const session = await manager.getRepository(DiningSession).findOne({
        where: { id: diningSessionId, hotelId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
      return work(manager, session);
    });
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
      balance: this.sessionBalance(session),
      orders: orders.map(order => ({ ...order, items: itemsByOrderId.get(order.id) ?? [] })),
      payments,
      events,
    };
  }

  /** Còn phải trả và tiền thừa của bill (thừa thì cần hoàn hoặc tra soát). */
  sessionBalance(session: Pick<DiningSession, 'total' | 'paidTotal' | 'currency'>) {
    const diff = roundMoney(Number(session.total ?? 0) - Number(session.paidTotal ?? 0), session.currency);
    return { remaining: Math.max(0, diff), overpaid: Math.max(0, -diff) };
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

  /**
   * Ghi một khoản thu vào bill, đúng số tiền thực nhận (Q28: thiếu thì bill trả một phần, thừa thì bill hiện tiền thừa).
   * Chạy trong transaction có khoá dòng bill. Thanh toán QR trùng `reference` (mã giao dịch ngân hàng) trả `duplicate`.
   */
  async recordDiningPayment(hotelId: string, diningSessionId: string, data: RecordDiningPaymentInput): Promise<RecordDiningPaymentResult> {
    const method = data.method ?? 'cash';
    const reference = data.reference?.trim() || undefined;
    try {
      return await this.withLockedSession(hotelId, diningSessionId, async (manager, session) => {
        // Tiền đã về tài khoản (webhook) thì vẫn ghi dù bill đã đóng; thao tác tay thì không.
        if (!data.allowClosedSession && ['completed', 'cancelled'].includes(session.status)) {
          throw new BadRequestException('DINING_SESSION_CLOSED');
        }
        const paymentRepo = manager.getRepository(DiningPayment);
        if (method === 'qr' && reference) {
          const existing = await paymentRepo.findOne({ where: { hotelId, method, reference } });
          if (existing) return { status: 'duplicate' as const, paymentId: existing.id };
        }
        const remainingBefore = this.sessionBalance(session).remaining;
        const amount = roundMoney(Number(data.amount ?? remainingBefore), session.currency);
        if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
        if (data.rejectOverBalance && amount > remainingBefore) throw new BadRequestException('PAYMENT_EXCEEDS_BALANCE');
        const payment = await this.savePaymentRow(manager, session, {
          kind: 'payment',
          amount,
          method,
          reference,
          note: data.note,
          actor: data.actor,
          metadata: data.metadata,
        });
        const shortfall = roundMoney(remainingBefore - amount, session.currency);
        const writeOffLimit = Math.max(0, Number(data.writeOffShortfallUpTo ?? 0));
        let writtenOff = 0;
        if (shortfall > 0 && writeOffLimit > 0 && shortfall <= writeOffLimit) {
          writtenOff = shortfall;
          await this.savePaymentRow(manager, session, {
            kind: 'adjustment',
            amount: shortfall,
            method: 'other',
            note: 'Bỏ qua phần thiếu trong ngưỡng tolerance',
            actor: data.actor,
            metadata: { reason: 'tolerance_write_off', paymentId: payment.id },
          });
        }
        await this.recalculateDiningSessionTotals(hotelId, diningSessionId, manager);
        return { status: 'recorded' as const, paymentId: payment.id, remainingBefore, writtenOff };
      });
    } catch (error: any) {
      // Hai request ghi cùng một giao dịch QR đồng thời: unique index chặn bản thứ hai.
      if (error?.code === '23505' && method === 'qr') return { status: 'duplicate' };
      throw error;
    }
  }

  /**
   * Hoàn tiền hoặc huỷ một khoản thu nhập nhầm (C8). Ghi một dòng âm `kind = refund`, bắt buộc lý do;
   * không sửa/xoá dòng cũ để giữ lịch sử.
   * - `voidPaymentId`: huỷ đúng khoản đó (số tiền bằng khoản gốc, mỗi khoản chỉ huỷ một lần);
   * - không có `voidPaymentId`: hoàn `amount` (không vượt quá số đã thu).
   */
  async refundDiningPayment(
    hotelId: string,
    diningSessionId: string,
    data: { amount?: string | number; method?: DiningPaymentMethod; reason?: string; actor?: string; voidPaymentId?: string },
  ) {
    const reason = data.reason?.trim();
    if (!reason) throw new BadRequestException('REFUND_REASON_REQUIRED');
    await this.withLockedSession(hotelId, diningSessionId, async (manager, session) => {
      const paymentRepo = manager.getRepository(DiningPayment);
      let amount: number;
      let method: DiningPaymentMethod = data.method ?? 'cash';
      let original: DiningPayment | null = null;
      if (data.voidPaymentId) {
        original = await paymentRepo.findOne({ where: { id: data.voidPaymentId, hotelId, diningSessionId } });
        if (!original || original.kind === 'refund') throw new NotFoundException('DINING_PAYMENT_NOT_FOUND');
        if (original.metadata?.voidedByPaymentId) throw new BadRequestException('DINING_PAYMENT_ALREADY_VOIDED');
        amount = Number(original.amount);
        method = original.method;
      } else {
        amount = roundMoney(Number(data.amount ?? 0), session.currency);
        if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('INVALID_PAYMENT_AMOUNT');
      }
      if (amount > Number(session.paidTotal ?? 0) + 0.005) throw new BadRequestException('REFUND_EXCEEDS_PAID');
      const refund = await this.savePaymentRow(manager, session, {
        kind: 'refund',
        amount: -amount,
        method,
        reference: original ? `void:${original.id}` : undefined,
        note: reason,
        actor: data.actor,
        metadata: { reason, voidOfPaymentId: original?.id },
      });
      if (original) {
        await paymentRepo.update({ id: original.id, hotelId }, { metadata: { ...(original.metadata ?? {}), voidedByPaymentId: refund.id } as any });
      }
      await this.recalculateDiningSessionTotals(hotelId, diningSessionId, manager);
    });
    return this.getDiningSession(hotelId, diningSessionId);
  }

  private async savePaymentRow(
    manager: EntityManager,
    session: DiningSession,
    row: { kind: DiningPaymentKind; amount: number; method: DiningPaymentMethod; reference?: string; note?: string; actor?: string; metadata?: Record<string, any> },
  ) {
    const paymentRepo = manager.getRepository(DiningPayment);
    const payment = await paymentRepo.save(paymentRepo.create({
      hotelId: session.hotelId,
      diningSessionId: session.id,
      kind: row.kind,
      amount: row.amount.toFixed(2),
      currency: session.currency,
      method: row.method,
      reference: row.reference,
      note: row.note?.trim() || undefined,
      actor: row.actor,
      metadata: row.metadata ?? {},
    }));
    const event = row.kind === 'refund' ? (row.metadata?.voidOfPaymentId ? 'payment.voided' : 'payment.refunded') : row.kind === 'adjustment' ? 'payment.adjusted' : 'payment.created';
    await this.addDiningEvent(session.hotelId, session.id, event, {
      paymentId: payment.id,
      kind: payment.kind,
      amount: payment.amount,
      method: payment.method,
      reference: payment.reference,
      reason: row.kind === 'payment' ? undefined : row.note,
    }, row.actor, manager);
    return payment;
  }

  async updateDiningSessionStatus(hotelId: string, id: string, status: DiningSessionStatus, actor?: string, note?: string) {
    const session = await this.diningSessionRepo.findOne({ where: { id, hotelId } });
    if (!session) throw new NotFoundException('DINING_SESSION_NOT_FOUND');
    if (status === 'completed' && session.paymentStatus !== 'paid') throw new BadRequestException('DINING_SESSION_PAYMENT_REQUIRED');
    // Huỷ bill đã thu tiền thì khoản thu mất dấu: phải hoàn tiền (refund) trước.
    if (status === 'cancelled' && Number(session.paidTotal ?? 0) > 0) throw new BadRequestException('DINING_SESSION_HAS_PAYMENTS');
    if (['completed', 'cancelled'].includes(status) && !['completed', 'cancelled'].includes(session.status)) {
      // Đóng bill: order chờ xác nhận (draft) không còn ý nghĩa; huỷ bill thì huỷ luôn order chưa kết thúc.
      const closingStatuses: FoodOrderStatus[] = status === 'cancelled'
        ? ['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served']
        : ['draft'];
      const openOrders = await this.orderRepo.find({ where: { hotelId, diningSessionId: id, status: In(closingStatuses) } });
      for (const order of openOrders) {
        await this.updateOrderStatus(hotelId, order.id, 'cancelled', status === 'cancelled' ? 'Huỷ theo bill' : 'Tự huỷ khi đóng bill (order chưa được xác nhận)', actor);
      }
    }
    const fromStatus = session.status;
    const fresh = await this.diningSessionRepo.findOne({ where: { id, hotelId } });
    if (fresh) Object.assign(session, fresh);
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

  async listOrders(hotelId: string, query: { status?: FoodOrderStatus; from?: string; to?: string; station?: 'kitchen' | 'bar' | 'all'; timezone?: string } = {}) {
    const where: any = { hotelId };
    if (query.status) where.status = query.status;
    if (query.from || query.to) {
      // `YYYY-MM-DD` hiểu theo ngày của khách sạn (C9).
      const range = zonedRange(query.from, query.to, query.timezone);
      where.createdAt = Between(range.from ?? new Date('2000-01-01T00:00:00.000Z'), range.to ?? new Date());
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
    // Bếp/bar không thấy order còn chờ staff xác nhận (T2).
    const confirmedOrders = ordersWithItems.filter(order => order.status !== 'draft');
    const matchingOrderIds = new Set(
      items
        .filter(item => this.stationForSnapshot(item.itemSnapshot) === query.station)
        .map(item => item.orderId),
    );
    return confirmedOrders.filter(order => matchingOrderIds.has(order.id));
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

  /**
   * Đổi trạng thái order (C7): chỉ đi tới theo thứ tự, huỷ được khi chưa kết thúc.
   * Cập nhật có điều kiện theo trạng thái cũ trong transaction có khoá bill, nên hai người bấm cùng lúc
   * chỉ một người thành công (`ORDER_STATUS_CONFLICT`). Huỷ order thì hoàn lượt dùng promotion.
   */
  async updateOrderStatus(hotelId: string, id: string, status: FoodOrderStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    if (order.status === status) return order;
    if (!canTransitionOrderStatus(order.status, status)) {
      throw new BadRequestException({ message: 'INVALID_ORDER_STATUS_TRANSITION', from: order.status, to: status });
    }
    if (status === 'completed' && order.paymentStatus !== 'paid') {
      throw new BadRequestException('ORDER_PAYMENT_REQUIRED');
    }
    const transitionNote = `Chuyển trạng thái: ${order.status} → ${status}${note?.trim() ? ` - ${note.trim()}` : ''}`;
    return this.transitionOrder(hotelId, order, status, {
      note: note?.trim() || transitionNote,
      appendNote: transitionNote,
      actor,
      metadataPatch,
      eventName: 'order.status_changed',
    });
  }

  async cancelGuestOrder(hotelId: string, id: string, reason?: string, actor?: string) {
    const order = await this.orderRepo.findOne({ where: { id, hotelId } });
    if (!order) throw new NotFoundException('ORDER_NOT_FOUND');
    if (!GUEST_CANCELLABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException('ORDER_CANNOT_BE_CANCELLED');
    }
    const transitionNote = `Khách huỷ order${reason?.trim() ? ` - ${reason.trim()}` : ''}`;
    await this.transitionOrder(hotelId, order, 'cancelled', {
      note: reason?.trim() || transitionNote,
      appendNote: transitionNote,
      actor: actor ?? 'guest',
      eventName: 'order.cancelled',
      reason,
      conflictError: 'ORDER_CANNOT_BE_CANCELLED',
    });
    return this.getOrder(hotelId, id);
  }

  private async transitionOrder(
    hotelId: string,
    order: FoodOrder,
    status: FoodOrderStatus,
    input: { note: string; appendNote: string; actor?: string; metadataPatch?: Record<string, any>; eventName: string; reason?: string; conflictError?: string },
  ) {
    const fromStatus = order.status;
    const apply = async (manager: EntityManager) => {
      const orderRepo = manager.getRepository(FoodOrder);
      const metadata = input.metadataPatch && Object.keys(input.metadataPatch).length
        ? { ...(order.metadata ?? {}), ...input.metadataPatch }
        : order.metadata;
      const noteText = [order.note?.trim(), input.appendNote].filter(Boolean).join('\n');
      const result = await orderRepo.update({ id: order.id, hotelId, status: fromStatus }, { status, note: noteText, metadata });
      if (!result.affected) throw new BadRequestException(input.conflictError ?? 'ORDER_STATUS_CONFLICT');
      const updated = { ...order, status, note: noteText, metadata } as FoodOrder;
      await manager.getRepository(FoodOrderStatusLog).save(manager.getRepository(FoodOrderStatusLog).create({
        hotelId,
        orderId: order.id,
        fromStatus,
        toStatus: status,
        note: input.note,
        actor: input.actor,
      }));
      if (status === 'cancelled') await this.releasePromotionUsage(manager, hotelId, updated);
      // T2: staff xác nhận order đầu tiên của bill bàn → bill coi như đã xác nhận, order sau vào thẳng bếp.
      if (fromStatus === 'draft' && status !== 'cancelled' && order.diningSessionId) {
        await this.markTableSessionConfirmed(manager, hotelId, order.diningSessionId, input.actor);
      }
      if (order.diningSessionId) {
        await this.addDiningEvent(hotelId, order.diningSessionId, input.eventName, {
          orderId: order.id,
          orderCode: order.orderCode,
          fromStatus,
          toStatus: status,
          reason: input.reason,
        }, input.actor, manager);
        const session = await this.recalculateDiningSessionTotals(hotelId, order.diningSessionId, manager);
        // Huỷ order của bill đã thu tiền: bill dư tiền, cần hoàn hoặc tra soát.
        if (session && status === 'cancelled' && this.sessionBalance(session).overpaid > 0) {
          await this.addDiningEvent(hotelId, order.diningSessionId, 'bill.overpaid', {
            orderId: order.id,
            overpaid: this.sessionBalance(session).overpaid.toFixed(2),
          }, 'system', manager);
        }
      }
      return updated;
    };
    if (order.diningSessionId) {
      await this.withLockedSession(hotelId, order.diningSessionId, manager => apply(manager));
    } else {
      await this.dataSource.transaction(manager => apply(manager));
    }
    const saved = await this.orderRepo.findOne({ where: { id: order.id, hotelId } });
    return saved ?? order;
  }

  /**
   * Trạng thái thanh toán của order thuộc bill được tính từ các dòng thanh toán của bill (một nguồn sự thật, C8).
   * Chỉ còn sửa tay được cho order cũ không gắn bill.
   */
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
    if (order.diningSessionId) {
      throw new BadRequestException({ message: 'ORDER_PAYMENT_MANAGED_BY_BILL', diningSessionId: order.diningSessionId });
    }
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

  /**
   * Báo cáo (C9):
   * - doanh thu thu được tính từ các dòng thanh toán của bill (thu − hoàn), theo thời điểm ghi tiền;
   * - tách doanh thu món, phí phục vụ, VAT từ các bill tạo trong kỳ (Q29);
   * - `from`/`to` dạng `YYYY-MM-DD` theo ngày của khách sạn.
   */
  async getReport(hotelId: string, from?: string, to?: string, timezone?: string) {
    const orders = await this.listOrders(hotelId, { from, to, timezone });
    const range = zonedRange(from, to, timezone);
    const createdAt = Between(range.from ?? new Date('2000-01-01T00:00:00.000Z'), range.to ?? new Date());
    const [payments, sessions] = await Promise.all([
      this.diningPaymentRepo.find({ where: { hotelId, createdAt } }),
      this.diningSessionRepo.find({ where: { hotelId, createdAt } }),
    ]);
    const byStatus = orders.reduce<Record<string, number>>((acc, order) => {
      acc[order.status] = (acc[order.status] ?? 0) + 1;
      return acc;
    }, {});
    const sum = (rows: DiningPayment[]) => rows.reduce((total, row) => total + Number(row.amount ?? 0), 0);
    const collected = sum(payments.filter(row => row.kind === 'payment' || !row.kind));
    const refunded = -sum(payments.filter(row => row.kind === 'refund'));
    const adjustments = sum(payments.filter(row => row.kind === 'adjustment'));
    const byMethod = payments
      .filter(row => row.kind !== 'adjustment')
      .reduce<Record<string, number>>((acc, row) => {
        acc[row.method] = (acc[row.method] ?? 0) + Number(row.amount ?? 0);
        return acc;
      }, {});
    const billedSessions = sessions.filter(session => session.status !== 'cancelled');
    const sumSessions = (key: 'subtotal' | 'discountTotal' | 'serviceChargeTotal' | 'vatTotal' | 'roundingTotal' | 'total') =>
      billedSessions.reduce((total, session) => total + Number(session[key] ?? 0), 0);
    const vatAdded = billedSessions
      .filter(session => !session.billingSnapshot?.pricesIncludeVat)
      .reduce((total, session) => total + Number(session.vatTotal ?? 0), 0);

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
    return {
      totalOrders: orders.length,
      // Tiền thực thu trong kỳ (thu − hoàn), không gồm điều chỉnh tolerance.
      totalRevenue: collected - refunded,
      byStatus,
      itemSales,
      payments: { collected, refunded, adjustments, net: collected - refunded, byMethod },
      billing: {
        billCount: billedSessions.length,
        foodSubtotal: sumSessions('subtotal'),
        discountTotal: sumSessions('discountTotal'),
        foodNet: sumSessions('subtotal') - sumSessions('discountTotal'),
        serviceChargeTotal: sumSessions('serviceChargeTotal'),
        vatTotal: sumSessions('vatTotal'),
        vatAddedTotal: vatAdded,
        roundingTotal: sumSessions('roundingTotal'),
        billedTotal: sumSessions('total'),
      },
      timezone: timezone ?? null,
    };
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
