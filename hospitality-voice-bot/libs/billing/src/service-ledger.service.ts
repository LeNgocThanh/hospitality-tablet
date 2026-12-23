import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { roundMoney } from './billing-calc';
import { ServicePayment, ServicePaymentKind, ServicePaymentMethod, ServicePaymentTargetType } from './entities/service-payment.entity';

export type ServicePaymentInput = {
  hotelId: string;
  targetType: ServicePaymentTargetType;
  targetId: string;
  targetCode?: string;
  roomNumber?: string | null;
  kind: ServicePaymentKind;
  amount: number;
  currency?: string;
  method: ServicePaymentMethod;
  reference?: string;
  note?: string;
  actor?: string;
  metadata?: Record<string, any>;
  createdAt?: Date;
};

export type OpenRoomCharge = {
  targetType: ServicePaymentTargetType;
  targetId: string;
  targetCode?: string;
  roomNumber: string;
  currency: string;
  amount: number;
  firstChargedAt: Date;
};

/**
 * Sổ giao dịch dịch vụ (đợt 2b). Các hàm nhận `manager` để chạy trong transaction của dịch vụ
 * (dịch vụ khoá dòng đơn, ghi sổ rồi cập nhật trạng thái thanh toán trong cùng transaction).
 */
@Injectable()
export class ServiceLedgerService {
  constructor(@InjectRepository(ServicePayment) private readonly repo: Repository<ServicePayment>) {}

  private repoOf(manager?: EntityManager) {
    return manager ? manager.getRepository(ServicePayment) : this.repo;
  }

  listForTarget(hotelId: string, targetType: ServicePaymentTargetType, targetId: string, manager?: EntityManager) {
    return this.repoOf(manager).find({ where: { hotelId, targetType, targetId }, order: { createdAt: 'ASC' } });
  }

  async listForTargets(hotelId: string, targetType: ServicePaymentTargetType, targetIds: string[]) {
    if (!targetIds.length) return [];
    return this.repo.createQueryBuilder('p')
      .where('p.hotelId = :hotelId AND p.targetType = :targetType AND p.targetId IN (:...targetIds)', { hotelId, targetType, targetIds })
      .orderBy('p.createdAt', 'ASC')
      .getMany();
  }

  findById(hotelId: string, id: string, manager?: EntityManager) {
    return this.repoOf(manager).findOne({ where: { hotelId, id } });
  }

  findQrReference(hotelId: string, reference: string, manager?: EntityManager) {
    return this.repoOf(manager).findOne({ where: { hotelId, method: 'qr', reference } });
  }

  record(manager: EntityManager | undefined, input: ServicePaymentInput) {
    const repo = this.repoOf(manager);
    return repo.save(repo.create({
      hotelId: input.hotelId,
      targetType: input.targetType,
      targetId: input.targetId,
      targetCode: input.targetCode,
      roomNumber: input.roomNumber ?? undefined,
      kind: input.kind,
      amount: roundMoney(input.amount, input.currency).toFixed(2),
      currency: input.currency ?? 'VND',
      method: input.method,
      reference: input.reference,
      note: input.note,
      actor: input.actor,
      metadata: input.metadata ?? {},
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    }));
  }

  async markMetadata(manager: EntityManager | undefined, row: ServicePayment, patch: Record<string, any>) {
    await this.repoOf(manager).update({ id: row.id, hotelId: row.hotelId }, { metadata: { ...(row.metadata ?? {}), ...patch } as any });
  }

  /** Khoản ghi phòng còn mở, gộp theo đơn. Lọc theo phòng nếu có. */
  async listOpenRoomCharges(hotelId: string, query: { roomNumber?: string } = {}, manager?: EntityManager): Promise<OpenRoomCharge[]> {
    const qb = this.repoOf(manager).createQueryBuilder('p')
      .select('p.targetType', 'targetType')
      .addSelect('p.targetId', 'targetId')
      .addSelect('MAX(p.targetCode)', 'targetCode')
      .addSelect(`MAX(CASE WHEN p.kind = 'room_charge' THEN p.roomNumber END)`, 'roomNumber')
      .addSelect('MAX(p.currency)', 'currency')
      .addSelect(`SUM(CASE WHEN p.kind IN ('room_charge', 'room_charge_void') THEN p.amount WHEN p.kind = 'room_settlement' THEN -p.amount ELSE 0 END)`, 'amount')
      .addSelect(`MIN(CASE WHEN p.kind = 'room_charge' THEN p.createdAt END)`, 'firstChargedAt')
      .where('p.hotelId = :hotelId', { hotelId })
      .andWhere(`p.kind IN ('room_charge', 'room_settlement', 'room_charge_void')`)
      .groupBy('p.targetType')
      .addGroupBy('p.targetId')
      .having(`SUM(CASE WHEN p.kind IN ('room_charge', 'room_charge_void') THEN p.amount WHEN p.kind = 'room_settlement' THEN -p.amount ELSE 0 END) > 0.005`);
    if (query.roomNumber) qb.andWhere('p.roomNumber = :roomNumber', { roomNumber: query.roomNumber });
    const rows = await qb.getRawMany();
    return rows.map(row => ({
      targetType: row.targetType,
      targetId: row.targetId,
      targetCode: row.targetCode ?? undefined,
      roomNumber: row.roomNumber,
      currency: row.currency ?? 'VND',
      amount: Number(row.amount),
      firstChargedAt: row.firstChargedAt,
    })).sort((a, b) => String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, { numeric: true }));
  }

  async openRoomChargeTotal(hotelId: string, roomNumber: string, manager?: EntityManager) {
    const rows = await this.listOpenRoomCharges(hotelId, { roomNumber }, manager);
    return rows.reduce((sum, row) => sum + row.amount, 0);
  }

  /** Dòng sổ trong khoảng ngày (theo ngày ghi), cho báo cáo. */
  listInRange(hotelId: string, query: { targetType?: ServicePaymentTargetType; from?: Date; to?: Date } = {}) {
    const qb = this.repo.createQueryBuilder('p').where('p.hotelId = :hotelId', { hotelId });
    if (query.targetType) qb.andWhere('p.targetType = :targetType', { targetType: query.targetType });
    if (query.from) qb.andWhere('p.createdAt >= :from', { from: query.from });
    if (query.to) qb.andWhere('p.createdAt <= :to', { to: query.to });
    return qb.orderBy('p.createdAt', 'ASC').getMany();
  }
}

/** Tổng hợp dòng sổ cho báo cáo: thu theo phương thức, hoàn, điều chỉnh, ghi phòng. */
export function summarizeLedgerRows(rows: Array<Pick<ServicePayment, 'kind' | 'amount' | 'method'>>, currency?: string) {
  const byMethod: Record<string, number> = {};
  let collected = 0;
  let refunded = 0;
  let adjustments = 0;
  let roomCharged = 0;
  let roomSettled = 0;
  let roomVoided = 0;
  let compensationPaid = 0;
  for (const row of rows) {
    const amount = Number(row.amount ?? 0);
    if (row.kind === 'payment' || row.kind === 'room_settlement') {
      collected += amount;
      byMethod[row.method] = (byMethod[row.method] ?? 0) + amount;
      if (row.kind === 'room_settlement') roomSettled += amount;
    } else if (row.kind === 'refund') {
      refunded += -amount;
      byMethod[row.method] = (byMethod[row.method] ?? 0) + amount;
    } else if (row.kind === 'adjustment') adjustments += amount;
    else if (row.kind === 'room_charge') roomCharged += amount;
    else if (row.kind === 'room_charge_void') roomVoided += -amount;
    else if (row.kind === 'compensation') {
      // Tiền chi ra khỏi két: trừ vào phương thức để đối soát, không trừ doanh thu.
      compensationPaid += -amount;
      byMethod[row.method] = (byMethod[row.method] ?? 0) + amount;
    }
  }
  const r = (value: number) => roundMoney(value, currency);
  return {
    collected: r(collected),
    refunded: r(refunded),
    netCollected: r(collected - refunded),
    adjustments: r(adjustments),
    roomCharged: r(roomCharged),
    roomSettled: r(roomSettled),
    roomVoided: r(roomVoided),
    compensationPaid: r(compensationPaid),
    byMethod: Object.fromEntries(Object.entries(byMethod).map(([key, value]) => [key, r(value)])),
  };
}
