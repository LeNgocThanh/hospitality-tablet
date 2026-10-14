import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HotelService } from '@app/hotel';
import {
  ExpenseApprovalRequest,
  ExpenseApprovalStatus,
  ExpenseCategory,
  ExpenseRecord,
  ExpenseRecordStatus,
  ExpenseSourceType,
} from './entities/expense.entity';

type ExpenseActor = {
  userId?: string;
  name?: string;
};

type ExpensePolicy = {
  enabled?: boolean;
  autoApproveBelow?: number;
  managerApprovalFrom?: number;
  financeApprovalFrom?: number;
  currency?: string;
};

@Injectable()
export class ExpenseService {
  constructor(
    @InjectRepository(ExpenseRecord) private readonly recordRepo: Repository<ExpenseRecord>,
    @InjectRepository(ExpenseApprovalRequest) private readonly approvalRepo: Repository<ExpenseApprovalRequest>,
    private readonly hotels: HotelService,
  ) {}

  async createFromSource(input: {
    hotelId: string;
    sourceType: ExpenseSourceType;
    sourceId: string;
    sourceEventId?: string;
    departmentKey?: string;
    records: Array<{
      category: ExpenseCategory;
      itemName: string;
      quantity?: number;
      unitCost?: number;
      amount?: number;
      currency?: string;
      attachments?: Array<Record<string, any>>;
      metadata?: Record<string, any>;
    }>;
    reason?: string;
    attachments?: Array<Record<string, any>>;
    approvalRequired?: boolean;
    policy?: ExpensePolicy;
    actor?: ExpenseActor;
    metadata?: Record<string, any>;
  }) {
    const rows = input.records.filter(record => Number(record.amount ?? (record.unitCost ?? 0) * (record.quantity ?? 1)) > 0);
    if (!rows.length) return { records: [], approvalRequest: null };
    const policy = await this.resolvePolicy(input.hotelId, input.policy);
    const totalAmount = rows.reduce((sum, record) => sum + Number(record.amount ?? (record.unitCost ?? 0) * (record.quantity ?? 1)), 0);
    const approvalThreshold = Number(policy.managerApprovalFrom ?? policy.autoApproveBelow ?? 0);
    const requiresApproval = Boolean(input.approvalRequired || (policy.enabled && totalAmount >= approvalThreshold));
    const status: ExpenseRecordStatus = requiresApproval ? 'pending_approval' : 'auto_approved';
    let approvalRequest: ExpenseApprovalRequest | null = null;

    if (requiresApproval) {
      approvalRequest = await this.approvalRepo.save(this.approvalRepo.create({
        hotelId: input.hotelId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceEventId: input.sourceEventId,
        departmentKey: input.departmentKey,
        approvalType: this.approvalType(rows.map(row => row.category)),
        status: 'pending',
        amount: String(totalAmount),
        currency: rows[0]?.currency ?? policy.currency ?? 'VND',
        reason: input.reason,
        requestedByUserId: input.actor?.userId,
        requestedByName: input.actor?.name,
        items: rows,
        attachments: input.attachments ?? [],
        approvalPolicy: policy,
        metadata: input.metadata ?? {},
      }));
    }

    const records = await this.recordRepo.save(rows.map(row => this.recordRepo.create({
      hotelId: input.hotelId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceEventId: input.sourceEventId,
      approvalRequestId: approvalRequest?.id,
      departmentKey: input.departmentKey,
      category: row.category,
      itemName: row.itemName,
      quantity: String(row.quantity ?? 1),
      unitCost: String(row.unitCost ?? row.amount ?? 0),
      amount: String(row.amount ?? (row.unitCost ?? 0) * (row.quantity ?? 1)),
      currency: row.currency ?? policy.currency ?? 'VND',
      status,
      requestedByUserId: input.actor?.userId,
      requestedByName: input.actor?.name,
      approvedByName: status === 'auto_approved' ? 'system:auto_approved' : undefined,
      approvedAt: status === 'auto_approved' ? new Date() : undefined,
      attachments: row.attachments ?? input.attachments ?? [],
      metadata: {
        ...(input.metadata ?? {}),
        ...(row.metadata ?? {}),
        approvalPolicy: policy,
      },
    })));
    return { records, approvalRequest };
  }

  listRecords(hotelId: string, query: { status?: ExpenseRecordStatus; sourceType?: ExpenseSourceType; from?: string; to?: string } = {}) {
    const qb = this.recordRepo.createQueryBuilder('record').where('record.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('record.status = :status', { status: query.status });
    if (query.sourceType) qb.andWhere('record.sourceType = :sourceType', { sourceType: query.sourceType });
    if (query.from) qb.andWhere('record.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('record.createdAt <= :to', { to: new Date(query.to) });
    return qb.orderBy('record.createdAt', 'DESC').limit(500).getMany();
  }

  listApprovals(hotelId: string, query: { status?: ExpenseApprovalStatus; sourceType?: ExpenseSourceType; from?: string; to?: string } = {}) {
    const qb = this.approvalRepo.createQueryBuilder('approval').where('approval.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('approval.status = :status', { status: query.status });
    if (query.sourceType) qb.andWhere('approval.sourceType = :sourceType', { sourceType: query.sourceType });
    if (query.from) qb.andWhere('approval.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('approval.createdAt <= :to', { to: new Date(query.to) });
    return qb.orderBy('approval.createdAt', 'DESC').limit(500).getMany();
  }

  async decideApproval(hotelId: string, id: string, decision: 'approved' | 'rejected', actor: ExpenseActor, note?: string) {
    const approval = await this.approvalRepo.findOne({ where: { id, hotelId } });
    if (!approval) throw new NotFoundException('EXPENSE_APPROVAL_NOT_FOUND');
    if (approval.status !== 'pending') throw new BadRequestException('EXPENSE_APPROVAL_ALREADY_DECIDED');
    approval.status = decision;
    if (decision === 'approved') {
      approval.approvedByUserId = actor.userId;
      approval.approvedByName = actor.name;
      approval.approvedAt = new Date();
    } else {
      approval.rejectedByUserId = actor.userId;
      approval.rejectedByName = actor.name;
      approval.rejectedAt = new Date();
      approval.rejectedReason = note;
    }
    const saved = await this.approvalRepo.save(approval);
    await this.recordRepo.createQueryBuilder()
      .update(ExpenseRecord)
      .set(decision === 'approved'
        ? { status: 'approved', approvedByUserId: actor.userId, approvedByName: actor.name, approvedAt: new Date() }
        : { status: 'rejected', rejectedByUserId: actor.userId, rejectedByName: actor.name, rejectedAt: new Date(), rejectedReason: note })
      .where('"hotelId" = :hotelId AND "approvalRequestId" = :id', { hotelId, id })
      .execute();
    return saved;
  }

  async getReport(hotelId: string, from?: string, to?: string) {
    const records = await this.listRecords(hotelId, { from, to });
    const officialStatuses = ['auto_approved', 'approved'];
    const officialAmount = records
      .filter(record => officialStatuses.includes(record.status))
      .reduce((sum, record) => sum + Number(record.amount ?? 0), 0);
    const pendingAmount = records
      .filter(record => record.status === 'pending_approval')
      .reduce((sum, record) => sum + Number(record.amount ?? 0), 0);
    return {
      totalRecords: records.length,
      officialAmount,
      pendingAmount,
      byStatus: this.countBy(records, 'status'),
      byCategory: this.countBy(records, 'category'),
      bySourceType: this.countBy(records, 'sourceType'),
    };
  }

  private normalizePolicy(policy?: ExpensePolicy): ExpensePolicy {
    return {
      enabled: policy?.enabled ?? true,
      autoApproveBelow: Number(policy?.autoApproveBelow ?? 200000),
      managerApprovalFrom: Number(policy?.managerApprovalFrom ?? 200000),
      financeApprovalFrom: Number(policy?.financeApprovalFrom ?? 1000000),
      currency: policy?.currency ?? 'VND',
    };
  }

  private async resolvePolicy(hotelId: string, policy?: ExpensePolicy): Promise<ExpensePolicy> {
    if (policy) return this.normalizePolicy(policy);
    try {
      const hotel = await this.hotels.findBySlug(hotelId);
      return this.normalizePolicy(hotel.settings?.expenseApprovalPolicy);
    } catch {
      return this.normalizePolicy();
    }
  }

  private approvalType(categories: ExpenseCategory[]) {
    const unique = Array.from(new Set(categories));
    if (unique.length === 1 && ['material', 'labor', 'vendor'].includes(unique[0])) return unique[0] as any;
    return 'mixed';
  }

  private countBy(rows: any[], key: string) {
    return rows.reduce<Record<string, number>>((acc, row) => {
      acc[row[key]] = (acc[row[key]] ?? 0) + 1;
      return acc;
    }, {});
  }
}
