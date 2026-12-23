import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { BillingSnapshot, computeBill, roundMoney, ServiceLedgerService, ServicePaymentMethod } from '@app/billing';
import {
  LAUNDRY_CONDITION_TAGS,
  LAUNDRY_INSPECTABLE_STATUSES,
  LAUNDRY_ORDERABLE_SERVICE_TYPES,
  LaundryCompensationMode,
  LaundryConditionTag,
  LaundryIncident,
  LaundryIncidentStatus,
  LaundryIncidentType,
  LaundryItem,
  LaundryLineCondition,
  LaundryMedia,
  LaundryOrder,
  LaundryOrderLine,
  LaundryPrice,
  LaundryServiceType,
  LaundryStatusLog,
} from './entities/laundry.entity';
import { allowedPriceIncrease, expressSurchargeAmount, LaundryOrderingSettings } from './laundry-schedule';
import { ApprovalLimit, LaundryService, normalizeLaundryQuantity } from './laundry.service';
import { LAUNDRY_MAX_ORDER_LINES, laundryLineAmount, normalizeLaundryWeight } from './laundry-utils';

const MAX_PHOTOS = 10;

export type InspectionConditionInput = { tags?: string[]; note?: string; photos?: LaundryMedia[] };
export type InspectionLineInput = {
  /** Dòng có sẵn; bỏ trống = thêm món khách quên khai. */
  lineId?: string;
  itemId?: string;
  /** Đổi loại giặt = chọn giá khác của cùng món. */
  priceId?: string;
  /** 0 = khách không gửi món này. Dòng theo kg: số túi. */
  quantity: number;
  /** Dòng theo kg (đợt 2d): số kg cân thật. */
  weightKg?: number;
  condition?: InspectionConditionInput;
};

/** Một dòng sau khi kiểm, đủ để áp dụng ngay hoặc lưu vào đề xuất chờ khách. */
export type InspectionLinePlan = {
  lineId?: string;
  itemId: string;
  priceId: string;
  serviceType: LaundryServiceType;
  quantity: number;
  /** Chỉ dòng theo kg. */
  weightKg?: number | null;
  unitPrice: number;
  lineTotal: number;
  itemSnapshot: Record<string, any>;
  condition?: LaundryLineCondition | null;
};

export type InspectionTotals = {
  subtotal: number;
  expressSurcharge: number;
  serviceChargeTotal: number;
  vatTotal: number;
  roundingTotal: number;
  total: number;
};

/** Tổng mới từ các dòng: phụ phí nhanh theo % đã chụp, phí/thuế theo `billingSnapshot` của order. */
export function computeInspectionTotals(order: Pick<LaundryOrder, 'express' | 'metadata' | 'billingSnapshot' | 'currency'>, lines: Array<Pick<InspectionLinePlan, 'lineTotal'>>): InspectionTotals {
  const currency = order.currency;
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0), currency);
  const percent = Number(order.metadata?.expressSurchargePercent ?? 0);
  const expressSurcharge = order.express && percent > 0 ? expressSurchargeAmount(subtotal, percent, currency) : 0;
  // Order cũ không có snapshot: không có phí/thuế (giống lúc tạo).
  const bill = computeBill({ subtotal: subtotal + expressSurcharge, discountTotal: 0, snapshot: (order.billingSnapshot as BillingSnapshot | null) ?? null, currency });
  return { subtotal, expressSurcharge, serviceChargeTotal: bill.serviceChargeTotal, vatTotal: bill.vatTotal, roundingTotal: bill.roundingTotal, total: bill.total };
}

/**
 * Q32: tổng mới so với tổng lúc đặt.
 * - giảm, hoặc tăng trong phạm vi khách đã đồng ý → áp dụng ngay;
 * - vượt phạm vi → chờ khách xác nhận.
 */
export function inspectionNeedsGuest(order: Pick<LaundryOrder, 'total' | 'metadata'>, newTotal: number) {
  const declaredTotal = Number(order.metadata?.declaredTotal ?? order.total ?? 0);
  const allowed = allowedPriceIncrease(declaredTotal, order.metadata?.priceAdjustConsent);
  return { declaredTotal, allowedIncrease: allowed, needsGuest: newTotal > declaredTotal + allowed + 0.005 };
}

export function normalizeCondition(input: InspectionConditionInput | undefined, actor?: string): LaundryLineCondition | undefined {
  if (!input) return undefined;
  const tags = Array.from(new Set((input.tags ?? []).filter((tag): tag is LaundryConditionTag => (LAUNDRY_CONDITION_TAGS as readonly string[]).includes(tag))));
  const photos = normalizePhotos(input.photos);
  const note = input.note?.trim() || undefined;
  return { tags, note, photos, recordedBy: actor, recordedAt: new Date().toISOString() };
}

export function normalizePhotos(photos: unknown): LaundryMedia[] {
  if (!Array.isArray(photos)) return [];
  return photos
    .filter(photo => photo && typeof photo.url === 'string' && /^https:\/\//.test(photo.url))
    .slice(0, MAX_PHOTOS)
    .map(photo => ({ url: photo.url, publicId: photo.publicId, type: photo.type === 'video' ? 'video' : 'image', originalName: photo.originalName }));
}

/** Trần bồi thường (Q38): bội số × đơn giá × số món; sự cố không gắn món thì × tiền món của order. 0 = không trần. */
export function compensationCap(maxMultiple: number, order: Pick<LaundryOrder, 'subtotal'>, line?: Pick<LaundryOrderLine, 'unitPrice'> | null, affectedQuantity = 1) {
  if (!(maxMultiple > 0)) return null;
  const base = line ? Number(line.unitPrice ?? 0) * Math.max(1, affectedQuantity) : Number(order.subtotal ?? 0);
  return roundMoney(maxMultiple * base);
}

/**
 * Số kg của dòng sau kiểm (đợt 2d): dòng theo món → `null`; dòng theo kg → số staff cân,
 * không nhập thì giữ số cũ; bỏ món (số lượng 0) không cần số kg.
 */
function weightFor(snapshot: Record<string, any>, input: unknown, previous: string | number | null | undefined, quantity: number) {
  if (snapshot.unit !== 'per_kg') return null;
  const weight = normalizeLaundryWeight(input ?? previous);
  if (weight === null) {
    if (quantity === 0) return null;
    throw new BadRequestException('LAUNDRY_WEIGHT_REQUIRED');
  }
  return weight;
}

export type InspectOrderInput = {
  lines: InspectionLineInput[];
  note?: string;
  actor?: string;
  settings: LaundryOrderingSettings;
  now?: Date;
};

/**
 * Kiểm đồ, sửa dòng, xác nhận giá mới (Q32) và biên bản sự cố / bồi thường (Q38), đợt 2c.
 */
@Injectable()
export class LaundryInspectionService {
  constructor(
    private readonly laundry: LaundryService,
    private readonly ledger: ServiceLedgerService,
    @InjectRepository(LaundryItem) private readonly itemRepo: Repository<LaundryItem>,
    @InjectRepository(LaundryPrice) private readonly priceRepo: Repository<LaundryPrice>,
    @InjectRepository(LaundryIncident) private readonly incidentRepo: Repository<LaundryIncident>,
  ) {}

  /** Dựng các dòng sau kiểm từ dòng hiện có + yêu cầu của staff. Dòng không nhắc tới giữ nguyên. */
  async planLines(order: LaundryOrder, existing: LaundryOrderLine[], input: InspectionLineInput[], actor?: string): Promise<InspectionLinePlan[]> {
    if (!Array.isArray(input) || !input.length) throw new BadRequestException('LAUNDRY_INSPECTION_EMPTY');
    const byId = new Map(existing.map(line => [line.id, line]));
    const seen = new Set<string>();
    const itemIds = new Set<string>();
    for (const row of input) {
      if (row.lineId) {
        const line = byId.get(row.lineId);
        if (!line) throw new BadRequestException('LAUNDRY_LINE_NOT_FOUND');
        if (seen.has(row.lineId)) throw new BadRequestException('LAUNDRY_LINE_DUPLICATED');
        seen.add(row.lineId);
        itemIds.add(line.itemId);
      } else {
        if (!row.itemId || !row.priceId) throw new BadRequestException('LAUNDRY_PRICE_NOT_FOUND');
        itemIds.add(row.itemId);
      }
    }
    const [items, prices] = await Promise.all([
      this.itemRepo.findBy({ hotelId: order.hotelId, id: In([...itemIds]) }),
      this.priceRepo.findBy({ hotelId: order.hotelId, itemId: In([...itemIds]) }),
    ]);
    const itemsById = new Map(items.map(item => [item.id, item]));
    const pricesById = new Map(prices.map(price => [price.id, price]));
    const priceFor = (itemId: string, priceId: string) => {
      const price = pricesById.get(priceId);
      if (!price || price.itemId !== itemId || !price.enabled) throw new BadRequestException('LAUNDRY_PRICE_NOT_FOUND');
      if (!LAUNDRY_ORDERABLE_SERVICE_TYPES.includes(price.serviceType)) throw new BadRequestException('LAUNDRY_SERVICE_TYPE_INVALID');
      if ((price.currency || 'VND') !== order.currency) throw new BadRequestException('LAUNDRY_ORDER_MIXED_CURRENCY');
      const unitPrice = Number(price.price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new BadRequestException('LAUNDRY_PRICE_INVALID');
      return { price, unitPrice };
    };
    const quantityOf = (value: unknown) => {
      if (Number(value) === 0) return 0;
      return normalizeLaundryQuantity(value);
    };

    const plans: InspectionLinePlan[] = [];
    const requested = new Map(input.filter(row => row.lineId).map(row => [row.lineId!, row]));
    for (const line of existing) {
      const row = requested.get(line.id);
      if (!row) {
        plans.push({ lineId: line.id, itemId: line.itemId, priceId: line.priceId, serviceType: line.serviceType, quantity: line.quantity, weightKg: line.weightKg == null ? null : Number(line.weightKg), unitPrice: Number(line.unitPrice), lineTotal: Number(line.lineTotal), itemSnapshot: line.itemSnapshot, condition: line.condition ?? null });
        continue;
      }
      const quantity = quantityOf(row.quantity);
      let unitPrice = Number(line.unitPrice);
      let priceId = line.priceId;
      let serviceType = line.serviceType;
      let itemSnapshot = line.itemSnapshot;
      // Giữ đơn giá đã chụp nếu không đổi loại giặt; đổi thì lấy giá hiện tại.
      if (row.priceId && row.priceId !== line.priceId) {
        const resolved = priceFor(line.itemId, row.priceId);
        unitPrice = resolved.unitPrice;
        priceId = resolved.price.id;
        serviceType = resolved.price.serviceType;
        itemSnapshot = {
          ...line.itemSnapshot,
          serviceType,
          priceId,
          unitPrice: unitPrice.toFixed(2),
          unit: resolved.price.unit === 'per_kg' ? 'per_kg' : 'per_item',
          minWeightKg: resolved.price.unit === 'per_kg' && resolved.price.minWeightKg ? Number(resolved.price.minWeightKg) : undefined,
        };
      }
      const condition = row.condition ? normalizeCondition(row.condition, actor) : line.condition ?? null;
      const weighed = weightFor(itemSnapshot, row.weightKg, line.weightKg, quantity);
      const lineTotal = roundMoney(laundryLineAmount({ unit: itemSnapshot.unit, unitPrice, quantity, weightKg: weighed, minWeightKg: itemSnapshot.minWeightKg }).amount, order.currency);
      plans.push({ lineId: line.id, itemId: line.itemId, priceId, serviceType, quantity, weightKg: weighed, unitPrice, lineTotal: quantity === 0 ? 0 : lineTotal, itemSnapshot, condition });
    }
    for (const row of input.filter(item => !item.lineId)) {
      const item = itemsById.get(row.itemId!);
      if (!item) throw new BadRequestException('LAUNDRY_ITEM_UNAVAILABLE');
      const { price, unitPrice } = priceFor(item.id, row.priceId!);
      const quantity = quantityOf(row.quantity);
      if (quantity === 0) continue;
      const unit = price.unit === 'per_kg' ? 'per_kg' : 'per_item';
      const itemSnapshot = {
        itemId: item.id, sku: item.sku, name: item.name, categoryId: item.categoryId, serviceType: price.serviceType, priceId: price.id,
        unitPrice: unitPrice.toFixed(2), currency: price.currency, unit,
        minWeightKg: unit === 'per_kg' && price.minWeightKg ? Number(price.minWeightKg) : undefined,
      };
      const weighed = weightFor(itemSnapshot, row.weightKg, null, quantity);
      plans.push({
        itemId: item.id,
        priceId: price.id,
        serviceType: price.serviceType,
        quantity,
        weightKg: weighed,
        unitPrice,
        lineTotal: roundMoney(laundryLineAmount({ unit, unitPrice, quantity, weightKg: weighed, minWeightKg: itemSnapshot.minWeightKg }).amount, order.currency),
        itemSnapshot,
        condition: normalizeCondition(row.condition, actor) ?? null,
      });
    }
    if (plans.length > LAUNDRY_MAX_ORDER_LINES) throw new BadRequestException('LAUNDRY_ORDER_TOO_MANY_LINES');
    if (!plans.some(plan => plan.quantity > 0)) throw new BadRequestException('LAUNDRY_ORDER_EMPTY');
    return plans;
  }

  /** Ghi các dòng theo kế hoạch, giữ số khách khai trong `metadata.declared`. */
  private async writeLines(manager: EntityManager, order: LaundryOrder, existing: LaundryOrderLine[], plans: InspectionLinePlan[]) {
    const lineRepo = manager.getRepository(LaundryOrderLine);
    const byId = new Map(existing.map(line => [line.id, line]));
    for (const plan of plans) {
      const line = plan.lineId ? byId.get(plan.lineId) : undefined;
      if (line) {
        const declared = line.metadata?.declared ?? { quantity: line.quantity, weightKg: line.weightKg == null ? undefined : Number(line.weightKg), priceId: line.priceId, serviceType: line.serviceType, unitPrice: line.unitPrice, lineTotal: line.lineTotal };
        await lineRepo.save({
          ...line,
          priceId: plan.priceId,
          serviceType: plan.serviceType,
          quantity: plan.quantity,
          weightKg: plan.weightKg == null ? null : plan.weightKg.toFixed(1),
          unitPrice: plan.unitPrice.toFixed(2),
          lineTotal: plan.lineTotal.toFixed(2),
          itemSnapshot: plan.itemSnapshot,
          condition: plan.condition ?? null,
          metadata: { ...(line.metadata ?? {}), declared },
        });
      } else {
        await lineRepo.save(lineRepo.create({
          hotelId: order.hotelId,
          orderId: order.id,
          itemId: plan.itemId,
          priceId: plan.priceId,
          serviceType: plan.serviceType,
          quantity: plan.quantity,
          weightKg: plan.weightKg == null ? null : plan.weightKg.toFixed(1),
          unitPrice: plan.unitPrice.toFixed(2),
          lineTotal: plan.lineTotal.toFixed(2),
          itemSnapshot: plan.itemSnapshot,
          condition: plan.condition ?? null,
          metadata: { declared: { quantity: 0 }, addedAtInspection: true },
        }));
      }
    }
  }

  /** Chỉ cập nhật tình trạng/ảnh của dòng có sẵn (bằng chứng), không đổi số lượng/giá. */
  private async writeConditionsOnly(manager: EntityManager, existing: LaundryOrderLine[], plans: InspectionLinePlan[]) {
    const lineRepo = manager.getRepository(LaundryOrderLine);
    const byId = new Map(existing.map(line => [line.id, line]));
    for (const plan of plans) {
      const line = plan.lineId ? byId.get(plan.lineId) : undefined;
      if (line && plan.condition !== (line.condition ?? null)) await lineRepo.save({ ...line, condition: plan.condition ?? null });
    }
  }

  private applyTotals(order: LaundryOrder, totals: InspectionTotals) {
    order.subtotal = totals.subtotal.toFixed(2);
    order.expressSurcharge = totals.expressSurcharge.toFixed(2);
    order.serviceChargeTotal = totals.serviceChargeTotal.toFixed(2);
    order.vatTotal = totals.vatTotal.toFixed(2);
    order.roundingTotal = totals.roundingTotal.toFixed(2);
    order.total = totals.total.toFixed(2);
  }

  private async log(manager: EntityManager, order: LaundryOrder, fromStatus: string, toStatus: string, actor?: string, note?: string, metadata: Record<string, any> = {}) {
    const logRepo = manager.getRepository(LaundryStatusLog);
    await logRepo.save(logRepo.create({ hotelId: order.hotelId, orderId: order.id, fromStatus, toStatus, actor, note, metadata }));
  }

  /**
   * Kiểm đồ (B1, Q32). Trả `outcome`:
   * - `applied`: giá mới trong phạm vi (hoặc giảm) → đã áp dụng, order sang `inspected`;
   * - `pending_guest`: vượt phạm vi → lưu đề xuất, order sang `awaiting_guest`.
   */
  async inspectOrder(hotelId: string, id: string, input: InspectOrderInput) {
    const now = input.now ?? new Date();
    const result = await this.laundry.withLockedOrder(hotelId, id, async (manager, order) => {
      if (!LAUNDRY_INSPECTABLE_STATUSES.includes(order.status)) throw new BadRequestException('LAUNDRY_INSPECTION_CLOSED');
      const lineRepo = manager.getRepository(LaundryOrderLine);
      const existing = await lineRepo.find({ where: { hotelId, orderId: id }, order: { createdAt: 'ASC' } });
      const plans = await this.planLines(order, existing, input.lines, input.actor);
      const totals = computeInspectionTotals(order, plans);
      const previousTotal = Number(order.total ?? 0);
      const check = inspectionNeedsGuest(order, totals.total);
      const previousStatus = order.status;
      const inspection = { at: now.toISOString(), by: input.actor, note: input.note?.trim() || undefined };

      if (check.needsGuest) {
        await this.writeConditionsOnly(manager, existing, plans);
        order.pendingRevision = {
          lines: plans,
          totals,
          previousTotal,
          declaredTotal: check.declaredTotal,
          allowedIncrease: roundMoney(check.allowedIncrease, order.currency),
          note: inspection.note,
          createdBy: input.actor,
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + input.settings.schedule.guestConfirmMinutes * 60_000).toISOString(),
        };
        order.status = 'awaiting_guest';
        order.metadata = { ...(order.metadata ?? {}), lastInspection: inspection, awaiting_guestAt: now.toISOString() };
        await manager.getRepository(LaundryOrder).save(order);
        await this.log(manager, order, previousStatus, 'awaiting_guest', input.actor, inspection.note, { previousTotal, proposedTotal: totals.total });
        return { outcome: 'pending_guest' as const, previousStatus, previousTotal, total: totals.total };
      }

      await this.writeLines(manager, order, existing, plans);
      this.applyTotals(order, totals);
      order.pendingRevision = null;
      const nextStatus = 'inspected' as const;
      order.status = nextStatus;
      order.metadata = {
        ...(order.metadata ?? {}),
        lastInspection: inspection,
        inspectedAt: order.metadata?.inspectedAt ?? now.toISOString(),
        itemCount: plans.reduce((sum, plan) => sum + plan.quantity, 0),
        ...(Math.abs(totals.total - previousTotal) > 0.005 ? { lastRevision: { previousTotal, total: totals.total, at: now.toISOString(), by: input.actor, auto: true } } : {}),
      };
      await manager.getRepository(LaundryOrder).save(order);
      await this.log(manager, order, previousStatus, nextStatus, input.actor, inspection.note, { previousTotal, total: totals.total, inspection: true });
      // Tổng đổi thì trạng thái thanh toán đổi theo (đã trả trước → thừa/thiếu).
      await this.laundry.applyLedgerState(manager, order, { actor: input.actor, note: 'Kiểm đồ' });
      return { outcome: 'applied' as const, previousStatus, previousTotal, total: totals.total };
    });
    return { ...result, order: await this.laundry.getOrder(hotelId, id) };
  }

  /** Khách đồng ý giá mới → áp dụng đề xuất, order sang `inspected`. */
  async acceptRevision(hotelId: string, id: string, actor = 'guest') {
    await this.laundry.withLockedOrder(hotelId, id, async (manager, order) => {
      if (order.status !== 'awaiting_guest' || !order.pendingRevision) throw new BadRequestException('LAUNDRY_NO_PENDING_REVISION');
      const revision = order.pendingRevision;
      const existing = await manager.getRepository(LaundryOrderLine).find({ where: { hotelId, orderId: id }, order: { createdAt: 'ASC' } });
      const plans = (revision.lines ?? []) as InspectionLinePlan[];
      await this.writeLines(manager, order, existing, plans);
      this.applyTotals(order, revision.totals as InspectionTotals);
      const now = new Date().toISOString();
      order.pendingRevision = null;
      order.status = 'inspected';
      order.metadata = {
        ...(order.metadata ?? {}),
        inspectedAt: order.metadata?.inspectedAt ?? now,
        itemCount: plans.reduce((sum, plan) => sum + plan.quantity, 0),
        lastRevision: { previousTotal: revision.previousTotal, total: revision.totals?.total, at: now, by: actor, acceptedByGuest: true },
      };
      await manager.getRepository(LaundryOrder).save(order);
      await this.log(manager, order, 'awaiting_guest', 'inspected', actor, 'Khách đồng ý giá mới', { total: revision.totals?.total });
      await this.laundry.applyLedgerState(manager, order, { actor, note: 'Khách đồng ý giá mới' });
    });
    return this.laundry.getOrder(hotelId, id);
  }

  /** Khách không đồng ý → giữ `awaiting_guest`, ghi lại để staff gọi khách (sửa lại hoặc huỷ). */
  async rejectRevision(hotelId: string, id: string, input: { reason?: string; actor?: string } = {}) {
    await this.laundry.withLockedOrder(hotelId, id, async (manager, order) => {
      if (order.status !== 'awaiting_guest' || !order.pendingRevision) throw new BadRequestException('LAUNDRY_NO_PENDING_REVISION');
      if (order.pendingRevision.rejectedAt) return;
      order.pendingRevision = { ...order.pendingRevision, rejectedAt: new Date().toISOString(), rejectReason: input.reason?.trim() || undefined };
      await manager.getRepository(LaundryOrder).save(order);
      await this.log(manager, order, 'awaiting_guest', 'awaiting_guest', input.actor ?? 'guest', `Khách không đồng ý giá mới${input.reason ? `: ${input.reason}` : ''}`);
    });
    return this.laundry.getOrder(hotelId, id);
  }

  /** Đề xuất quá hạn chưa trả lời, chưa báo (cron). */
  listGuestConfirmOverdue(now: Date, limit = 100) {
    return this.laundry.orderQuery()
      .where('order.status = :status', { status: 'awaiting_guest' })
      .andWhere(`(order.pendingRevision ->> 'expiresAt') IS NOT NULL AND (order.pendingRevision ->> 'expiresAt')::timestamptz < :now`, { now })
      .andWhere(`(order.pendingRevision ->> 'overdueWarnedAt') IS NULL`)
      .andWhere(`(order.pendingRevision ->> 'rejectedAt') IS NULL`)
      .limit(limit)
      .getMany();
  }

  /** Đánh dấu đã báo, không đổi `updatedAt`. */
  async markGuestConfirmWarned(order: LaundryOrder, at: Date) {
    await this.laundry.patchOrderQuietly(order, { pendingRevision: { ...(order.pendingRevision ?? {}), overdueWarnedAt: at.toISOString() } });
  }

  // ─── Biên bản sự cố và bồi thường (Q38) ─────────────────────────────────────

  listIncidents(hotelId: string, query: { orderId?: string; status?: LaundryIncidentStatus; limit?: number } = {}) {
    const qb = this.incidentRepo.createQueryBuilder('incident').where('incident.hotelId = :hotelId', { hotelId });
    if (query.orderId) qb.andWhere('incident.orderId = :orderId', { orderId: query.orderId });
    if (query.status) qb.andWhere('incident.status = :status', { status: query.status });
    return qb.orderBy('incident.createdAt', 'DESC').limit(Math.min(200, Math.max(1, Number(query.limit ?? 100)))).getMany();
  }

  async createIncident(hotelId: string, orderId: string, input: { lineId?: string; type: LaundryIncidentType; affectedQuantity?: number; description?: string; photos?: LaundryMedia[]; actor?: string }) {
    const order = await this.laundry.getOrder(hotelId, orderId);
    if (order.status === 'cancelled') throw new BadRequestException('LAUNDRY_ORDER_CANCELLED');
    const line = input.lineId ? order.lines.find(item => item.id === input.lineId) : undefined;
    if (input.lineId && !line) throw new BadRequestException('LAUNDRY_LINE_NOT_FOUND');
    const affectedQuantity = Math.max(1, Math.min(line?.quantity || 99, Math.round(Number(input.affectedQuantity ?? 1)) || 1));
    const incident = await this.incidentRepo.save(this.incidentRepo.create({
      hotelId,
      orderId,
      lineId: line?.id,
      type: input.type,
      status: 'open',
      affectedQuantity,
      description: input.description?.trim() || undefined,
      photos: normalizePhotos(input.photos),
      reportedBy: input.actor,
      metadata: { orderCode: order.orderCode, roomNumber: order.roomNumber, itemName: line?.itemSnapshot?.name },
    }));
    return { incident, order };
  }

  async updateIncident(hotelId: string, id: string, input: { status?: 'open' | 'investigating' | 'dismissed'; note?: string; photos?: LaundryMedia[]; actor?: string }) {
    const incident = await this.incidentRepo.findOne({ where: { hotelId, id } });
    if (!incident) throw new NotFoundException('LAUNDRY_INCIDENT_NOT_FOUND');
    if (incident.status === 'resolved') throw new BadRequestException('LAUNDRY_INCIDENT_RESOLVED');
    if (input.status) incident.status = input.status;
    if (input.photos) incident.photos = normalizePhotos([...(incident.photos ?? []), ...input.photos]);
    if (input.status === 'dismissed') {
      incident.resolvedAt = new Date();
      incident.resolvedBy = input.actor;
      incident.resolutionNote = input.note?.trim() || incident.resolutionNote;
    }
    incident.metadata = { ...(incident.metadata ?? {}), notes: [...(incident.metadata?.notes ?? []), ...(input.note?.trim() ? [{ at: new Date().toISOString(), by: input.actor, note: input.note.trim() }] : [])] };
    return this.incidentRepo.save(incident);
  }

  /**
   * Giải quyết sự cố, có thể kèm bồi thường (ghi sổ trong cùng transaction với khoá order):
   * - `waive`: giảm tiền phải trả (dòng `adjustment`);
   * - `payout`: trả tiền cho khách (dòng `compensation`, số âm).
   * Vượt trần (bội số × đơn giá × số món) hoặc vượt ngưỡng hoàn tiền thì phải là quản lý (`approvalLimit = null`).
   */
  async resolveIncident(hotelId: string, id: string, input: {
    note?: string;
    actor?: string;
    compensation?: { mode: LaundryCompensationMode; amount: number; method?: ServicePaymentMethod } | null;
    approvalLimit?: ApprovalLimit;
    maxMultiple: number;
  }) {
    const current = await this.incidentRepo.findOne({ where: { hotelId, id } });
    if (!current) throw new NotFoundException('LAUNDRY_INCIDENT_NOT_FOUND');
    if (current.status === 'resolved' || current.status === 'dismissed') throw new BadRequestException('LAUNDRY_INCIDENT_RESOLVED');
    const note = input.note?.trim();
    if (!note) throw new BadRequestException('REFUND_REASON_REQUIRED');
    await this.laundry.withLockedOrder(hotelId, current.orderId, async (manager, order) => {
      const incidentRepo = manager.getRepository(LaundryIncident);
      const incident = await incidentRepo.findOne({ where: { hotelId, id }, lock: { mode: 'pessimistic_write' } });
      if (!incident || incident.status === 'resolved' || incident.status === 'dismissed') throw new BadRequestException('LAUNDRY_INCIDENT_RESOLVED');
      const compensation = input.compensation && Number(input.compensation.amount) > 0 ? input.compensation : null;
      if (compensation) {
        const amount = roundMoney(Number(compensation.amount), order.currency);
        const line = incident.lineId ? await manager.getRepository(LaundryOrderLine).findOne({ where: { hotelId, id: incident.lineId } }) : null;
        const cap = compensationCap(input.maxMultiple, order, line, incident.affectedQuantity);
        const isManager = input.approvalLimit === null;
        if (cap !== null && amount > cap + 0.005 && !isManager) throw new ForbiddenException('COMPENSATION_EXCEEDS_CAP');
        if (input.approvalLimit !== undefined && input.approvalLimit !== null && amount > input.approvalLimit + 0.005) {
          throw new ForbiddenException('REFUND_NEEDS_MANAGER_APPROVAL');
        }
        if (compensation.mode === 'payout' && (!compensation.method || compensation.method === 'room')) throw new BadRequestException('PAYMENT_METHOD_INVALID');
        const row = await this.ledger.record(manager, {
          ...this.laundry.rowBase(order),
          kind: compensation.mode === 'waive' ? 'adjustment' : 'compensation',
          amount: compensation.mode === 'waive' ? amount : -amount,
          method: compensation.mode === 'waive' ? 'other' : compensation.method!,
          note,
          actor: input.actor,
          metadata: { reason: 'compensation', incidentId: incident.id, mode: compensation.mode, cap },
        });
        incident.compensationMode = compensation.mode;
        incident.compensationAmount = amount.toFixed(2);
        incident.servicePaymentId = row.id;
        await this.laundry.applyLedgerState(manager, order, { actor: input.actor, note, last: row });
      }
      incident.status = 'resolved';
      incident.resolutionNote = note;
      incident.resolvedBy = input.actor;
      incident.resolvedAt = new Date();
      await incidentRepo.save(incident);
      await this.log(manager, order, order.status, order.status, input.actor, `Giải quyết sự cố: ${note}`, { incidentId: incident.id, compensation: incident.compensationAmount });
    });
    return this.incidentRepo.findOne({ where: { hotelId, id } });
  }
}
