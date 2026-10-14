import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { StaffAvailabilitySetting } from './entities/staff-availability-setting.entity';
import { StaffAvailabilityOverride, StaffAvailabilityStatus } from './entities/staff-availability-override.entity';
import { StaffAvailabilityEvent } from './entities/staff-availability-event.entity';
import { HotelUserMembership } from '../identity/entities/hotel-user-membership.entity';
import { IdentityUser } from '../identity/entities/identity-user.entity';
import { ServiceSubmission } from '@app/hotel';
import { FoodOrder } from '@app/restaurant';
import { LaundryOrder } from '@app/laundry';
import { MaintenanceTicket } from '@app/maintenance';
import { NotificationsService } from '../notifications/notifications.service';

type AvailabilityInput = {
  hotelId: string;
  userId: string;
  departmentKey?: string;
};

@Injectable()
export class StaffAvailabilityService {
  constructor(
    @InjectRepository(StaffAvailabilitySetting) private readonly settings: Repository<StaffAvailabilitySetting>,
    @InjectRepository(StaffAvailabilityOverride) private readonly overrides: Repository<StaffAvailabilityOverride>,
    @InjectRepository(StaffAvailabilityEvent) private readonly events: Repository<StaffAvailabilityEvent>,
    @InjectRepository(HotelUserMembership) private readonly memberships: Repository<HotelUserMembership>,
    @InjectRepository(IdentityUser) private readonly users: Repository<IdentityUser>,
    @InjectRepository(ServiceSubmission) private readonly submissions: Repository<ServiceSubmission>,
    @InjectRepository(FoodOrder) private readonly foodOrders: Repository<FoodOrder>,
    @InjectRepository(LaundryOrder) private readonly laundryOrders: Repository<LaundryOrder>,
    @InjectRepository(MaintenanceTicket) private readonly maintenanceTickets: Repository<MaintenanceTicket>,
    private readonly notifications: NotificationsService,
  ) {}

  async getAvailability(input: AvailabilityInput) {
    const departmentKey = input.departmentKey || 'all';
    const [setting, override, allSetting, allOverride, pendingOverride, allPendingOverride] = await Promise.all([
      this.findSetting(input.hotelId, input.userId, departmentKey),
      this.findActiveOverride(input.hotelId, input.userId, departmentKey),
      departmentKey === 'all' ? Promise.resolve(null) : this.findSetting(input.hotelId, input.userId, 'all'),
      departmentKey === 'all' ? Promise.resolve(null) : this.findActiveOverride(input.hotelId, input.userId, 'all'),
      this.findPendingOverride(input.hotelId, input.userId, departmentKey),
      departmentKey === 'all' ? Promise.resolve(null) : this.findPendingOverride(input.hotelId, input.userId, 'all'),
    ]);
    const effectiveSetting = setting ?? allSetting;
    const effectiveOverride = override ?? allOverride;
    const effectivePendingOverride = pendingOverride ?? allPendingOverride;
    const resolved = this.resolveStatus(effectiveSetting, effectiveOverride);
    return {
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
      status: resolved.status,
      source: resolved.source,
      setting: effectiveSetting,
      override: effectiveOverride,
      pendingOverride: effectivePendingOverride,
      effective: {
        onTime: effectiveOverride?.overrideOnTime ?? effectiveSetting?.defaultOnTime ?? null,
        offTime: effectiveOverride?.overrideOffTime ?? effectiveSetting?.defaultOffTime ?? null,
        timezone: effectiveSetting?.timezone ?? 'Asia/Ho_Chi_Minh',
        offSoonMinutes: effectiveSetting?.offSoonMinutes ?? 30,
      },
    };
  }

  async updateSetting(input: AvailabilityInput & {
    defaultOnTime?: string;
    defaultOffTime?: string;
    workDays?: number[];
    timezone?: string;
    offSoonMinutes?: number;
    autoStatusEnabled?: boolean;
    metadata?: Record<string, any>;
  }, actor: Record<string, any>) {
    const departmentKey = input.departmentKey || 'all';
    this.validateTime(input.defaultOnTime);
    this.validateTime(input.defaultOffTime);

    const current = await this.findSetting(input.hotelId, input.userId, departmentKey);
    const setting = current ?? this.settings.create({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
    });

    if (input.defaultOnTime !== undefined) setting.defaultOnTime = input.defaultOnTime || undefined;
    if (input.defaultOffTime !== undefined) setting.defaultOffTime = input.defaultOffTime || undefined;
    if (input.workDays !== undefined) setting.workDays = input.workDays;
    if (input.timezone !== undefined) setting.timezone = input.timezone || 'Asia/Ho_Chi_Minh';
    if (input.offSoonMinutes !== undefined) setting.offSoonMinutes = Math.max(0, Number(input.offSoonMinutes));
    if (input.autoStatusEnabled !== undefined) setting.autoStatusEnabled = !!input.autoStatusEnabled;
    if (input.metadata !== undefined) setting.metadata = input.metadata ?? {};

    const saved = await this.settings.save(setting);
    await this.addEvent({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
      eventType: 'setting.updated',
      actor,
      payload: { setting: saved },
    });
    return this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
  }

  async updateStatus(input: AvailabilityInput & {
    status?: StaffAvailabilityStatus;
    overrideOnTime?: string;
    overrideOffTime?: string;
    startsAt?: string;
    expiresAt?: string;
    reason?: string;
    metadata?: Record<string, any>;
    requireApprovalForOffwork?: boolean;
  }, actor: Record<string, any>) {
    const departmentKey = input.departmentKey || 'all';
    if (!input.status && !input.overrideOnTime && !input.overrideOffTime) {
      throw new BadRequestException('status or override time is required');
    }
    this.validateStatus(input.status);
    this.validateTime(input.overrideOnTime);
    this.validateTime(input.overrideOffTime);

    const previous = await this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : this.endOfToday();
    const requiresApproval = input.requireApprovalForOffwork && input.status === 'offwork';
    if (requiresApproval && !input.reason?.trim()) {
      throw new BadRequestException('reason is required for offwork approval request');
    }
    if (requiresApproval && previous.pendingOverride?.statusOverride === 'offwork') {
      return previous;
    }

    const override = await this.overrides.save(this.overrides.create({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
      statusOverride: input.status,
      overrideOnTime: input.overrideOnTime || undefined,
      overrideOffTime: input.overrideOffTime || undefined,
      reason: input.reason?.trim() || undefined,
      startsAt,
      expiresAt,
      approvalStatus: requiresApproval ? 'pending' : 'auto_approved',
      approvedBy: requiresApproval ? undefined : actor?.userId ?? actor?.username ?? actor?.source,
      approvedAt: requiresApproval ? undefined : new Date(),
      metadata: input.metadata ?? {},
    }));

    const next = await this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
    await this.addEvent({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
      eventType: requiresApproval ? 'offwork.approval.requested' : 'status.override.created',
      previousStatus: previous.status,
      nextStatus: next.status,
      reason: input.reason,
      actor,
      payload: { override },
    });
    if (requiresApproval) {
      const user = await this.users.findOne({ where: { id: input.userId } });
      await this.notifications.notifyAvailabilityApprovalRequest({
        hotelId: input.hotelId,
        userId: input.userId,
        userName: user ? this.userName(user) : input.userId,
        departmentKey,
        requestId: override.id,
        status: 'offwork',
        reason: input.reason,
        actor,
      });
    }
    return next;
  }

  async decideOffworkRequest(input: AvailabilityInput & {
    requestId: string;
    decision: 'approved' | 'rejected';
    managerNote?: string;
  }, actor: Record<string, any>) {
    const override = await this.overrides.findOne({
      where: {
        id: input.requestId,
        hotelId: input.hotelId,
        userId: input.userId,
        approvalStatus: 'pending',
      },
    });
    if (!override) throw new BadRequestException('Pending offwork request not found');
    if (override.statusOverride !== 'offwork') throw new BadRequestException('Only offwork request can be decided');
    const departmentKey = override.departmentKey || input.departmentKey || 'all';

    const previous = await this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
    override.approvalStatus = input.decision;
    override.approvedBy = actor?.userId ?? actor?.username ?? actor?.source;
    override.approvedAt = new Date();
    override.metadata = {
      ...(override.metadata ?? {}),
      managerNote: input.managerNote?.trim() || undefined,
    };
    await this.overrides.save(override);
    const next = await this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
    await this.addEvent({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
      eventType: input.decision === 'approved' ? 'offwork.approval.approved' : 'offwork.approval.rejected',
      previousStatus: previous.status,
      nextStatus: next.status,
      reason: input.managerNote,
      actor,
      payload: { override },
    });
    return next;
  }

  async cancelOffworkRequest(input: AvailabilityInput & {
    requestId: string;
    reason?: string;
  }, actor: Record<string, any>) {
    const override = await this.overrides.findOne({
      where: {
        id: input.requestId,
        hotelId: input.hotelId,
        userId: input.userId,
        approvalStatus: 'pending',
      },
    });
    if (!override) throw new BadRequestException('Pending offwork request not found');
    if (override.statusOverride !== 'offwork') throw new BadRequestException('Only offwork request can be cancelled');
    const departmentKey = override.departmentKey || input.departmentKey || 'all';

    const previous = await this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
    override.approvalStatus = 'cancelled';
    override.metadata = {
      ...(override.metadata ?? {}),
      cancelledBy: actor?.userId ?? actor?.username ?? actor?.source,
      cancelledAt: new Date().toISOString(),
      cancelReason: input.reason?.trim() || undefined,
    };
    await this.overrides.save(override);
    const next = await this.getAvailability({ hotelId: input.hotelId, userId: input.userId, departmentKey });
    await this.addEvent({
      hotelId: input.hotelId,
      userId: input.userId,
      departmentKey,
      eventType: 'offwork.approval.cancelled',
      previousStatus: previous.status,
      nextStatus: next.status,
      reason: input.reason,
      actor,
      payload: { override },
    });
    return next;
  }

  listEvents(input: AvailabilityInput & { limit?: number }) {
    return this.events.find({
      where: {
        hotelId: input.hotelId,
        userId: input.userId,
        departmentKey: input.departmentKey || 'all',
      },
      order: { createdAt: 'DESC' },
      take: Math.min(100, Math.max(1, Number(input.limit ?? 30))),
    });
  }

  async listHotelAvailability(hotelId: string, departmentKey?: string) {
    const memberships = await this.memberships.find({ where: { hotelId, isActive: true }, order: { createdAt: 'DESC' } });
    const filteredMemberships = memberships.filter(row => this.matchesDepartment(row.departmentKeys ?? [], departmentKey));
    const userIds = filteredMemberships.map(row => row.userId);
    const users = userIds.length ? await this.users.findBy({ id: In(userIds) }) : [];
    const userById = new Map(users.map(user => [user.id, user]));
    return Promise.all(filteredMemberships.map(async membership => {
      const effectiveDepartment = this.effectiveDepartment(membership.departmentKeys ?? [], departmentKey);
      const availability = await this.getAvailability({ hotelId, userId: membership.userId, departmentKey: effectiveDepartment });
      const user = userById.get(membership.userId);
      return {
        ...availability,
        membership,
        user: user ? this.safeUser(user) : null,
      };
    }));
  }

  async listHotelWorkload(hotelId: string, departmentKey?: string) {
    const memberships = await this.memberships.find({ where: { hotelId, isActive: true }, order: { createdAt: 'DESC' } });
    const filteredMemberships = memberships.filter(row => this.matchesDepartment(row.departmentKeys ?? [], departmentKey));
    const userIds = filteredMemberships.map(row => row.userId);
    const users = userIds.length ? await this.users.findBy({ id: In(userIds) }) : [];
    const userById = new Map(users.map(user => [user.id, user]));
    const tasksByUser = await this.listOpenTasksByUser(hotelId, userIds, departmentKey);

    const rows = await Promise.all(filteredMemberships.map(async membership => {
      const user = userById.get(membership.userId);
      const effectiveDepartment = this.effectiveDepartment(membership.departmentKeys ?? [], departmentKey);
      const availability = await this.getAvailability({ hotelId, userId: membership.userId, departmentKey: effectiveDepartment });
      const tasks = tasksByUser.get(membership.userId) ?? [];
      const openCount = tasks.length;
      const score = this.workloadScore(availability.status, openCount, user?.isActive !== false);
      return {
        membership,
        user: user ? this.safeUser(user) : null,
        availability,
        openCount,
        tasks,
        score,
        recommended: false,
        warning: this.workloadWarning(availability.status),
      };
    }));

    const sorted = rows
      .filter(row => row.user?.isActive !== false)
      .sort((left, right) => right.score - left.score || left.openCount - right.openCount || this.userLabel(left).localeCompare(this.userLabel(right)));
    if (sorted[0] && sorted[0].score > 0) sorted[0].recommended = true;
    return sorted;
  }

  private findSetting(hotelId: string, userId: string, departmentKey: string) {
    return this.settings.findOne({ where: { hotelId, userId, departmentKey } });
  }

  private async findActiveOverride(hotelId: string, userId: string, departmentKey: string) {
    const now = new Date();
    return this.overrides.findOne({
      where: {
        hotelId,
        userId,
        departmentKey,
        approvalStatus: In(['auto_approved', 'approved']),
        startsAt: LessThanOrEqual(now),
        expiresAt: MoreThanOrEqual(now),
      },
      order: { createdAt: 'DESC' },
    });
  }

  private async findPendingOverride(hotelId: string, userId: string, departmentKey: string) {
    const now = new Date();
    return this.overrides.findOne({
      where: {
        hotelId,
        userId,
        departmentKey,
        approvalStatus: 'pending',
        expiresAt: MoreThanOrEqual(now),
      },
      order: { createdAt: 'DESC' },
    });
  }

  private resolveStatus(setting: StaffAvailabilitySetting | null, override: StaffAvailabilityOverride | null): { status: StaffAvailabilityStatus; source: string } {
    if (override?.statusOverride) return { status: override.statusOverride, source: 'override' };
    if (override?.overrideOnTime || override?.overrideOffTime) {
      return { status: this.statusFromSchedule(override.overrideOnTime, override.overrideOffTime, setting), source: 'override_time' };
    }
    if (!setting || !setting.autoStatusEnabled) return { status: 'available', source: 'fallback' };
    return { status: this.statusFromSchedule(setting.defaultOnTime, setting.defaultOffTime, setting), source: 'setting' };
  }

  private statusFromSchedule(onTime?: string, offTime?: string, setting?: StaffAvailabilitySetting | null): StaffAvailabilityStatus {
    if (!onTime || !offTime) return 'available';
    const timezone = setting?.timezone || 'Asia/Ho_Chi_Minh';
    const parts = this.nowParts(timezone);
    const workDays = setting?.workDays ?? [1, 2, 3, 4, 5, 6, 0];
    if (!workDays.includes(parts.day)) return 'offwork';
    const nowMinutes = parts.hour * 60 + parts.minute;
    const onMinutes = this.timeToMinutes(onTime);
    const offMinutes = this.timeToMinutes(offTime);
    const offSoonMinutes = setting?.offSoonMinutes ?? 30;
    const crossMidnight = offMinutes <= onMinutes;
    const inWindow = crossMidnight
      ? nowMinutes >= onMinutes || nowMinutes < offMinutes
      : nowMinutes >= onMinutes && nowMinutes < offMinutes;

    if (!inWindow) {
      if (!crossMidnight && nowMinutes < onMinutes) return 'upcoming_on';
      return 'offwork';
    }
    const minutesToOff = crossMidnight && nowMinutes >= onMinutes
      ? (24 * 60 - nowMinutes) + offMinutes
      : offMinutes - nowMinutes;
    return minutesToOff <= offSoonMinutes ? 'off_soon' : 'available';
  }

  private nowParts(timezone: string) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const weekday = parts.find(part => part.type === 'weekday')?.value ?? 'Sun';
    return {
      day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday),
      hour: Number(parts.find(part => part.type === 'hour')?.value ?? 0),
      minute: Number(parts.find(part => part.type === 'minute')?.value ?? 0),
    };
  }

  private timeToMinutes(value: string) {
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  }

  private validateTime(value?: string) {
    if (value === undefined || value === '') return;
    if (!/^\d{2}:\d{2}$/.test(value)) throw new BadRequestException('time must be HH:mm');
  }

  private validateStatus(value?: string) {
    if (!value) return;
    if (!['upcoming_on', 'idle', 'available', 'busy', 'off_soon', 'offwork'].includes(value)) {
      throw new BadRequestException('Invalid availability status');
    }
  }

  private endOfToday() {
    const date = new Date();
    date.setHours(23, 59, 59, 999);
    return date;
  }

  private addEvent(data: Partial<StaffAvailabilityEvent>) {
    return this.events.save(this.events.create(data));
  }

  private matchesDepartment(departments: string[], departmentKey?: string) {
    if (!departmentKey || departmentKey === 'all') return true;
    return departments.includes(departmentKey) || departments.includes('all');
  }

  private effectiveDepartment(departments: string[], departmentKey?: string) {
    if (departmentKey && departmentKey !== 'all') return departmentKey;
    return departments[0] || 'all';
  }

  private async listOpenTasksByUser(hotelId: string, userIds: string[], departmentKey?: string) {
    const map = new Map<string, any[]>();
    if (!userIds.length) return map;
    const submissions = await this.submissions.createQueryBuilder('submission')
      .leftJoinAndSelect('submission.service', 'service')
      .where('submission.hotelId = :hotelId', { hotelId })
      .andWhere('submission.assignedUserId IN (:...userIds)', { userIds })
      .andWhere('submission.status NOT IN (:...statuses)', { statuses: ['completed', 'cancelled', 'failed'] })
      .orderBy('submission.updatedAt', 'DESC')
      .getMany();
    for (const submission of submissions) {
      const departments = this.submissionDepartments(submission);
      if (departmentKey && departmentKey !== 'all' && !departments.includes(departmentKey)) continue;
      this.pushWorkloadTask(map, submission.assignedUserId, {
        id: submission.id,
        kind: 'service_submission',
        code: submission.id.slice(0, 8),
        title: this.localizedText(submission.service?.name) || submission.service?.serviceKey || submission.serviceId,
        status: submission.status,
        note: submission.internalNote || this.extractPayloadNote(submission.payload) || null,
        departmentKeys: departments,
        createdAt: submission.submittedAt ?? submission.createdAt,
        updatedAt: submission.updatedAt,
        dueAt: this.serviceSubmissionDueAt(submission)?.toISOString(),
      });
    }

    const foodOrders = await this.foodOrders.createQueryBuilder('order')
      .where('order.hotelId = :hotelId', { hotelId })
      .andWhere("order.metadata ->> 'assignedUserId' IN (:...userIds)", { userIds })
      .andWhere('order.status NOT IN (:...statuses)', { statuses: ['completed', 'cancelled'] })
      .orderBy('order.updatedAt', 'DESC')
      .getMany();
    for (const order of foodOrders) {
      const departments = this.miniAppDepartments(order.metadata, 'restaurant');
      if (departmentKey && departmentKey !== 'all' && !departments.includes(departmentKey)) continue;
      this.pushWorkloadTask(map, order.metadata?.assignedUserId, {
        id: order.id,
        kind: 'food_order',
        code: order.orderCode,
        title: `Đặt món ${order.orderCode}`,
        status: order.status,
        note: order.note || null,
        departmentKeys: departments,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      });
    }

    const laundryOrders = await this.laundryOrders.createQueryBuilder('order')
      .where('order.hotelId = :hotelId', { hotelId })
      .andWhere("order.metadata ->> 'assignedUserId' IN (:...userIds)", { userIds })
      .andWhere('order.status NOT IN (:...statuses)', { statuses: ['completed', 'cancelled'] })
      .orderBy('order.updatedAt', 'DESC')
      .getMany();
    for (const order of laundryOrders) {
      const departments = this.miniAppDepartments(order.metadata, 'housekeeping');
      if (departmentKey && departmentKey !== 'all' && !departments.includes(departmentKey)) continue;
      this.pushWorkloadTask(map, order.metadata?.assignedUserId, {
        id: order.id,
        kind: 'laundry_order',
        code: order.orderCode,
        title: `Giặt là ${order.orderCode}`,
        status: order.status,
        note: order.note || null,
        departmentKeys: departments,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
      });
    }

    const maintenanceTickets = await this.maintenanceTickets.createQueryBuilder('ticket')
      .where('ticket.hotelId = :hotelId', { hotelId })
      .andWhere('ticket.assignedUserId IN (:...userIds)', { userIds })
      .andWhere('ticket.status NOT IN (:...statuses)', { statuses: ['completed', 'cancelled'] })
      .orderBy('ticket.updatedAt', 'DESC')
      .getMany();
    for (const ticket of maintenanceTickets) {
      const departments = [ticket.assignedDepartmentKey || 'maintenance'];
      if (departmentKey && departmentKey !== 'all' && !departments.includes(departmentKey)) continue;
      this.pushWorkloadTask(map, ticket.assignedUserId, {
        id: ticket.id,
        kind: 'maintenance_ticket',
        code: ticket.ticketCode,
        title: this.localizedText(ticket.title) || ticket.ticketCode,
        status: ticket.status,
        note: ticket.internalNote || ticket.description || null,
        departmentKeys: departments,
        createdAt: ticket.createdAt,
        updatedAt: ticket.updatedAt,
        dueAt: (ticket.completionDueAt ?? ticket.responseDueAt)?.toISOString?.(),
      });
    }

    for (const [userId, tasks] of map.entries()) {
      map.set(userId, tasks.sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()));
    }
    return map;
  }

  private pushWorkloadTask(map: Map<string, any[]>, userId: string | undefined, task: any) {
    if (!userId) return;
    map.set(userId, [...(map.get(userId) ?? []), task]);
  }

  private submissionDepartments(submission: ServiceSubmission) {
    const departments = [
      submission.assignedDepartmentKey,
      submission.service?.departmentKey,
      ...(submission.service?.departmentKeys ?? []),
    ].filter(Boolean) as string[];
    return Array.from(new Set(departments.length ? departments : ['all']));
  }

  private miniAppDepartments(metadata: Record<string, any> | undefined, fallback: string) {
    const departments = [
      metadata?.assignedDepartmentKey,
      metadata?.departmentKey,
      ...(Array.isArray(metadata?.departmentKeys) ? metadata.departmentKeys : []),
    ].filter(Boolean) as string[];
    return Array.from(new Set(departments.length ? departments : [fallback]));
  }

  private localizedText(value: any) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private extractPayloadNote(payload: Record<string, any> | undefined) {
    if (!payload) return '';
    const value = payload.note ?? payload.guestNote ?? payload.message ?? payload.description;
    return typeof value === 'string' ? value : '';
  }

  private serviceSubmissionDueAt(submission: ServiceSubmission): Date | null {
    const serviceDueAt = this.parseSubmissionServiceTime(submission);
    if (serviceDueAt) return serviceDueAt;
    const responseDueMin = Number(submission.service?.metadata?.sla?.responseDueMin ?? 0);
    if (responseDueMin <= 0) return null;
    const submittedAt = new Date(submission.submittedAt ?? submission.createdAt);
    return new Date(submittedAt.getTime() + responseDueMin * 60_000);
  }

  private parseSubmissionServiceTime(submission: ServiceSubmission): Date | null {
    const payload = submission.payload ?? {};
    const dateValue = this.payloadValueByRole(payload, submission.service, 'service_date');
    const timeValue = this.payloadValueByRole(payload, submission.service, 'service_time');
    if (!timeValue) return null;
    const timeText = String(timeValue);
    if (/^\d{4}-\d{2}-\d{2}T/.test(timeText)) {
      const parsed = new Date(timeText);
      return Number.isFinite(parsed.getTime()) ? parsed : null;
    }
    if (!/^\d{1,2}:\d{2}$/.test(timeText)) return null;
    const dateText = dateValue ? String(dateValue) : new Date(submission.submittedAt ?? submission.createdAt).toISOString().slice(0, 10);
    const parsed = new Date(`${dateText}T${timeText}:00`);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  private payloadValueByRole(payload: Record<string, any>, service: ServiceSubmission['service'] | undefined, role: string): any {
    const field = service?.formSchema?.find(item => item?.role === role);
    if (field?.key && payload[field.key] !== undefined) return payload[field.key];
    const fallbackKeys: Record<string, string[]> = {
      service_date: ['serviceDate', 'date', 'bookingDate', 'pickupDate', 'tourDate'],
      service_time: ['serviceTime', 'time', 'bookingTime', 'pickupTime', 'tourTime'],
    };
    const fallbackKey = (fallbackKeys[role] ?? []).find(key => payload[key] !== undefined);
    return fallbackKey ? payload[fallbackKey] : undefined;
  }

  private workloadScore(status: StaffAvailabilityStatus, openCount: number, active: boolean) {
    if (!active) return -1000;
    const statusScore: Record<StaffAvailabilityStatus, number> = {
      idle: 100,
      available: 90,
      busy: 40,
      off_soon: 20,
      upcoming_on: 10,
      offwork: -100,
    };
    return (statusScore[status] ?? 0) - openCount * 8;
  }

  private workloadWarning(status: StaffAvailabilityStatus) {
    if (status === 'offwork') return 'offwork';
    if (status === 'off_soon') return 'off_soon';
    if (status === 'busy') return 'busy';
    if (status === 'upcoming_on') return 'upcoming_on';
    return null;
  }

  private safeUser(user: IdentityUser) {
    const { passwordHash, ...safe } = user;
    return safe;
  }

  private userLabel(row: { user: Partial<IdentityUser> | null; membership: HotelUserMembership }) {
    return row.user?.displayName || row.user?.username || row.user?.email || row.user?.phone || row.membership.userId;
  }

  private userName(user: IdentityUser) {
    return user.displayName || user.username || user.email || user.phone || user.id;
  }
}
