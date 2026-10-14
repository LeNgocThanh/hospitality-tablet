import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ExpenseService } from '@app/expense';
import { HotelService } from '@app/hotel';
import { RagService } from '@app/rag';
import { MaintenanceGoogleSheetsService } from './maintenance-google-sheets.service';
import {
  MaintenanceCategory,
  MaintenanceKnowledgeCase,
  MaintenanceKnowledgeCaseStatus,
  MaintenanceKnowledgePublication,
  MaintenanceKnowledgePublicationTarget,
  MaintenanceSeverity,
  MaintenanceTicket,
  MaintenanceTicketEvent,
  MaintenanceTicketStatus,
  MaintenanceWorkStage,
} from './entities/maintenance.entity';

const ACTIVE_STATUSES: MaintenanceTicketStatus[] = ['submitted', 'triaged', 'inspection_started', 'inspected', 'approval_required', 'approved', 'rejected', 'accepted', 'inspecting', 'repair_started', 'waiting_parts', 'fixing', 'repaired', 'verification_required', 'resolved', 'verified', 'cannot_access_room', 'external_vendor_required', 'on_hold'];
const ENDED_STATUSES: MaintenanceTicketStatus[] = ['completed', 'cancelled', 'duplicate'];
const VALID_STATUSES: MaintenanceTicketStatus[] = [...ACTIVE_STATUSES, ...ENDED_STATUSES];
const DEFAULT_SLA_BY_SEVERITY: Record<MaintenanceSeverity, { responseMinutes: number; completionHours: number }> = {
  low: { responseMinutes: 120, completionHours: 72 },
  medium: { responseMinutes: 30, completionHours: 24 },
  high: { responseMinutes: 15, completionHours: 8 },
  urgent: { responseMinutes: 5, completionHours: 2 },
};

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @InjectRepository(MaintenanceCategory) private readonly categoryRepo: Repository<MaintenanceCategory>,
    @InjectRepository(MaintenanceTicket) private readonly ticketRepo: Repository<MaintenanceTicket>,
    @InjectRepository(MaintenanceTicketEvent) private readonly eventRepo: Repository<MaintenanceTicketEvent>,
    @InjectRepository(MaintenanceKnowledgeCase) private readonly knowledgeCaseRepo: Repository<MaintenanceKnowledgeCase>,
    @InjectRepository(MaintenanceKnowledgePublication) private readonly knowledgePublicationRepo: Repository<MaintenanceKnowledgePublication>,
    private readonly expenses: ExpenseService,
    private readonly hotels: HotelService,
    private readonly googleSheets: MaintenanceGoogleSheetsService,
    private readonly rag: RagService,
  ) {}

  listCategories(hotelId: string) {
    return this.categoryRepo.find({ where: { hotelId }, order: { priority: 'ASC', createdAt: 'DESC' } });
  }

  saveCategory(hotelId: string, data: Partial<MaintenanceCategory>) {
    return this.categoryRepo.save(this.categoryRepo.create({ ...data, hotelId }));
  }

  async updateCategory(hotelId: string, id: string, data: Partial<MaintenanceCategory>) {
    const category = await this.categoryRepo.findOne({ where: { id, hotelId } });
    if (!category) throw new NotFoundException('MAINTENANCE_CATEGORY_NOT_FOUND');
    return this.categoryRepo.save({ ...category, ...data, hotelId });
  }

  async deleteCategory(hotelId: string, id: string) {
    const category = await this.categoryRepo.findOne({ where: { id, hotelId } });
    if (!category) throw new NotFoundException('MAINTENANCE_CATEGORY_NOT_FOUND');
    const used = await this.ticketRepo.count({ where: { hotelId, categoryId: id } });
    if (used > 0) {
      return this.categoryRepo.save({
        ...category,
        enabled: false,
        metadata: { ...(category.metadata ?? {}), archivedAt: new Date().toISOString(), archivedReason: 'used_in_tickets' },
      });
    }
    await this.categoryRepo.delete({ id, hotelId });
    return { success: true };
  }

  async getCatalog(hotelId: string) {
    const categories = await this.categoryRepo.find({ where: { hotelId, enabled: true }, order: { priority: 'ASC', createdAt: 'DESC' } });
    return { categories };
  }

  async createTicket(hotelId: string, data: Partial<MaintenanceTicket> & { sessionId?: string }) {
    if (!data.description?.trim() && !this.pickLocalizedText(data.title).trim()) {
      throw new BadRequestException('MAINTENANCE_DESCRIPTION_REQUIRED');
    }
    const category = data.categoryId
      ? await this.categoryRepo.findOne({ where: { id: data.categoryId, hotelId, enabled: true } })
      : null;
    if (data.categoryId && !category) throw new BadRequestException('MAINTENANCE_CATEGORY_NOT_FOUND');
    const severity = this.normalizeSeverity(data.severity);
    const sla = await this.resolveSlaPolicy(hotelId, severity);
    const createdAt = new Date();
    const locationType = data.locationType ?? 'room';
    const roomNumber = locationType === 'room' ? data.roomNumber : undefined;
    const area = locationType === 'room' ? undefined : data.area;
    const ticket = await this.ticketRepo.save(this.ticketRepo.create({
      ...data,
      roomNumber,
      area,
      hotelId,
      ticketCode: data.ticketCode ?? `MT-${Date.now().toString(36).toUpperCase()}`,
      title: data.title ?? category?.name ?? { vi: 'Yêu cầu bảo trì', en: 'Maintenance request' },
      severity,
      locationType,
      status: data.status ?? 'submitted',
      priority: data.priority ?? this.priorityFromSeverity(severity),
      assignedDepartmentKey: data.assignedDepartmentKey ?? 'maintenance',
      responseDueAt: data.responseDueAt ?? this.addMinutes(createdAt, sla.responseMinutes),
      completionDueAt: data.completionDueAt ?? this.addHours(createdAt, sla.completionHours),
      metadata: {
        ...(data.metadata ?? {}),
        sessionId: data.sessionId,
        categoryKey: category?.key,
        duePolicySnapshot: sla,
      },
    }));
    await this.addEvent(ticket, 'submitted', {
      fromStatus: 'none',
      toStatus: ticket.status,
      actor: data.metadata?.actor,
      note: data.description,
      payload: { source: data.metadata?.sourceApiKeyLabel, roomNumber: ticket.roomNumber, area: ticket.area },
    });
    return this.getTicket(hotelId, ticket.id);
  }

  async getTicket(hotelId: string, id: string) {
    const ticket = await this.ticketRepo.findOne({ where: { id, hotelId } });
    if (!ticket) throw new NotFoundException('MAINTENANCE_TICKET_NOT_FOUND');
    const events = await this.eventRepo.find({ where: { hotelId, ticketId: id }, order: { createdAt: 'DESC' } });
    return { ...ticket, events };
  }

  async createKnowledgeCaseFromTicket(hotelId: string, ticketId: string, actor?: string) {
    const ticket = await this.getTicket(hotelId, ticketId);
    if (!['verified', 'completed'].includes(ticket.status)) {
      throw new BadRequestException('MAINTENANCE_KNOWLEDGE_SOURCE_NOT_READY');
    }
    const existing = await this.knowledgeCaseRepo.findOne({ where: { hotelId, sourceTicketId: ticketId } });
    if (existing && !['rejected', 'archived'].includes(existing.status)) return this.getKnowledgeCase(hotelId, existing.id);
    const draft = this.buildKnowledgeDraft(ticket);
    const saved = await this.knowledgeCaseRepo.save(this.knowledgeCaseRepo.create({
      hotelId,
      sourceTicketId: ticketId,
      categoryId: ticket.categoryId,
      status: 'draft',
      createdBy: actor,
      ...draft,
    }));
    return this.getKnowledgeCase(hotelId, saved.id);
  }

  listKnowledgeCases(hotelId: string, query: { status?: MaintenanceKnowledgeCaseStatus; categoryId?: string; sourceTicketId?: string } = {}) {
    const qb = this.knowledgeCaseRepo.createQueryBuilder('knowledgeCase').where('knowledgeCase.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('knowledgeCase.status = :status', { status: query.status });
    if (query.categoryId) qb.andWhere('knowledgeCase.categoryId = :categoryId', { categoryId: query.categoryId });
    if (query.sourceTicketId) qb.andWhere('knowledgeCase.sourceTicketId = :sourceTicketId', { sourceTicketId: query.sourceTicketId });
    return qb.orderBy('knowledgeCase.updatedAt', 'DESC').getMany();
  }

  async getKnowledgeCase(hotelId: string, id: string) {
    const knowledgeCase = await this.knowledgeCaseRepo.findOne({ where: { id, hotelId } });
    if (!knowledgeCase) throw new NotFoundException('MAINTENANCE_KNOWLEDGE_CASE_NOT_FOUND');
    const publications = await this.knowledgePublicationRepo.find({ where: { hotelId, caseId: id }, order: { createdAt: 'DESC' } });
    return { ...knowledgeCase, publications };
  }

  async listKnowledgePublications(hotelId: string, caseId: string) {
    await this.getKnowledgeCase(hotelId, caseId);
    return this.knowledgePublicationRepo.find({ where: { hotelId, caseId }, order: { createdAt: 'DESC' } });
  }

  async updateKnowledgeCase(hotelId: string, id: string, data: Partial<MaintenanceKnowledgeCase>) {
    const knowledgeCase = await this.knowledgeCaseRepo.findOne({ where: { id, hotelId } });
    if (!knowledgeCase) throw new NotFoundException('MAINTENANCE_KNOWLEDGE_CASE_NOT_FOUND');
    if (knowledgeCase.status === 'published') throw new BadRequestException('MAINTENANCE_KNOWLEDGE_CASE_ALREADY_PUBLISHED');
    const saved = await this.knowledgeCaseRepo.save({
      ...knowledgeCase,
      ...data,
      id,
      hotelId,
      sourceTicketId: knowledgeCase.sourceTicketId,
      status: data.status ?? knowledgeCase.status,
    });
    return this.getKnowledgeCase(hotelId, saved.id);
  }

  async updateKnowledgeCaseStatus(hotelId: string, id: string, status: MaintenanceKnowledgeCaseStatus, actor?: string) {
    const knowledgeCase = await this.knowledgeCaseRepo.findOne({ where: { id, hotelId } });
    if (!knowledgeCase) throw new NotFoundException('MAINTENANCE_KNOWLEDGE_CASE_NOT_FOUND');
    this.assertKnowledgeCaseStatus(status);
    if (knowledgeCase.status === 'published' && status !== 'archived') {
      throw new BadRequestException('MAINTENANCE_KNOWLEDGE_CASE_ALREADY_PUBLISHED');
    }
    knowledgeCase.status = status;
    if (['approved', 'rejected'].includes(status)) {
      knowledgeCase.reviewedBy = actor;
      knowledgeCase.reviewedAt = new Date();
    }
    const saved = await this.knowledgeCaseRepo.save(knowledgeCase);
    return this.getKnowledgeCase(hotelId, saved.id);
  }

  async deleteKnowledgeCase(hotelId: string, id: string) {
    const knowledgeCase = await this.knowledgeCaseRepo.findOne({ where: { id, hotelId } });
    if (!knowledgeCase) throw new NotFoundException('MAINTENANCE_KNOWLEDGE_CASE_NOT_FOUND');
    await this.knowledgePublicationRepo.delete({ hotelId, caseId: id });
    await this.knowledgeCaseRepo.delete({ id, hotelId });
    return { success: true };
  }

  async publishKnowledgeCase(hotelId: string, id: string, data: {
    targetType: MaintenanceKnowledgePublicationTarget;
    targetId?: string;
    payloadSnapshot?: Record<string, any>;
  }, actor?: string) {
    const knowledgeCase = await this.knowledgeCaseRepo.findOne({ where: { id, hotelId } });
    if (!knowledgeCase) throw new NotFoundException('MAINTENANCE_KNOWLEDGE_CASE_NOT_FOUND');
    if (!['approved', 'published'].includes(knowledgeCase.status)) {
      throw new BadRequestException('MAINTENANCE_KNOWLEDGE_CASE_NOT_APPROVED');
    }
    this.assertKnowledgePublicationTarget(data.targetType);
    const payloadSnapshot = data.payloadSnapshot ?? this.buildKnowledgePublicationPayload(knowledgeCase, data.targetType);
    if (data.targetType === 'internal_rag') {
      await this.publishKnowledgeCaseToInternalRag(knowledgeCase);
    }
    const publication = await this.knowledgePublicationRepo.save(this.knowledgePublicationRepo.create({
      caseId: id,
      hotelId,
      targetType: data.targetType,
      targetId: data.targetId,
      status: 'published',
      payloadSnapshot,
      publishedBy: actor,
    }));
    knowledgeCase.status = 'published';
    knowledgeCase.publishedAt = knowledgeCase.publishedAt ?? new Date();
    await this.knowledgeCaseRepo.save(knowledgeCase);
    return { case: await this.getKnowledgeCase(hotelId, id), publication };
  }

  async getGuestTicket(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string }) {
    const ticket = await this.getTicket(hotelId, id);
    const metadata = ticket.metadata ?? {};
    if (metadata.sourceApiKeyId && context.apiKeyId && metadata.sourceApiKeyId === context.apiKeyId) return ticket;
    if (metadata.sessionId && context.sessionId && metadata.sessionId === context.sessionId) return ticket;
    throw new NotFoundException('MAINTENANCE_TICKET_NOT_FOUND');
  }

  async listRecentTicketsForSource(hotelId: string, query: { sourceApiKeyId?: string; sessionId?: string; endedSinceDays?: number } = {}) {
    const endedSince = new Date(Date.now() - Math.max(1, Number(query.endedSinceDays ?? 2)) * 24 * 60 * 60 * 1000);
    const qb = this.ticketRepo.createQueryBuilder('ticket').where('ticket.hotelId = :hotelId', { hotelId });
    if (query.sourceApiKeyId || query.sessionId) {
      qb.andWhere(`((ticket.metadata ->> 'sourceApiKeyId') = :sourceApiKeyId OR (ticket.metadata ->> 'sessionId') = :sessionId)`, {
        sourceApiKeyId: query.sourceApiKeyId ?? '',
        sessionId: query.sessionId ?? '',
      });
    }
    qb.andWhere('(ticket.status NOT IN (:...endedStatuses) OR ticket.updatedAt >= :endedSince)', { endedStatuses: ENDED_STATUSES, endedSince });
    return qb.orderBy('ticket.updatedAt', 'DESC').limit(80).getMany();
  }

  async cancelGuestTicket(hotelId: string, id: string, context: { apiKeyId?: string; sessionId?: string; reason?: string }) {
    const ticket = await this.getGuestTicket(hotelId, id, context);
    if (ticket.status !== 'submitted') throw new BadRequestException('MAINTENANCE_TICKET_CANNOT_CANCEL');
    return this.updateTicketStatus(hotelId, id, 'cancelled', context.reason, 'guest');
  }

  listTickets(hotelId: string, query: { status?: MaintenanceTicketStatus; severity?: MaintenanceSeverity; from?: string; to?: string } = {}) {
    const qb = this.ticketRepo.createQueryBuilder('ticket').where('ticket.hotelId = :hotelId', { hotelId });
    if (query.status) qb.andWhere('ticket.status = :status', { status: query.status });
    if (query.severity) qb.andWhere('ticket.severity = :severity', { severity: query.severity });
    if (query.from) qb.andWhere('ticket.createdAt >= :from', { from: new Date(query.from) });
    if (query.to) qb.andWhere('ticket.createdAt <= :to', { to: new Date(query.to) });
    return qb.orderBy('ticket.createdAt', 'DESC').getMany();
  }

  async listStaffTicketsInbox(hotelId: string, query: { statusGroup?: 'active' | 'ended' | 'all'; limit?: number } = {}) {
    const statusGroup = query.statusGroup ?? 'active';
    const qb = this.ticketRepo.createQueryBuilder('ticket').where('ticket.hotelId = :hotelId', { hotelId });
    if (statusGroup === 'active') qb.andWhere('ticket.status IN (:...statuses)', { statuses: ACTIVE_STATUSES });
    if (statusGroup === 'ended') qb.andWhere('ticket.status IN (:...statuses)', { statuses: ENDED_STATUSES });
    const tickets = await qb.orderBy('ticket.updatedAt', 'DESC').limit(Math.min(100, Math.max(1, Number(query.limit ?? 50)))).getMany();
    return tickets.map(ticket => ({
      ...ticket,
      statusGroup: ENDED_STATUSES.includes(ticket.status) ? 'ended' : 'active',
    }));
  }

  async assignTicket(hotelId: string, id: string, data: { assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }, actor?: string) {
    const ticket = await this.ticketRepo.findOne({ where: { id, hotelId } });
    if (!ticket) throw new NotFoundException('MAINTENANCE_TICKET_NOT_FOUND');
    ticket.assignedUserId = data.assignedUserId || undefined;
    ticket.assignedUserName = data.assignedUserName || undefined;
    ticket.assignedDepartmentKey = data.assignedDepartmentKey || ticket.assignedDepartmentKey || 'maintenance';
    ticket.assignedAt = data.assignedUserId || data.assignedDepartmentKey ? new Date() : undefined;
    const saved = await this.ticketRepo.save(ticket);
    await this.addEvent(saved, 'assignment.updated', { actor, note: data.note, payload: data });
    return this.getTicket(hotelId, saved.id);
  }

  async updateTicketStatus(hotelId: string, id: string, status: MaintenanceTicketStatus, note?: string, actor?: string, metadataPatch?: Record<string, any>) {
    const ticket = await this.ticketRepo.findOne({ where: { id, hotelId } });
    if (!ticket) throw new NotFoundException('MAINTENANCE_TICKET_NOT_FOUND');
    await this.assertStatusTransition(ticket.status, status);
    if (ENDED_STATUSES.includes(ticket.status)) throw new BadRequestException('MAINTENANCE_TICKET_ALREADY_ENDED');
    const previous = ticket.status;
    ticket.status = status;
    const now = new Date();
    if (status !== 'submitted' && !ticket.respondedAt) ticket.respondedAt = now;
    if (status === 'accepted') ticket.acceptedAt = ticket.acceptedAt ?? now;
    if (status === 'inspected') ticket.inspectedAt = ticket.inspectedAt ?? new Date();
    if (status === 'repair_started') ticket.repairStartedAt = ticket.repairStartedAt ?? new Date();
    if (status === 'repaired') ticket.repairedAt = ticket.repairedAt ?? new Date();
    if (status === 'verified') ticket.verifiedAt = ticket.verifiedAt ?? new Date();
    if (status === 'approval_required') ticket.approvalStatus = 'required';
    if (status === 'approved') ticket.approvalStatus = 'approved';
    if (status === 'rejected') ticket.approvalStatus = 'rejected';
    if (status === 'resolved') {
      ticket.resolvedAt = ticket.resolvedAt ?? new Date();
      ticket.resolutionNote = note ?? ticket.resolutionNote;
    }
    if (status === 'completed' || status === 'cancelled' || status === 'duplicate') ticket.completedAt = ticket.completedAt ?? new Date();
    ticket.metadata = {
      ...(ticket.metadata ?? {}),
      ...(metadataPatch ?? {}),
      lastStatusNote: note,
      lastStatusActor: actor,
      lastStatusAt: new Date().toISOString(),
    };
    if (metadataPatch?.assignedUserId) {
      ticket.assignedUserId = metadataPatch.assignedUserId;
      ticket.assignedUserName = metadataPatch.assignedUserName;
      ticket.assignedAt = new Date();
    }
    const saved = await this.ticketRepo.save(ticket);
    await this.addEvent(saved, `status.${status}`, { fromStatus: previous, toStatus: status, actor, note, stage: this.stageFromStatus(status) });
    return this.getTicket(hotelId, saved.id);
  }

  async addWorkLog(hotelId: string, id: string, data: {
    stage?: MaintenanceWorkStage;
    eventType?: string;
    note?: string;
    attachments?: Array<Record<string, any>>;
    materials?: Array<Record<string, any>>;
    laborItems?: Array<Record<string, any>>;
    cost?: Record<string, any>;
    approval?: Record<string, any>;
    checklist?: Record<string, any>;
    nextStatus?: MaintenanceTicketStatus;
    payload?: Record<string, any>;
  }, actor?: string) {
    const ticket = await this.ticketRepo.findOne({ where: { id, hotelId } });
    if (!ticket) throw new NotFoundException('MAINTENANCE_TICKET_NOT_FOUND');
    if (ENDED_STATUSES.includes(ticket.status)) throw new BadRequestException('MAINTENANCE_TICKET_ALREADY_ENDED');
    const stage = this.normalizeStage(data.stage);
    const previous = ticket.status;
    if (!data.nextStatus && data.approval?.status === 'required') data.nextStatus = 'approval_required';
    if (data.nextStatus) {
      await this.assertStatusTransition(ticket.status, data.nextStatus);
      ticket.status = data.nextStatus;
      if (data.nextStatus !== 'submitted' && !ticket.respondedAt) ticket.respondedAt = new Date();
    }
    if (stage === 'inspection') ticket.inspectedAt = ticket.inspectedAt ?? new Date();
    if (stage === 'repair') ticket.repairStartedAt = ticket.repairStartedAt ?? new Date();
    if (stage === 'verification') ticket.verifiedAt = ticket.verifiedAt ?? new Date();
    if (data.nextStatus === 'repaired') ticket.repairedAt = ticket.repairedAt ?? new Date();
    if (data.nextStatus === 'completed' || data.nextStatus === 'cancelled' || data.nextStatus === 'duplicate') ticket.completedAt = ticket.completedAt ?? new Date();
    ticket.materials = this.mergeArray(ticket.materials, data.materials);
    ticket.laborItems = this.mergeArray(ticket.laborItems, data.laborItems);
    ticket.costSummary = this.mergeObject(ticket.costSummary, data.cost);
    ticket.checklistState = this.mergeObject(ticket.checklistState, data.checklist);
    if (data.approval?.status) ticket.approvalStatus = data.approval.status;
    ticket.metadata = {
      ...(ticket.metadata ?? {}),
      lastWorkStage: stage,
      lastWorkNote: data.note,
      lastWorkActor: actor,
      lastWorkAt: new Date().toISOString(),
    };
    const saved = await this.ticketRepo.save(ticket);
    const event = await this.addEvent(saved, data.eventType || `worklog.${stage}`, {
      fromStatus: data.nextStatus ? previous : undefined,
      toStatus: data.nextStatus,
      actor,
      note: data.note,
      stage,
      attachments: data.attachments,
      materials: data.materials,
      laborItems: data.laborItems,
      cost: data.cost,
      approval: data.approval,
      checklist: data.checklist,
      payload: data.payload ?? {},
    });
    await this.createExpenseRecordsForWorkLog(saved, event, data, actor);
    return this.getTicket(hotelId, saved.id);
  }

  async getReport(hotelId: string, from?: string, to?: string) {
    const tickets = await this.listTickets(hotelId, { from, to });
    const byStatus = tickets.reduce<Record<string, number>>((acc, ticket) => {
      acc[ticket.status] = (acc[ticket.status] ?? 0) + 1;
      return acc;
    }, {});
    const bySeverity = tickets.reduce<Record<string, number>>((acc, ticket) => {
      acc[ticket.severity] = (acc[ticket.severity] ?? 0) + 1;
      return acc;
    }, {});
    return {
      totalTickets: tickets.length,
      activeTickets: tickets.filter(ticket => ACTIVE_STATUSES.includes(ticket.status)).length,
      byStatus,
      bySeverity,
    };
  }

  private async addEvent(ticket: MaintenanceTicket, eventType: string, data: Partial<MaintenanceTicketEvent>) {
    const event = await this.eventRepo.save(this.eventRepo.create({
      hotelId: ticket.hotelId,
      ticketId: ticket.id,
      eventType,
      fromStatus: data.fromStatus,
      toStatus: data.toStatus,
      actor: data.actor,
      note: data.note,
      stage: data.stage,
      attachments: data.attachments ?? [],
      materials: data.materials ?? [],
      laborItems: data.laborItems ?? [],
      cost: data.cost ?? {},
      approval: data.approval ?? {},
      checklist: data.checklist ?? {},
      payload: data.payload ?? {},
    }));
    this.syncGoogleSheets(ticket, event).catch(error => {
      this.logger.warn(`Maintenance Google Sheets sync failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    return event;
  }

  private async syncGoogleSheets(ticket: MaintenanceTicket, event: MaintenanceTicketEvent) {
    const hotel = await this.hotels.findBySlug(ticket.hotelId);
    const config = hotel?.settings?.maintenance?.googleSheets ?? hotel?.settings?.maintenanceGoogleSheets;
    await this.googleSheets.syncEvent(ticket, event, config);
  }

  private buildKnowledgeDraft(ticket: MaintenanceTicket & { events?: MaintenanceTicketEvent[] }) {
    const events = Array.isArray(ticket.events) ? ticket.events : [];
    const timelineEvents = events
      .slice()
      .sort((left, right) => new Date(left.createdAt ?? 0).getTime() - new Date(right.createdAt ?? 0).getTime());
    const diagnosisSteps = timelineEvents
      .filter(event => ['triage', 'inspection'].includes(String(event.stage ?? '')))
      .map(event => this.knowledgeEventText(event))
      .filter(Boolean)
      .slice(0, 12) as string[];
    const solutionSteps = timelineEvents
      .filter(event => ['approval', 'repair', 'parts', 'verification', 'completion', 'general'].includes(String(event.stage ?? '')))
      .flatMap(event => this.knowledgeSolutionTexts(event))
      .filter(Boolean)
      .slice(0, 15) as string[];
    const materials = this.mergeArray(ticket.materials, events.flatMap(event => event.materials ?? []));
    const laborItems = events.flatMap(event => event.laborItems ?? []);
    const checklistFromEvents = events.flatMap(event => Object.entries(event.checklist ?? {}).map(([key, value]) => ({ key, value })));
    const costFromEvents = events.reduce<Record<string, any>>((acc, event) => ({ ...acc, ...(event.cost ?? {}) }), {});
    const sourceActors = this.buildKnowledgeSourceActors(timelineEvents);
    return {
      title: ticket.title,
      problemSummary: ticket.description ?? this.pickLocalizedText(ticket.title),
      symptoms: [ticket.description].filter(Boolean) as string[],
      rootCause: '',
      diagnosisSteps,
      solutionSteps,
      checklist: checklistFromEvents,
      tools: [],
      materials,
      safetyNotes: '',
      costRange: { ...(ticket.costSummary ?? {}), ...costFromEvents, laborItems },
      applicability: {
        hotelScope: 'current',
        departmentKeys: [ticket.assignedDepartmentKey ?? 'maintenance'],
        categoryId: ticket.categoryId,
        locationType: ticket.locationType,
        roomNumber: ticket.locationType === 'room' ? ticket.roomNumber : undefined,
        area: ticket.locationType !== 'room' ? ticket.area : undefined,
        assetCode: ticket.assetCode,
        sourceActors,
      },
      sourceSnapshot: {
        ticket,
        events,
        sourceActors,
      },
      llmGenerated: false,
    };
  }

  private buildKnowledgeSourceActors(events: MaintenanceTicketEvent[]) {
    const actorsByRole = {
      reporters: this.uniqueActors(events.filter(event => event.eventType === 'submitted').map(event => event.actor)),
      inspectors: this.uniqueActors(events.filter(event => ['triage', 'inspection'].includes(String(event.stage ?? ''))).map(event => event.actor)),
      repairers: this.uniqueActors(events.filter(event => ['repair', 'parts', 'general'].includes(String(event.stage ?? ''))).map(event => event.actor)),
      approvers: this.uniqueActors(events.filter(event => String(event.stage ?? '') === 'approval').map(event => event.actor)),
      verifiers: this.uniqueActors(events.filter(event => ['verification', 'completion'].includes(String(event.stage ?? ''))).map(event => event.actor)),
    };
    const participants = this.uniqueActors([
      ...actorsByRole.reporters,
      ...actorsByRole.inspectors,
      ...actorsByRole.repairers,
      ...actorsByRole.approvers,
      ...actorsByRole.verifiers,
    ]);
    return {
      ...actorsByRole,
      participants,
      lastHandledBy: [...events].reverse().find(event => event.actor)?.actor,
    };
  }

  private uniqueActors(values: Array<string | undefined>) {
    return [...new Set(values.map(value => String(value ?? '').trim()).filter(value => value && value !== 'system'))];
  }

  private knowledgeEventText(event: MaintenanceTicketEvent) {
    const transition = event.fromStatus || event.toStatus ? `${event.fromStatus ?? '—'} → ${event.toStatus ?? '—'}` : '';
    return [transition, event.note].filter(Boolean).join(': ');
  }

  private knowledgeSolutionTexts(event: MaintenanceTicketEvent) {
    const rows = [this.knowledgeEventText(event)];
    if (event.approval?.status) {
      rows.push(`Duyệt chi phí: ${[event.approval.status, event.approval.reason, event.approval.note].filter(Boolean).join(' - ')}`);
    }
    if (event.cost && Object.keys(event.cost).length) {
      rows.push(`Chi phí liên quan: ${Object.entries(event.cost).map(([key, value]) => `${key}=${value}`).join(', ')}`);
    }
    return rows.filter(Boolean);
  }

  private async publishKnowledgeCaseToInternalRag(knowledgeCase: MaintenanceKnowledgeCase) {
    const documentId = `maintenance-case-${knowledgeCase.id}`;
    const content = this.buildKnowledgeCaseRagText(knowledgeCase);
    if (!content.trim()) throw new BadRequestException('MAINTENANCE_KNOWLEDGE_CASE_EMPTY');
    await this.rag.ingestDocument({
      hotelId: knowledgeCase.hotelId,
      lang: 'vi',
      category: 'maintenance',
      documentId,
      filename: `${this.pickLocalizedText(knowledgeCase.title) || documentId}.md`,
      chunks: [content],
      scope: 'internal',
      metadata: {
        hotelScope: 'specific',
        departmentScope: 'specific',
        department: String(knowledgeCase.applicability?.departmentKeys?.[0] ?? 'maintenance'),
        serviceKey: 'maintenance',
        tags: ['maintenance_knowledge_case', String(knowledgeCase.categoryId ?? 'general')],
      },
    });
  }

  private buildKnowledgeCaseRagText(knowledgeCase: MaintenanceKnowledgeCase) {
    const rows = [
      `# ${this.pickLocalizedText(knowledgeCase.title) || 'Maintenance knowledge case'}`,
      '',
      `Nguồn case: ${knowledgeCase.id}`,
      `Ticket nguồn: ${knowledgeCase.sourceTicketId}`,
      `Khách sạn: ${knowledgeCase.hotelId}`,
      `Bộ phận: ${(knowledgeCase.applicability?.departmentKeys ?? ['maintenance']).join(', ')}`,
      `Danh mục: ${knowledgeCase.categoryId ?? 'general'}`,
      `Người biên soạn: ${(knowledgeCase as any).createdBy || '—'}`,
      `Người review: ${(knowledgeCase as any).reviewedBy || '—'}`,
      '',
      '## Tóm tắt vấn đề',
      knowledgeCase.problemSummary || '—',
      '',
      '## Dấu hiệu nhận biết',
      this.formatKnowledgeList(knowledgeCase.symptoms),
      '',
      '## Nguyên nhân gốc',
      knowledgeCase.rootCause || '—',
      '',
      '## Các bước chẩn đoán',
      this.formatKnowledgeList(knowledgeCase.diagnosisSteps, true),
      '',
      '## Cách xử lý / tips helper',
      this.formatKnowledgeList(knowledgeCase.solutionSteps, true),
      '',
      '## Checklist hoàn tất',
      this.formatKnowledgeList((knowledgeCase.checklist ?? []).map(item => this.knowledgeRecordText(item)), true),
      '',
      '## Dụng cụ',
      this.formatKnowledgeList((knowledgeCase.tools ?? []).map(item => this.knowledgeRecordText(item))),
      '',
      '## Vật tư',
      this.formatKnowledgeList((knowledgeCase.materials ?? []).map(item => this.knowledgeRecordText(item))),
      '',
      '## Lưu ý an toàn',
      knowledgeCase.safetyNotes || '—',
      '',
      '## Người liên quan',
      this.formatKnowledgeActors(knowledgeCase.applicability?.sourceActors ?? knowledgeCase.sourceSnapshot?.sourceActors),
    ];
    return rows.join('\n');
  }

  private formatKnowledgeActors(sourceActors?: Record<string, any>) {
    if (!sourceActors) return '—';
    const rows = ([
      ['Người đã từng xử lý', sourceActors.participants],
      ['Người kiểm tra', sourceActors.inspectors],
      ['Người sửa chữa', sourceActors.repairers],
      ['Người duyệt', sourceActors.approvers],
      ['Người nghiệm thu', sourceActors.verifiers],
      ['Người xử lý gần nhất', sourceActors.lastHandledBy ? [sourceActors.lastHandledBy] : []],
    ] as Array<[string, any]>).map(([label, values]) => `${label}: ${Array.isArray(values) && values.length ? values.join(', ') : '—'}`);
    return rows.join('\n');
  }

  private formatKnowledgeList(items?: string[], numbered = false) {
    const rows = (items ?? []).filter(Boolean);
    if (!rows.length) return '—';
    return rows.map((item, index) => numbered ? `${index + 1}. ${item}` : `- ${item}`).join('\n');
  }

  private knowledgeRecordText(item: Record<string, any>) {
    return String(item.text ?? item.label ?? item.name ?? item.title ?? item.value ?? JSON.stringify(item));
  }

  private buildKnowledgePublicationPayload(knowledgeCase: MaintenanceKnowledgeCase, targetType: MaintenanceKnowledgePublicationTarget) {
    return {
      sourceType: 'maintenance_knowledge_case',
      sourceCaseId: knowledgeCase.id,
      sourceTicketId: knowledgeCase.sourceTicketId,
      targetType,
      title: knowledgeCase.title,
      problemSummary: knowledgeCase.problemSummary,
      symptoms: knowledgeCase.symptoms,
      rootCause: knowledgeCase.rootCause,
      diagnosisSteps: knowledgeCase.diagnosisSteps,
      solutionSteps: knowledgeCase.solutionSteps,
      checklist: knowledgeCase.checklist,
      tools: knowledgeCase.tools,
      materials: knowledgeCase.materials,
      safetyNotes: knowledgeCase.safetyNotes,
      applicability: knowledgeCase.applicability,
    };
  }

  private assertKnowledgeCaseStatus(status: MaintenanceKnowledgeCaseStatus) {
    if (!['draft', 'reviewing', 'approved', 'published', 'rejected', 'archived'].includes(status)) {
      throw new BadRequestException('INVALID_MAINTENANCE_KNOWLEDGE_STATUS');
    }
  }

  private assertKnowledgePublicationTarget(targetType: MaintenanceKnowledgePublicationTarget) {
    if (!['tip', 'checklist', 'playbook', 'internal_rag'].includes(targetType)) {
      throw new BadRequestException('INVALID_MAINTENANCE_KNOWLEDGE_TARGET');
    }
  }

  private normalizeStage(value?: string): MaintenanceWorkStage {
    return ['triage', 'inspection', 'approval', 'repair', 'parts', 'verification', 'completion', 'general'].includes(String(value ?? ''))
      ? value as MaintenanceWorkStage
      : 'general';
  }

  private stageFromStatus(status: MaintenanceTicketStatus): MaintenanceWorkStage {
    if (['triaged'].includes(status)) return 'triage';
    if (['inspection_started', 'inspecting', 'inspected'].includes(status)) return 'inspection';
    if (['approval_required', 'approved', 'rejected'].includes(status)) return 'approval';
    if (['waiting_parts', 'external_vendor_required'].includes(status)) return 'parts';
    if (['repair_started', 'fixing', 'repaired', 'resolved'].includes(status)) return 'repair';
    if (['verification_required', 'verified'].includes(status)) return 'verification';
    if (['completed', 'cancelled', 'duplicate'].includes(status)) return 'completion';
    return 'general';
  }

  private mergeArray(current: Array<Record<string, any>> | undefined, next: Array<Record<string, any>> | undefined) {
    return [...(Array.isArray(current) ? current : []), ...(Array.isArray(next) ? next : [])];
  }

  private mergeObject(current: Record<string, any> | undefined, next: Record<string, any> | undefined) {
    return { ...(current ?? {}), ...(next ?? {}) };
  }

  private async createExpenseRecordsForWorkLog(ticket: MaintenanceTicket, event: MaintenanceTicketEvent, data: {
    materials?: Array<Record<string, any>>;
    laborItems?: Array<Record<string, any>>;
    attachments?: Array<Record<string, any>>;
    approval?: Record<string, any>;
    note?: string;
    cost?: Record<string, any>;
  }, actor?: string) {
    const records = [
      ...(data.materials ?? []).map(item => ({
        category: 'material' as const,
        itemName: String(item.name ?? item.itemName ?? 'Vật tư bảo trì'),
        quantity: Number(item.quantity ?? 1),
        unitCost: Number(item.unitCost ?? item.cost ?? 0),
        amount: Number(item.totalCost ?? item.amount ?? (Number(item.unitCost ?? item.cost ?? 0) * Number(item.quantity ?? 1))),
        attachments: data.attachments,
        metadata: item,
      })),
      ...(data.laborItems ?? []).map(item => ({
        category: 'labor' as const,
        itemName: String(item.name ?? 'Công sửa chữa'),
        quantity: Number(item.quantity ?? 1),
        unitCost: Number(item.unitCost ?? item.cost ?? item.amount ?? 0),
        amount: Number(item.totalCost ?? item.amount ?? item.cost ?? 0),
        attachments: data.attachments,
        metadata: item,
      })),
    ];
    await this.expenses.createFromSource({
      hotelId: ticket.hotelId,
      sourceType: 'maintenance_ticket',
      sourceId: ticket.id,
      sourceEventId: event.id,
      departmentKey: ticket.assignedDepartmentKey ?? 'maintenance',
      records,
      reason: data.note,
      attachments: data.attachments,
      approvalRequired: data.approval?.status === 'required',
      actor: { name: actor },
      metadata: {
        ticketCode: ticket.ticketCode,
        roomNumber: ticket.roomNumber,
        area: ticket.area,
        cost: data.cost ?? {},
      },
    });
  }

  private async assertStatusTransition(current: MaintenanceTicketStatus, next: MaintenanceTicketStatus) {
    if (current === next) return;
    if (ENDED_STATUSES.includes(current)) throw new BadRequestException('MAINTENANCE_TICKET_ALREADY_ENDED');
    const statuses = await this.hotels.listStatusCatalogs('maintenance_ticket');
    const currentRow = statuses.find(item => item.value === current);
    const nextRow = statuses.find(item => item.value === next);
    if (!nextRow && !VALID_STATUSES.includes(next)) throw new BadRequestException('INVALID_MAINTENANCE_STATUS');
    if (!currentRow || !nextRow) return;
    const allowedTo = Array.isArray(currentRow.metadata?.allowedTo) ? currentRow.metadata.allowedTo : [];
    if (allowedTo.length && !allowedTo.includes(next)) {
      throw new BadRequestException(`INVALID_MAINTENANCE_TRANSITION:${current}->${next}`);
    }
    if (!allowedTo.length && Number(nextRow.priority ?? 0) <= Number(currentRow.priority ?? 0) && !nextRow.terminal) {
      throw new BadRequestException(`INVALID_MAINTENANCE_TRANSITION:${current}->${next}`);
    }
  }

  private normalizeSeverity(value?: string): MaintenanceSeverity {
    return ['low', 'medium', 'high', 'urgent'].includes(String(value ?? '')) ? value as MaintenanceSeverity : 'medium';
  }

  private priorityFromSeverity(severity: MaintenanceSeverity) {
    return { low: 10, medium: 30, high: 60, urgent: 90 }[severity] ?? 30;
  }

  private async resolveSlaPolicy(hotelId: string, severity: MaintenanceSeverity) {
    try {
      const hotel = await this.hotels.findBySlug(hotelId);
      const configured = hotel.settings?.maintenance?.slaBySeverity?.[severity] ?? hotel.settings?.maintenanceSlaBySeverity?.[severity];
      return {
        responseMinutes: Number(configured?.responseMinutes ?? DEFAULT_SLA_BY_SEVERITY[severity].responseMinutes),
        completionHours: Number(configured?.completionHours ?? DEFAULT_SLA_BY_SEVERITY[severity].completionHours),
      };
    } catch {
      return DEFAULT_SLA_BY_SEVERITY[severity];
    }
  }

  private addMinutes(value: Date, minutes: number) {
    return Number(minutes) > 0 ? new Date(value.getTime() + Number(minutes) * 60_000) : undefined;
  }

  private addHours(value: Date, hours: number) {
    return Number(hours) > 0 ? new Date(value.getTime() + Number(hours) * 60 * 60_000) : undefined;
  }

  private pickLocalizedText(value: any) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }
}
