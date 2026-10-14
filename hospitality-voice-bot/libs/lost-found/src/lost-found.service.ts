import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StatusCatalog } from '@app/hotel';
import {
  LostFoundCase,
  LostFoundCaseStatus,
  LostFoundCaseType,
  LostFoundEvent,
  LostFoundStorageLocation,
  LostFoundTask,
  LostFoundTaskStatus,
} from './entities/lost-found.entity';

const ENDED_CASE_STATUSES: LostFoundCaseStatus[] = ['not_found', 'dormant', 'returned', 'archived', 'cancelled'];
const VALID_CASE_STATUSES: LostFoundCaseStatus[] = [
  'reported',
  'searching',
  'pending_guest_info',
  'not_found',
  'dormant',
  'reopened',
  'found',
  'matched',
  'return_scheduled',
  'returned',
  'archived',
  'cancelled',
];
const VALID_TASK_STATUSES: LostFoundTaskStatus[] = ['open', 'claimed', 'done', 'cancelled'];

@Injectable()
export class LostFoundService {
  constructor(
    @InjectRepository(LostFoundCase) private readonly caseRepo: Repository<LostFoundCase>,
    @InjectRepository(LostFoundTask) private readonly taskRepo: Repository<LostFoundTask>,
    @InjectRepository(LostFoundEvent) private readonly eventRepo: Repository<LostFoundEvent>,
    @InjectRepository(LostFoundStorageLocation) private readonly storageRepo: Repository<LostFoundStorageLocation>,
    @InjectRepository(StatusCatalog) private readonly statusCatalogRepo: Repository<StatusCatalog>,
  ) {}

  async createCase(hotelId: string, data: Partial<LostFoundCase>, actor?: string) {
    const now = Date.now();
    const type = data.type ?? 'lost_report';
    const assignedDepartmentKey = data.assignedDepartmentKey ?? this.defaultDepartmentFor(data);
    const saved = await this.caseRepo.save(this.caseRepo.create({
      ...data,
      hotelId,
      caseCode: data.caseCode ?? `LF-${now.toString(36).toUpperCase()}`,
      type,
      status: data.status ?? 'reported',
      itemCategory: data.itemCategory ?? 'other',
      locationType: data.locationType ?? 'other',
      attachments: Array.isArray(data.attachments) ? data.attachments : [],
      assignedDepartmentKey,
      firstResponseDueAt: data.firstResponseDueAt ?? this.addMinutes(now, 30),
      initialSearchDueAt: data.initialSearchDueAt ?? this.addHours(now, 4),
      nextFollowUpAt: data.nextFollowUpAt ?? this.addDays(now, 1),
      retentionUntil: data.retentionUntil ?? this.addDays(now, 90),
      metadata: {
        ...(data.metadata ?? {}),
        sourceType: type,
      },
    }));
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      caseId: saved.id,
      eventType: 'reported',
      fromStatus: 'none',
      toStatus: saved.status,
      actor,
      note: data.description,
      attachments: saved.attachments,
      payload: { type: saved.type, itemCategory: saved.itemCategory },
    }));
    await this.createTask(hotelId, saved.id, {
      title: type === 'found_item' ? 'Xác minh và lưu kho đồ tìm thấy' : 'Kiểm tra thông tin và tìm kiếm ban đầu',
      assignedDepartmentKey,
      dueAt: saved.initialSearchDueAt,
      metadata: { autoCreated: true },
    }, actor);
    return this.getCase(hotelId, saved.id);
  }

  listCases(hotelId: string, query: { status?: LostFoundCaseStatus; type?: LostFoundCaseType; from?: string; to?: string; q?: string } = {}) {
    const qb = this.caseRepo.createQueryBuilder('item').where('item.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('item.status = :status', { status: query.status });
    if (query.type) qb.andWhere('item.type = :type', { type: query.type });
    if (query.from) qb.andWhere('item.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('item.createdAt <= :to', { to: new Date(query.to) });
    if (query.q?.trim()) {
      qb.andWhere('(item.caseCode ILIKE :q OR item.itemName ILIKE :q OR item.description ILIKE :q OR item.guestName ILIKE :q OR item.roomNumber ILIKE :q OR item.locationText ILIKE :q)', { q: `%${query.q.trim()}%` });
    }
    return qb.orderBy('item.updatedAt', 'DESC').limit(200).getMany();
  }

  listStorageLocations(hotelId: string, includeDisabled = false) {
    const qb = this.storageRepo.createQueryBuilder('storage').where('storage.hotelId = :hotelId', { hotelId });
    if (!includeDisabled) qb.andWhere('storage.enabled = true');
    return qb.orderBy('storage.enabled', 'DESC').addOrderBy('storage.code', 'ASC').getMany();
  }

  async createStorageLocation(hotelId: string, data: Partial<LostFoundStorageLocation>) {
    const code = data.code?.trim();
    if (!code) throw new BadRequestException('LOST_FOUND_STORAGE_CODE_REQUIRED');
    const exists = await this.storageRepo.findOne({ where: { hotelId, code } });
    if (exists) throw new BadRequestException('LOST_FOUND_STORAGE_CODE_EXISTS');
    return this.storageRepo.save(this.storageRepo.create({
      ...data,
      hotelId,
      code,
      name: this.localizedName(data.name, code),
      enabled: data.enabled ?? true,
      metadata: data.metadata ?? {},
    }));
  }

  async updateStorageLocation(hotelId: string, id: string, data: Partial<LostFoundStorageLocation>) {
    const item = await this.storageRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_STORAGE_NOT_FOUND');
    const code = data.code?.trim() ?? item.code;
    if (code !== item.code) {
      const exists = await this.storageRepo.findOne({ where: { hotelId, code } });
      if (exists) throw new BadRequestException('LOST_FOUND_STORAGE_CODE_EXISTS');
    }
    return this.storageRepo.save({
      ...item,
      ...data,
      hotelId,
      code,
      name: data.name ? this.localizedName(data.name, code) : item.name,
      metadata: {
        ...(item.metadata ?? {}),
        ...(data.metadata ?? {}),
      },
    });
  }

  async disableStorageLocation(hotelId: string, id: string) {
    const item = await this.storageRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_STORAGE_NOT_FOUND');
    item.enabled = false;
    return this.storageRepo.save(item);
  }

  async getCase(hotelId: string, id: string) {
    const item = await this.caseRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
    const [tasks, events] = await Promise.all([
      this.taskRepo.find({ where: { hotelId, caseId: id }, order: { createdAt: 'DESC' } }),
      this.eventRepo.find({ where: { hotelId, caseId: id }, order: { createdAt: 'DESC' } }),
    ]);
    const storageLocation = item.storageLocationId
      ? await this.storageRepo.findOne({ where: { id: item.storageLocationId, hotelId } })
      : null;
    return { ...item, tasks, events, storageLocation };
  }

  async getGuestCase(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string }) {
    const item = await this.getCase(hotelId, id);
    const metadata = item.metadata ?? {};
    if (metadata.sourceApiKeyId && context.apiKeyId && metadata.sourceApiKeyId === context.apiKeyId) return item;
    if (metadata.sessionId && context.sessionId && metadata.sessionId === context.sessionId) return item;
    throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
  }

  async listRecentCasesForSource(hotelId: string, query: { sourceApiKeyId?: string; sessionId?: string; endedSinceDays?: number } = {}) {
    const endedSince = new Date(Date.now() - Math.max(1, Number(query.endedSinceDays ?? 7)) * 24 * 60 * 60 * 1000);
    const qb = this.caseRepo.createQueryBuilder('item').where('item.hotelId = :hotelId', { hotelId });
    if (query.sourceApiKeyId || query.sessionId) {
      qb.andWhere(`((item.metadata ->> 'sourceApiKeyId') = :sourceApiKeyId OR (item.metadata ->> 'sessionId') = :sessionId)`, {
        sourceApiKeyId: query.sourceApiKeyId ?? '',
        sessionId: query.sessionId ?? '',
      });
    }
    qb.andWhere('(item.status NOT IN (:...endedStatuses) OR item.updatedAt >= :endedSince)', {
      endedStatuses: ENDED_CASE_STATUSES,
      endedSince,
    });
    return qb.orderBy('item.updatedAt', 'DESC').limit(80).getMany();
  }

  async listStaffCasesInbox(hotelId: string, query: { department?: string; statusGroup?: 'active' | 'ended' | 'all'; limit?: number } = {}) {
    const statusGroup = query.statusGroup ?? 'active';
    const qb = this.caseRepo.createQueryBuilder('item').where('item.hotelId = :hotelId', { hotelId });
    if (statusGroup === 'active') {
      qb.andWhere('item.status NOT IN (:...endedStatuses)', { endedStatuses: ENDED_CASE_STATUSES });
    } else if (statusGroup === 'ended') {
      qb.andWhere('item.status IN (:...endedStatuses)', { endedStatuses: ENDED_CASE_STATUSES });
    }
    if (query.department && query.department !== 'all') {
      qb.andWhere('item.assignedDepartmentKey = :department', { department: query.department });
    }
    const rows = await qb.orderBy('item.updatedAt', 'DESC').limit(Math.max(1, Number(query.limit ?? 50))).getMany();
    const caseIds = rows.map(item => item.id);
    const tasks = caseIds.length
      ? await this.taskRepo.createQueryBuilder('task')
        .where('task.hotelId = :hotelId', { hotelId })
        .andWhere('task.caseId IN (:...caseIds)', { caseIds })
        .orderBy('task.createdAt', 'DESC')
        .getMany()
      : [];
    const tasksByCase = new Map<string, LostFoundTask[]>();
    for (const task of tasks) {
      const current = tasksByCase.get(task.caseId) ?? [];
      current.push(task);
      tasksByCase.set(task.caseId, current);
    }
    return rows.map(item => ({
      ...item,
      tasks: tasksByCase.get(item.id) ?? [],
      statusGroup: ENDED_CASE_STATUSES.includes(item.status) ? 'ended' : 'active',
    }));
  }

  async updateCaseStatus(hotelId: string, id: string, status: LostFoundCaseStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>, attachments?: Array<Record<string, any>>) {
    const item = await this.caseRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
    await this.assertStatusTransition(item.status, status);
    const previous = item.status;
    item.status = status;
    item.returnedAt = status === 'returned' ? new Date() : item.returnedAt;
    if (Array.isArray(attachments) && attachments.length) {
      item.attachments = [...(item.attachments ?? []), ...attachments];
    }
    item.metadata = {
      ...(item.metadata ?? {}),
      ...(metadataPatch ?? {}),
      lastStatusNote: note,
      lastStatusActor: actor,
      lastStatusAt: new Date().toISOString(),
    };
    const saved = await this.caseRepo.save(item);
    await this.eventRepo.save(this.eventRepo.create({ hotelId, caseId: id, eventType: `status.${status}`, fromStatus: previous, toStatus: status, actor, note, attachments: attachments ?? [] }));
    return this.getCase(hotelId, saved.id);
  }

  async updateCase(hotelId: string, id: string, data: Partial<LostFoundCase>, actor?: string) {
    const item = await this.caseRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
    const saved = await this.caseRepo.save({
      ...item,
      ...data,
      hotelId,
      attachments: Array.isArray(data.attachments) ? data.attachments : item.attachments,
      metadata: {
        ...(item.metadata ?? {}),
        ...(data.metadata ?? {}),
      },
    });
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      caseId: id,
      eventType: 'updated',
      fromStatus: item.status,
      toStatus: saved.status,
      actor,
      note: data.description,
      attachments: Array.isArray(data.attachments) ? data.attachments : [],
      payload: { action: 'updated' },
    }));
    return this.getCase(hotelId, saved.id);
  }

  async storeCase(hotelId: string, id: string, data: { storageLocationId: string; storageSlot?: string; note?: string; actorUserId?: string; actorName?: string; attachments?: Array<Record<string, any>> }, actor?: string) {
    const item = await this.caseRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
    const storage = await this.storageRepo.findOne({ where: { id: data.storageLocationId, hotelId, enabled: true } });
    if (!storage) throw new NotFoundException('LOST_FOUND_STORAGE_NOT_FOUND');
    const previous = item.storageStatus ?? 'not_stored';
    item.storageStatus = 'stored';
    item.storageLocationId = storage.id;
    item.storageCode = storage.code;
    item.storageSlot = data.storageSlot ?? item.storageSlot;
    item.storageNote = data.note ?? item.storageNote;
    item.storedAt = new Date();
    item.storedByUserId = data.actorUserId ?? item.storedByUserId;
    item.storedByName = data.actorName ?? actor ?? item.storedByName;
    if (Array.isArray(data.attachments) && data.attachments.length) {
      item.attachments = [...(item.attachments ?? []), ...data.attachments];
    }
    const saved = await this.caseRepo.save(item);
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      caseId: id,
      eventType: 'storage.stored',
      fromStatus: previous,
      toStatus: 'stored',
      actor,
      note: data.note,
      attachments: data.attachments ?? [],
      payload: { storageLocationId: storage.id, storageCode: storage.code, storageSlot: data.storageSlot },
    }));
    return this.getCase(hotelId, saved.id);
  }

  async releaseCaseFromStorage(hotelId: string, id: string, data: { note?: string; releasedByName?: string; attachments?: Array<Record<string, any>> }, actor?: string) {
    const item = await this.caseRepo.findOne({ where: { id, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
    const previous = item.storageStatus ?? 'not_stored';
    item.storageStatus = 'released';
    item.storageNote = data.note ?? item.storageNote;
    item.releasedAt = new Date();
    item.releasedByName = data.releasedByName ?? actor ?? item.releasedByName;
    if (Array.isArray(data.attachments) && data.attachments.length) {
      item.attachments = [...(item.attachments ?? []), ...data.attachments];
    }
    const saved = await this.caseRepo.save(item);
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      caseId: id,
      eventType: 'storage.released',
      fromStatus: previous,
      toStatus: 'released',
      actor,
      note: data.note,
      attachments: data.attachments ?? [],
      payload: { storageLocationId: item.storageLocationId, storageCode: item.storageCode, releasedByName: data.releasedByName },
    }));
    return this.getCase(hotelId, saved.id);
  }

  async createTask(hotelId: string, caseId: string, data: Partial<LostFoundTask>, actor?: string) {
    const item = await this.caseRepo.findOne({ where: { id: caseId, hotelId } });
    if (!item) throw new NotFoundException('LOST_FOUND_CASE_NOT_FOUND');
    const saved = await this.taskRepo.save(this.taskRepo.create({
      ...data,
      hotelId,
      caseId,
      taskCode: data.taskCode ?? `LFT-${Date.now().toString(36).toUpperCase()}`,
      title: data.title ?? 'Lost & Found task',
      status: data.status ?? 'open',
      metadata: data.metadata ?? {},
    }));
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      caseId,
      taskId: saved.id,
      eventType: 'task.created',
      toStatus: saved.status,
      actor,
      note: saved.note,
      payload: { title: saved.title },
    }));
    return this.getCase(hotelId, caseId);
  }

  async updateTaskStatus(hotelId: string, caseId: string, taskId: string, status: LostFoundTaskStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    if (!VALID_TASK_STATUSES.includes(status)) throw new BadRequestException('INVALID_LOST_FOUND_TASK_STATUS');
    const task = await this.taskRepo.findOne({ where: { id: taskId, caseId, hotelId } });
    if (!task) throw new NotFoundException('LOST_FOUND_TASK_NOT_FOUND');
    const previous = task.status;
    task.status = status;
    task.completedAt = status === 'done' ? new Date() : task.completedAt;
    task.note = note ?? task.note;
    task.metadata = { ...(task.metadata ?? {}), ...(metadataPatch ?? {}) };
    const saved = await this.taskRepo.save(task);
    await this.eventRepo.save(this.eventRepo.create({
      hotelId,
      caseId,
      taskId,
      eventType: `task.${status}`,
      fromStatus: previous,
      toStatus: status,
      actor,
      note,
    }));
    return this.getCase(hotelId, saved.caseId);
  }

  async cancelGuestCase(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string; reason?: string }) {
    const item = await this.getGuestCase(hotelId, id, context);
    if (!['reported', 'pending_guest_info'].includes(item.status)) throw new BadRequestException('LOST_FOUND_CASE_CANNOT_CANCEL');
    return this.updateCaseStatus(hotelId, id, 'cancelled', context.reason, 'guest');
  }

  private defaultDepartmentFor(data: Partial<LostFoundCase>) {
    if (data.locationType === 'room') return 'housekeeping';
    return 'frontdesk';
  }

  private addMinutes(now: number, minutes: number) {
    return new Date(now + minutes * 60 * 1000);
  }

  private addHours(now: number, hours: number) {
    return new Date(now + hours * 60 * 60 * 1000);
  }

  private addDays(now: number, days: number) {
    return new Date(now + days * 24 * 60 * 60 * 1000);
  }

  private localizedName(value: any, fallback: string) {
    if (typeof value === 'string') return { vi: value, en: value };
    if (value && typeof value === 'object') return value;
    return { vi: fallback, en: fallback };
  }

  private async assertStatusTransition(current: LostFoundCaseStatus, next: LostFoundCaseStatus) {
    if (current === next) return;
    if (ENDED_CASE_STATUSES.includes(current)) throw new BadRequestException('LOST_FOUND_CASE_ALREADY_ENDED');
    const statuses = await this.statusCatalogRepo.find({ where: { domain: 'lost_found_case' }, order: { priority: 'ASC' } });
    const currentRow = statuses.find(item => item.value === current);
    const nextRow = statuses.find(item => item.value === next);
    if (!nextRow && !VALID_CASE_STATUSES.includes(next)) throw new BadRequestException('INVALID_LOST_FOUND_CASE_STATUS');
    if (!currentRow || !nextRow) return;
    const allowedTo = Array.isArray(currentRow.metadata?.allowedTo) ? currentRow.metadata.allowedTo : [];
    if (allowedTo.length && !allowedTo.includes(next)) {
      throw new BadRequestException(`INVALID_LOST_FOUND_TRANSITION:${current}->${next}`);
    }
    if (!allowedTo.length && Number(nextRow.priority ?? 0) <= Number(currentRow.priority ?? 0) && !nextRow.terminal) {
      throw new BadRequestException(`INVALID_LOST_FOUND_TRANSITION:${current}->${next}`);
    }
  }
}
