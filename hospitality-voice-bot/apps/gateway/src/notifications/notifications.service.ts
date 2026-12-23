import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ServiceSubmission, ServiceSubmissionEvent } from '@app/hotel';
import { MaintenanceTicket, MaintenanceTicketEvent } from '@app/maintenance';
import { ExpenseApprovalRequest } from '@app/expense';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { Notification, NotificationPriority, NotificationStatus } from './entities/notification.entity';
import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationRule } from './entities/notification-rule.entity';
import { StaffAvailabilitySetting } from '../staff-availability/entities/staff-availability-setting.entity';
import { StaffAvailabilityOverride, StaffAvailabilityStatus } from '../staff-availability/entities/staff-availability-override.entity';

type ListNotificationsInput = {
  hotelId?: string;
  status?: NotificationStatus | 'all';
  priority?: NotificationPriority;
  limit?: number;
  page?: number;
};

type CreateNotificationInput = {
  hotelId: string;
  userId?: string | null;
  departmentKey?: string | null;
  roleKey?: string | null;
  eventType: string;
  title: string;
  body: string;
  priority?: NotificationPriority;
  sourceType?: string | null;
  sourceId?: string | null;
  actionUrl?: string | null;
  payload?: Record<string, any>;
};

type NotifyServiceInput = {
  eventType: string;
  submission: any;
  service?: any;
  status?: string;
  actor?: any;
};

type NotifyFoodOrderInput = {
  eventType: string;
  order: any;
  status?: string;
  paymentStatus?: string;
  actor?: any;
};

/** Tiền vào bill nhà hàng / giao dịch cần tra soát (A13, Q28). */
type NotifyDiningPaymentInput = {
  hotelId: string;
  /** `dining_payment.received` | `dining_payment.needs_review` | `dining_payment.refunded`. */
  eventType: string;
  session?: { id: string; sessionCode?: string; tableCode?: string; roomNumber?: string; currency?: string; total?: string; paidTotal?: string } | null;
  amount?: number | string;
  /** Trạng thái giao dịch: matched, within_tolerance, partial, overpaid, unmatched. */
  status?: string;
  transactionId?: string;
  transferContent?: string;
  actor?: any;
};

type NotifyMaintenanceInput = {
  eventType: string;
  ticket: any;
  actor?: any;
};

type NotifyLowSurveyInput = {
  hotelId: string;
  sessionId: string;
  score: number;
  threshold: number;
  label?: string;
  comment?: string;
  surveyId?: string;
  departmentKey?: string | null;
  actor?: any;
};

type NotifyConversationHandoffInput = {
  hotelId: string;
  sessionId: string;
  lang?: string;
  reason?: string;
  botMode?: string;
  userText?: string;
  apiKeyLabel?: string;
  departmentKey?: string | null;
  actor?: any;
};

type NotifyAvailabilityRequestInput = {
  hotelId: string;
  userId: string;
  userName?: string;
  departmentKey?: string;
  requestId: string;
  status: string;
  reason?: string;
  actor?: any;
};

type SaveNotificationRuleInput = {
  hotelId?: string;
  name?: string;
  enabled?: boolean;
  priority?: number;
  conditions?: Record<string, any>;
  targets?: Array<Record<string, any>>;
  channels?: string[];
  template?: Record<string, any>;
  metadata?: Record<string, any>;
};

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(NotificationRule) private readonly rules: Repository<NotificationRule>,
    @InjectRepository(NotificationDelivery) private readonly deliveries: Repository<NotificationDelivery>,
    @InjectRepository(ServiceSubmission) private readonly serviceSubmissions: Repository<ServiceSubmission>,
    @InjectRepository(ServiceSubmissionEvent) private readonly serviceSubmissionEvents: Repository<ServiceSubmissionEvent>,
    @InjectRepository(MaintenanceTicket) private readonly maintenanceTickets: Repository<MaintenanceTicket>,
    @InjectRepository(MaintenanceTicketEvent) private readonly maintenanceTicketEvents: Repository<MaintenanceTicketEvent>,
    @InjectRepository(ExpenseApprovalRequest) private readonly expenseApprovals: Repository<ExpenseApprovalRequest>,
    @InjectRepository(StaffAvailabilitySetting) private readonly availabilitySettings: Repository<StaffAvailabilitySetting>,
    @InjectRepository(StaffAvailabilityOverride) private readonly availabilityOverrides: Repository<StaffAvailabilityOverride>,
  ) {}

  async listForActor(actor: any, input: ListNotificationsInput) {
    const hotelIds = this.resolveHotelScope(actor, input.hotelId);
    const page = Math.max(1, Number(input.page ?? 1));
    const limit = Math.min(100, Math.max(1, Number(input.limit ?? 30)));
    const query = this.notifications.createQueryBuilder('notification')
      .where('notification.hotelId IN (:...hotelIds)', { hotelIds })
      .andWhere(this.actorVisibilitySql(actor), this.actorVisibilityParams(actor))
      .orderBy('notification.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (input.status && input.status !== 'all') query.andWhere('notification.status = :status', { status: input.status });
    if (input.priority) query.andWhere('notification.priority = :priority', { priority: input.priority });

    const [items, total] = await query.getManyAndCount();
    return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
  }

  async countUnreadForActor(actor: any, hotelId?: string) {
    const hotelIds = this.resolveHotelScope(actor, hotelId);
    return this.notifications.createQueryBuilder('notification')
      .where('notification.hotelId IN (:...hotelIds)', { hotelIds })
      .andWhere('notification.status = :status', { status: 'unread' })
      .andWhere(this.actorVisibilitySql(actor), this.actorVisibilityParams(actor))
      .getCount();
  }

  async markRead(actor: any, id: string) {
    const notification = await this.findVisibleNotification(actor, id);
    if (notification.status !== 'read') {
      notification.status = 'read';
      notification.readAt = new Date();
    }
    return this.notifications.save(notification);
  }

  async archive(actor: any, id: string) {
    const notification = await this.findVisibleNotification(actor, id);
    notification.status = 'archived';
    notification.archivedAt = new Date();
    return this.notifications.save(notification);
  }

  async markAllRead(actor: any, hotelId?: string) {
    const hotelIds = this.resolveHotelScope(actor, hotelId);
    const items = await this.notifications.createQueryBuilder('notification')
      .where('notification.hotelId IN (:...hotelIds)', { hotelIds })
      .andWhere('notification.status = :status', { status: 'unread' })
      .andWhere(this.actorVisibilitySql(actor), this.actorVisibilityParams(actor))
      .getMany();
    if (!items.length) return { updated: 0 };
    await this.notifications.update({ id: In(items.map(item => item.id)) }, { status: 'read', readAt: new Date() });
    return { updated: items.length };
  }

  async create(input: CreateNotificationInput) {
    const notification = await this.notifications.save(this.notifications.create({
      ...input,
      priority: input.priority ?? 'normal',
      status: 'unread',
      payload: input.payload ?? {},
    }));
    await this.deliveries.save(this.deliveries.create({
      notificationId: notification.id,
      channel: 'app',
      targetType: input.userId ? 'user' : input.departmentKey ? 'department' : input.roleKey ? 'role' : 'hotel',
      targetId: input.userId ?? input.departmentKey ?? input.roleKey ?? input.hotelId,
      status: 'sent',
      response: {},
      sentAt: new Date(),
    }));
    return notification;
  }

  async notifyServiceSubmissionEvent(input: NotifyServiceInput) {
    const service = input.service ?? input.submission?.service;
    const hotelId = input.submission?.hotelId;
    if (!hotelId || !input.submission?.id) return [];
    const departments = this.serviceDepartments(service);
    const context = {
      eventType: input.eventType,
      sourceType: 'service_submission',
      sourceId: input.submission.id,
      status: input.status ?? input.submission.status,
      serviceKey: service?.serviceKey,
      departmentKeys: departments,
    };
    const rules = await this.matchingRules(hotelId, context);
    const title = this.serviceTitle(input.eventType, service);
    const body = this.serviceBody(input.eventType, input.submission, service, input.status ?? input.submission.status, input.actor);
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, departments)).map(target => ({ rule, target })))
      : this.defaultServiceTargets(input.eventType, departments).map(target => ({ rule: null, target }));
    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId,
      ...target,
      eventType: input.eventType,
      title: this.renderTemplate(rule?.template?.title, title, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: this.priorityForEvent(input.eventType),
      sourceType: 'service_submission',
      sourceId: input.submission.id,
      actionUrl: '/service-submissions',
      payload: {
        submissionId: input.submission.id,
        serviceId: input.submission.serviceId,
        serviceKey: service?.serviceKey,
        status: input.status ?? input.submission.status,
        actor: input.actor ?? null,
      },
    })));
  }

  async notifyFoodOrderEvent(input: NotifyFoodOrderInput) {
    const hotelId = input.order?.hotelId;
    if (!hotelId || !input.order?.id) return [];
    const context = {
      eventType: input.eventType,
      sourceType: 'food_order',
      sourceId: input.order.id,
      status: input.status ?? input.order.status,
      paymentStatus: input.paymentStatus ?? input.order.paymentStatus,
      departmentKeys: ['restaurant'],
    };
    const rules = await this.matchingRules(hotelId, context);
    const title = this.foodOrderTitle(input.eventType, input.order);
    const body = this.foodOrderBody(input.order, input.status, input.paymentStatus);
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, ['restaurant'])).map(target => ({ rule, target })))
      : [{ rule: null, target: { departmentKey: 'restaurant' } }];
    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId,
      ...target,
      eventType: input.eventType,
      title: this.renderTemplate(rule?.template?.title, title, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: this.priorityForEvent(input.eventType),
      sourceType: 'food_order',
      sourceId: input.order.id,
      actionUrl: '/restaurant',
      payload: {
        orderId: input.order.id,
        orderCode: input.order.orderCode,
        status: input.status ?? input.order.status,
        paymentStatus: input.paymentStatus ?? input.order.paymentStatus,
        actor: input.actor ?? null,
      },
    })));
  }

  async notifyDiningPaymentEvent(input: NotifyDiningPaymentInput) {
    const sourceId = input.session?.id ?? input.transactionId;
    if (!input.hotelId || !sourceId) return [];
    const context = {
      eventType: input.eventType,
      sourceType: 'dining_payment',
      sourceId,
      status: input.status,
      departmentKeys: ['restaurant'],
    };
    const rules = await this.matchingRules(input.hotelId, context);
    const currency = input.session?.currency ?? 'VND';
    const amount = `${Number(input.amount ?? 0).toLocaleString('vi-VN')} ${currency}`;
    const place = [
      input.session?.sessionCode ? `Bill ${input.session.sessionCode}` : null,
      input.session?.tableCode ? `Bàn ${input.session.tableCode}` : null,
      input.session?.roomNumber ? `Phòng ${input.session.roomNumber}` : null,
    ].filter(Boolean).join(' · ');
    const statusText: Record<string, string> = {
      matched: 'đủ tiền',
      within_tolerance: 'lệch nhỏ trong ngưỡng',
      partial: 'chuyển thiếu',
      overpaid: 'chuyển thừa',
      unmatched: 'không tìm thấy bill',
    };
    const needsReview = input.eventType === 'dining_payment.needs_review';
    const title = needsReview
      ? `Cần tra soát tiền vào: ${amount}`
      : input.eventType === 'dining_payment.refunded'
        ? `Đã hoàn tiền: ${amount}`
        : `Đã nhận tiền: ${amount}`;
    const body = [
      place || 'Chưa gắn bill',
      input.status ? statusText[input.status] ?? input.status : null,
      input.transferContent ? `Nội dung: ${input.transferContent}` : null,
    ].filter(Boolean).join(' · ');
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, ['restaurant'])).map(target => ({ rule, target })))
      : [{ rule: null, target: { departmentKey: 'restaurant' } }];
    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId: input.hotelId,
      ...target,
      eventType: input.eventType,
      title: this.renderTemplate(rule?.template?.title, title, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: needsReview ? 'high' : 'normal',
      sourceType: 'dining_payment',
      sourceId,
      actionUrl: '/restaurant',
      payload: {
        diningSessionId: input.session?.id,
        sessionCode: input.session?.sessionCode,
        transactionId: input.transactionId,
        amount: input.amount,
        status: input.status,
        actor: input.actor ?? null,
      },
    })));
  }

  /** Cảnh báo bàn mở quá lâu không có order/thanh toán mới. Chỉ nhắc, không tự đóng bill. */
  async notifyDiningTableIdle(input: { session: { id: string; hotelId: string; sessionCode?: string; tableCode?: string; total?: string | number; paidTotal?: string | number; currency?: string; updatedAt?: Date | string }; idleHours: number; remaining?: number }) {
    const session = input.session;
    if (!session?.hotelId || !session.id) return [];
    const eventType = 'dining_table.idle';
    const context = {
      eventType,
      sourceType: 'dining_session',
      sourceId: session.id,
      status: 'idle',
      departmentKeys: ['restaurant'],
    };
    const rules = await this.matchingRules(session.hotelId, context);
    const currency = session.currency ?? 'VND';
    const remaining = Number(input.remaining ?? 0);
    const title = `Bàn ${session.tableCode ?? '?'} mở quá ${input.idleHours} giờ không có hoạt động`;
    const body = [
      session.sessionCode ? `Bill ${session.sessionCode}` : null,
      remaining > 0
        ? `Còn phải thu ${remaining.toLocaleString('vi-VN')} ${currency}`
        : 'Đã thu đủ: kiểm tra và đóng bàn',
    ].filter(Boolean).join(' · ');
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, ['restaurant'])).map(target => ({ rule, target })))
      : [{ rule: null, target: { departmentKey: 'restaurant' } }];
    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId: session.hotelId,
      ...target,
      eventType,
      title: this.renderTemplate(rule?.template?.title, title, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: remaining > 0 ? 'high' : 'normal',
      sourceType: 'dining_session',
      sourceId: session.id,
      actionUrl: '/restaurant',
      payload: {
        diningSessionId: session.id,
        sessionCode: session.sessionCode,
        tableCode: session.tableCode,
        idleHours: input.idleHours,
        lastActivityAt: session.updatedAt,
        remaining,
      },
    })));
  }

  /**
   * Thông báo order giặt là (B5, B8). Sự kiện:
   * `laundry_order.submitted`, `laundry_order.cancelled`, `laundry_order.status_changed`,
   * `laundry_order.payment.updated`, `laundry_order.pickup_overdue`, `laundry_order.overdue`.
   * Không có rule thì gửi bộ phận buồng phòng (housekeeping).
   */
  async notifyLaundryOrderEvent(input: NotifyFoodOrderInput & { previousStatus?: string; timeZone?: string }) {
    const order = input.order;
    const hotelId = order?.hotelId;
    if (!hotelId || !order?.id) return [];
    const departments = [order.metadata?.assignedDepartmentKey || 'housekeeping'];
    const context = {
      eventType: input.eventType,
      sourceType: 'laundry_order',
      sourceId: order.id,
      status: input.status ?? order.status,
      paymentStatus: input.paymentStatus ?? order.paymentStatus,
      departmentKeys: departments,
    };
    const rules = await this.matchingRules(hotelId, context);
    const title = this.laundryOrderTitle(input.eventType, order);
    const body = this.laundryOrderBody(order, input.status, input.paymentStatus, input.timeZone);
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, departments)).map(target => ({ rule, target })))
      : departments.map(departmentKey => ({ rule: null, target: { departmentKey } }));
    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId,
      ...target,
      eventType: input.eventType,
      title: this.renderTemplate(rule?.template?.title, title, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: this.priorityForEvent(input.eventType),
      sourceType: 'laundry_order',
      sourceId: order.id,
      actionUrl: '/laundry',
      payload: {
        orderId: order.id,
        orderCode: order.orderCode,
        status: input.status ?? order.status,
        previousStatus: input.previousStatus,
        paymentStatus: input.paymentStatus ?? order.paymentStatus,
        express: Boolean(order.express),
        promisedAt: order.promisedAt ?? null,
        actor: input.actor ?? null,
      },
    })));
  }

  async notifyMaintenanceTicketEvent(input: NotifyMaintenanceInput) {
    const hotelId = input.ticket?.hotelId;
    if (!hotelId || !input.ticket?.id) return [];
    const departments = [input.ticket.assignedDepartmentKey || 'maintenance'];
    const context = {
      eventType: input.eventType,
      sourceType: 'maintenance_ticket',
      sourceId: input.ticket.id,
      status: input.ticket.status,
      severity: input.ticket.severity,
      departmentKeys: departments,
    };
    const rules = await this.matchingRules(hotelId, context);
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, departments)).map(target => ({ rule, target })))
      : this.defaultMaintenanceTargets(input.eventType, input.ticket, departments).map(target => ({ rule: null, target }));
    const title = this.maintenanceTitle(input.eventType, input.ticket);
    const body = this.maintenanceBody(input.eventType, input.ticket, input.actor);

    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId,
      ...target,
      eventType: input.eventType,
      title: this.renderTemplate(rule?.template?.title, title, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: this.maintenancePriority(input.eventType, input.ticket),
      sourceType: 'maintenance_ticket',
      sourceId: input.ticket.id,
      actionUrl: '/maintenance',
      payload: {
        ticketId: input.ticket.id,
        ticketCode: input.ticket.ticketCode,
        status: input.ticket.status,
        severity: input.ticket.severity,
        responseDueAt: input.ticket.responseDueAt ?? null,
        completionDueAt: input.ticket.completionDueAt ?? null,
        actor: input.actor ?? null,
      },
    })));
  }

  async notifyLowSurvey(input: NotifyLowSurveyInput) {
    if (!input.hotelId || !input.sessionId) return null;
    const context = {
      eventType: 'survey.low_score',
      sourceType: 'conversation_survey',
      sourceId: input.surveyId ?? input.sessionId,
      status: 'submitted',
      departmentKeys: input.departmentKey ? [input.departmentKey] : [],
    };
    const rules = await this.matchingRules(input.hotelId, context);
    const target = input.departmentKey === 'all_hotel'
      ? { departmentKey: null }
      : { departmentKey: input.departmentKey ?? 'frontdesk' };
    const fallbackTargets = [target];
    const deliveries = rules.length
      ? rules.flatMap(rule => {
        const targets = this.uniqueTargets(this.ruleTargets(rule, target.departmentKey ? [target.departmentKey] : []));
        return (targets.length ? targets : fallbackTargets).map(item => ({ rule, target: item }));
      })
      : fallbackTargets.map(target => ({ rule: null, target }));
    const scoreText = `${input.score}/5`;
    const body = [
      `Khách gửi khảo sát thấp hơn ngưỡng ${input.threshold}/5.`,
      input.label ? `Nhãn: ${input.label}` : '',
      input.comment ? `Ghi chú: ${input.comment}` : '',
      `Session: ${input.sessionId}`,
    ].filter(Boolean).join(' ');

    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId: input.hotelId,
      ...target,
      eventType: 'survey.low_score',
      title: this.renderTemplate(rule?.template?.title, `Khảo sát thấp (${scoreText})`, context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: input.score <= 2 ? 'urgent' : 'high',
      sourceType: 'conversation_survey',
      sourceId: input.surveyId ?? input.sessionId,
      actionUrl: '/conversations',
      payload: {
        sessionId: input.sessionId,
        surveyId: input.surveyId ?? null,
        score: input.score,
        threshold: input.threshold,
        label: input.label ?? null,
        comment: input.comment ?? null,
        actor: input.actor ?? null,
      },
    })));
  }

  async notifyConversationHandoff(input: NotifyConversationHandoffInput) {
    if (!input.hotelId || !input.sessionId) return [];
    const departmentKey = input.departmentKey || 'frontdesk';
    const context = {
      eventType: 'conversation.handoff_required',
      sourceType: 'conversation_session',
      sourceId: input.sessionId,
      status: 'live',
      departmentKeys: departmentKey === 'all_hotel' ? [] : [departmentKey],
      botMode: input.botMode,
      reason: input.reason,
    };
    const rules = await this.matchingRules(input.hotelId, context);
    const fallbackTargets = [{ departmentKey: departmentKey === 'all_hotel' ? null : departmentKey }];
    const deliveries = rules.length
      ? rules.flatMap(rule => {
        const targets = this.uniqueTargets(this.ruleTargets(rule, departmentKey === 'all_hotel' ? [] : [departmentKey]));
        return (targets.length ? targets : fallbackTargets).map(target => ({ rule, target }));
      })
      : fallbackTargets.map(target => ({ rule: null, target }));
    const source = input.apiKeyLabel ? `Thiết bị: ${input.apiKeyLabel}.` : '';
    const body = [
      'Khách đang cần nhân viên hỗ trợ trực tiếp trong phiên chat live.',
      input.userText ? `Tin nhắn mới nhất: ${input.userText}` : '',
      input.reason ? `Lý do: ${input.reason}` : '',
      source,
      `Session: ${input.sessionId}`,
    ].filter(Boolean).join(' ');

    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId: input.hotelId,
      ...target,
      eventType: 'conversation.handoff_required',
      title: this.renderTemplate(rule?.template?.title, 'Khách cần nhân viên hỗ trợ', context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: 'high',
      sourceType: 'conversation_session',
      sourceId: input.sessionId,
      actionUrl: `/staff-inbox?tab=conversations&sessionId=${encodeURIComponent(input.sessionId)}`,
      payload: {
        sessionId: input.sessionId,
        lang: input.lang ?? null,
        reason: input.reason ?? null,
        botMode: input.botMode ?? null,
        apiKeyLabel: input.apiKeyLabel ?? null,
        userText: input.userText ?? null,
        actor: input.actor ?? null,
      },
    })));
  }

  async notifyAvailabilityApprovalRequest(input: NotifyAvailabilityRequestInput) {
    if (!input.hotelId || !input.userId || !input.requestId) return [];
    const departmentKey = input.departmentKey || 'all';
    const context = {
      eventType: 'staff.offwork.approval_requested',
      sourceType: 'staff_availability',
      sourceId: input.requestId,
      status: input.status,
      departmentKeys: departmentKey === 'all' ? [] : [departmentKey],
    };
    const rules = await this.matchingRules(input.hotelId, context);
    const fallbackTargets = [{ departmentKey: null }];
    const deliveries = rules.length
      ? rules.flatMap(rule => {
        const targets = this.uniqueTargets(this.ruleTargets(rule, departmentKey === 'all' ? [] : [departmentKey]));
        return (targets.length ? targets : fallbackTargets).map(target => ({ rule, target }));
      })
      : fallbackTargets.map(target => ({ rule: null, target }));
    const userName = input.userName || input.userId;
    const body = [
      `${userName} yêu cầu chuyển sang Offwork.`,
      input.reason ? `Lý do: ${input.reason}` : '',
      departmentKey !== 'all' ? `Bộ phận: ${departmentKey}` : '',
    ].filter(Boolean).join(' ');

    return Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId: input.hotelId,
      ...target,
      eventType: 'staff.offwork.approval_requested',
      title: this.renderTemplate(rule?.template?.title, 'Yêu cầu duyệt Offwork', context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: 'high',
      sourceType: 'staff_availability',
      sourceId: input.requestId,
      actionUrl: '/supervisor',
      payload: {
        requestId: input.requestId,
        userId: input.userId,
        userName,
        departmentKey,
        requestedStatus: input.status,
        reason: input.reason ?? null,
        actor: input.actor ?? null,
      },
    })));
  }

  async listRules(hotelId: string, actor: any) {
    this.assertHotelScope(actor, hotelId);
    return this.rules.find({ where: { hotelId }, order: { priority: 'ASC', createdAt: 'DESC' } });
  }

  async createRule(actor: any, input: SaveNotificationRuleInput) {
    if (!input.hotelId) throw new BadRequestException('hotelId is required');
    this.assertHotelScope(actor, input.hotelId);
    return this.rules.save(this.rules.create(this.sanitizeRuleInput(input)));
  }

  async updateRule(actor: any, id: string, input: SaveNotificationRuleInput) {
    const rule = await this.rules.findOne({ where: { id } });
    if (!rule) throw new NotFoundException('Notification rule not found');
    this.assertHotelScope(actor, rule.hotelId);
    Object.assign(rule, this.sanitizeRuleInput({ ...input, hotelId: rule.hotelId }, false));
    return this.rules.save(rule);
  }

  async deleteRule(actor: any, id: string) {
    const rule = await this.rules.findOne({ where: { id } });
    if (!rule) throw new NotFoundException('Notification rule not found');
    this.assertHotelScope(actor, rule.hotelId);
    await this.rules.delete({ id });
    return { deleted: true };
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async scanServiceSubmissionEscalations() {
    const activeStatuses = ['submitted', 'acknowledged', 'processing', 'sent', 'failed'];
    const submissions = await this.serviceSubmissions.createQueryBuilder('submission')
      .leftJoinAndSelect('submission.service', 'service')
      .where('submission.status IN (:...statuses)', { statuses: activeStatuses })
      .orderBy('submission.createdAt', 'ASC')
      .take(100)
      .getMany();

    await Promise.all(submissions.map(submission => this.escalateServiceSubmissionIfNeeded(submission).catch(() => null)));
    await this.scanAssignedStaffAvailabilityEscalations();
    await this.scanMaintenanceEscalations();
    await this.scanMaintenanceExpenseApprovals();
  }

  private async scanMaintenanceEscalations() {
    const activeStatuses = ['submitted', 'triaged', 'inspection_started', 'inspected', 'approval_required', 'approved', 'rejected', 'accepted', 'inspecting', 'repair_started', 'waiting_parts', 'fixing', 'repaired', 'verification_required', 'resolved', 'verified', 'cannot_access_room', 'external_vendor_required', 'on_hold'];
    const tickets = await this.maintenanceTickets.createQueryBuilder('ticket')
      .where('ticket.status IN (:...statuses)', { statuses: activeStatuses })
      .andWhere('(ticket.responseDueAt IS NOT NULL OR ticket.completionDueAt IS NOT NULL)')
      .orderBy('ticket.createdAt', 'ASC')
      .take(100)
      .getMany();
    await Promise.all(tickets.map(ticket => this.escalateMaintenanceIfNeeded(ticket).catch(() => null)));
  }

  private async scanMaintenanceExpenseApprovals() {
    const approvals = await this.expenseApprovals.createQueryBuilder('approval')
      .where('approval.status = :status', { status: 'pending' })
      .andWhere('approval.sourceType = :sourceType', { sourceType: 'maintenance_ticket' })
      .orderBy('approval.createdAt', 'ASC')
      .take(100)
      .getMany();
    await Promise.all(approvals.map(approval => this.notifyMaintenanceExpenseApprovalIfNeeded(approval).catch(() => null)));
  }

  private async escalateMaintenanceIfNeeded(ticket: MaintenanceTicket) {
    const now = Date.now();
    if (!ticket.respondedAt && ticket.responseDueAt && now > new Date(ticket.responseDueAt).getTime()) {
      await this.emitMaintenanceEscalation(ticket, 'maintenance.response.overdue', ticket.responseDueAt);
    }
    if (ticket.completionDueAt && now > new Date(ticket.completionDueAt).getTime()) {
      await this.emitMaintenanceEscalation(ticket, 'maintenance.completion.overdue', ticket.completionDueAt);
    }
  }

  private async emitMaintenanceEscalation(ticket: MaintenanceTicket, eventType: 'maintenance.response.overdue' | 'maintenance.completion.overdue', dueAt: Date) {
    const exists = await this.maintenanceTicketEvents.findOne({ where: { ticketId: ticket.id, eventType } });
    if (exists) return;
    await this.notifyMaintenanceTicketEvent({ eventType, ticket, actor: { source: 'system', reason: 'maintenance_sla', dueAt } });
    await this.maintenanceTicketEvents.save(this.maintenanceTicketEvents.create({
      hotelId: ticket.hotelId,
      ticketId: ticket.id,
      eventType,
      fromStatus: ticket.status,
      toStatus: ticket.status,
      actor: 'system',
      note: eventType === 'maintenance.response.overdue' ? 'Quá hạn phản hồi maintenance' : 'Quá hạn hoàn thành maintenance',
      stage: 'general',
      payload: {
        status: ticket.status,
        severity: ticket.severity,
        dueAt: new Date(dueAt).toISOString(),
      },
    }));
  }

  private async notifyMaintenanceExpenseApprovalIfNeeded(approval: ExpenseApprovalRequest) {
    const eventType = 'maintenance.expense.approval_required';
    const exists = await this.notifications.findOne({ where: { eventType, sourceType: 'expense_approval', sourceId: approval.id } });
    if (exists) return;
    const context = {
      eventType,
      sourceType: 'expense_approval',
      sourceId: approval.id,
      status: approval.status,
      departmentKeys: [approval.departmentKey || 'accounting'],
    };
    const rules = await this.matchingRules(approval.hotelId, context);
    const fallbackTargets = [{ departmentKey: 'accounting' }, { departmentKey: null }];
    const deliveries = rules.length
      ? rules.flatMap(rule => this.uniqueTargets(this.ruleTargets(rule, ['accounting'])).map(target => ({ rule, target })))
      : fallbackTargets.map(target => ({ rule: null, target }));
    const amount = Number(approval.amount ?? 0).toLocaleString('vi-VN');
    const body = [
      `Phiếu bảo trì phát sinh chi phí ${amount} ${approval.currency ?? 'VND'} cần duyệt.`,
      approval.reason ? `Lý do: ${approval.reason}` : '',
    ].filter(Boolean).join(' ');
    await Promise.all(deliveries.map(({ rule, target }) => this.create({
      hotelId: approval.hotelId,
      ...target,
      eventType,
      title: this.renderTemplate(rule?.template?.title, 'Cần duyệt chi phí bảo trì', context),
      body: this.renderTemplate(rule?.template?.body, body, context),
      priority: 'high',
      sourceType: 'expense_approval',
      sourceId: approval.id,
      actionUrl: '/expense-approvals',
      payload: {
        approvalRequestId: approval.id,
        sourceId: approval.sourceId,
        amount: approval.amount,
        currency: approval.currency,
      },
    })));
  }

  private async scanAssignedStaffAvailabilityEscalations() {
    const activeStatuses = ['submitted', 'acknowledged', 'processing', 'sent', 'failed'];
    const submissions = await this.serviceSubmissions.createQueryBuilder('submission')
      .leftJoinAndSelect('submission.service', 'service')
      .where('submission.status IN (:...statuses)', { statuses: activeStatuses })
      .andWhere('submission.assignedUserId IS NOT NULL')
      .orderBy('submission.createdAt', 'ASC')
      .take(100)
      .getMany();

    await Promise.all(submissions.map(submission => this.escalateUnavailableAssigneeIfNeeded(submission).catch(() => null)));
  }

  private async escalateUnavailableAssigneeIfNeeded(submission: ServiceSubmission) {
    if (!submission.assignedUserId) return;
    const departmentKey = submission.assignedDepartmentKey || this.serviceDepartments(submission.service)[0] || 'all';
    const availability = await this.resolveAssigneeAvailability(submission.hotelId, submission.assignedUserId, departmentKey);
    if (!['off_soon', 'offwork'].includes(availability.status)) return;
    const eventType = 'service.escalation.assignee_unavailable';
    const exists = await this.serviceSubmissionEvents.findOne({ where: { submissionId: submission.id, eventType } });
    if (exists) return;

    await this.notifyServiceSubmissionEvent({
      eventType,
      submission,
      service: submission.service,
      status: submission.status,
      actor: { source: 'system', reason: 'assignee_unavailable', availability },
    });

    await this.serviceSubmissionEvents.save(this.serviceSubmissionEvents.create({
      submissionId: submission.id,
      eventType,
      payload: {
        status: submission.status,
        assignedUserId: submission.assignedUserId,
        assignedUserName: submission.assignedUserName ?? null,
        assignedDepartmentKey: submission.assignedDepartmentKey ?? null,
        availability,
        actor: { source: 'system', reason: 'assignee_unavailable' },
      },
    }));
  }

  private async escalateServiceSubmissionIfNeeded(submission: ServiceSubmission) {
    const sla = submission.service?.metadata?.sla ?? {};
    if (sla.enabled === false) return;

    const baseTime = new Date(submission.submittedAt ?? submission.createdAt).getTime();
    if (!Number.isFinite(baseTime)) return;

    const responseDueMin = Number(sla.responseDueMin ?? 0);
    const assignDueMin = Number(sla.assignDueMin ?? responseDueMin);
    const now = Date.now();

    if (assignDueMin > 0 && !submission.assignedUserId && !submission.assignedDepartmentKey) {
      const dueAt = baseTime + assignDueMin * 60_000;
      if (now > dueAt) await this.emitServiceEscalation(submission, 'service.escalation.unassigned', dueAt, assignDueMin);
    }

    if (responseDueMin > 0 && submission.status === 'submitted') {
      const dueAt = baseTime + responseDueMin * 60_000;
      if (now > dueAt) await this.emitServiceEscalation(submission, 'service.escalation.unacknowledged', dueAt, responseDueMin);
    }

    const serviceDueAt = this.parseSubmissionServiceTime(submission);
    if (serviceDueAt) {
      const overdueAfterMin = Number(sla.overdueAfterServiceMin ?? submission.service?.metadata?.overdueAfterMin ?? 0);
      if (now >= serviceDueAt.getTime()) {
        await this.emitServiceEscalation(submission, 'service.escalation.service_due', serviceDueAt.getTime(), 0);
      }
      const overdueAt = serviceDueAt.getTime() + Math.max(0, overdueAfterMin) * 60_000;
      if (now > overdueAt) {
        await this.emitServiceEscalation(submission, 'service.escalation.service_overdue', overdueAt, overdueAfterMin);
      }
    }
  }

  private async emitServiceEscalation(
    submission: ServiceSubmission,
    eventType: 'service.escalation.unassigned' | 'service.escalation.unacknowledged' | 'service.escalation.service_due' | 'service.escalation.service_overdue',
    dueAt: number,
    dueMin: number,
  ) {
    const exists = await this.serviceSubmissionEvents.findOne({ where: { submissionId: submission.id, eventType } });
    if (exists) return;

    await this.notifyServiceSubmissionEvent({
      eventType,
      submission,
      service: submission.service,
      status: submission.status,
      actor: { source: 'system', reason: 'sla_escalation' },
    });

    await this.serviceSubmissionEvents.save(this.serviceSubmissionEvents.create({
      submissionId: submission.id,
      eventType,
      payload: {
        status: submission.status,
        dueAt: new Date(dueAt).toISOString(),
        dueMin,
        assignedUserId: submission.assignedUserId ?? null,
        assignedDepartmentKey: submission.assignedDepartmentKey ?? null,
        actor: { source: 'system', reason: 'sla_escalation' },
      },
    }));
  }

  private async resolveAssigneeAvailability(hotelId: string, userId: string, departmentKey: string) {
    const [setting, override, allSetting, allOverride] = await Promise.all([
      this.availabilitySettings.findOne({ where: { hotelId, userId, departmentKey } }),
      this.findActiveAvailabilityOverride(hotelId, userId, departmentKey),
      departmentKey === 'all' ? Promise.resolve(null) : this.availabilitySettings.findOne({ where: { hotelId, userId, departmentKey: 'all' } }),
      departmentKey === 'all' ? Promise.resolve(null) : this.findActiveAvailabilityOverride(hotelId, userId, 'all'),
    ]);
    const resolved = this.resolveAvailabilityStatus(setting ?? allSetting, override ?? allOverride);
    return {
      hotelId,
      userId,
      departmentKey,
      status: resolved.status,
      source: resolved.source,
    };
  }

  private findActiveAvailabilityOverride(hotelId: string, userId: string, departmentKey: string) {
    const now = new Date();
    return this.availabilityOverrides.findOne({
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

  private resolveAvailabilityStatus(
    setting: StaffAvailabilitySetting | null,
    override: StaffAvailabilityOverride | null,
  ): { status: StaffAvailabilityStatus; source: string } {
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

  private sanitizeRuleInput(input: SaveNotificationRuleInput, requireName = true) {
    const name = String(input.name ?? '').trim();
    if (requireName && !name) throw new BadRequestException('name is required');
    const data: Partial<NotificationRule> = {
      hotelId: input.hotelId,
      enabled: input.enabled ?? true,
      priority: Number.isFinite(Number(input.priority)) ? Number(input.priority) : 100,
      conditions: this.compactObject(input.conditions ?? {}),
      targets: Array.isArray(input.targets) ? input.targets.filter(Boolean) : [],
      channels: Array.isArray(input.channels) && input.channels.length ? input.channels : ['app'],
      template: this.compactObject(input.template ?? {}),
      metadata: this.compactObject(input.metadata ?? {}),
    };
    if (name) data.name = name;
    return data;
  }

  private async matchingRules(hotelId: string, context: Record<string, any>) {
    const rules = await this.rules.find({ where: { hotelId, enabled: true }, order: { priority: 'ASC' } });
    return rules.filter(rule => this.ruleMatches(rule, context));
  }

  private ruleMatches(rule: NotificationRule, context: Record<string, any>) {
    const conditions = rule.conditions ?? {};
    if (conditions.eventType && conditions.eventType !== context.eventType) return false;
    if (Array.isArray(conditions.eventTypes) && !conditions.eventTypes.includes(context.eventType)) return false;
    if (conditions.sourceType && conditions.sourceType !== context.sourceType) return false;
    if (conditions.status && conditions.status !== context.status) return false;
    if (conditions.paymentStatus && conditions.paymentStatus !== context.paymentStatus) return false;
    if (conditions.serviceKey && conditions.serviceKey !== context.serviceKey) return false;
    if (conditions.severity && conditions.severity !== context.severity) return false;
    if (conditions.botMode && conditions.botMode !== context.botMode) return false;
    if (conditions.reason && conditions.reason !== context.reason) return false;
    if (conditions.departmentKey && !context.departmentKeys?.includes(conditions.departmentKey)) return false;
    return true;
  }

  private ruleTargets(rule: NotificationRule, fallbackDepartments: string[]) {
    const targets = Array.isArray(rule.targets) && rule.targets.length ? rule.targets : [];
    if (!targets.length) return fallbackDepartments.map(departmentKey => ({ departmentKey }));
    const resolved: Array<Record<string, any>> = [];
    for (const target of targets) {
      if (target.type === 'user' && target.userId) resolved.push({ userId: target.userId });
      if (target.type === 'department' && target.departmentKey) resolved.push({ departmentKey: target.departmentKey });
      if (target.type === 'hotel') resolved.push({ departmentKey: null });
    }
    return resolved;
  }

  private uniqueTargets(targets: Array<Record<string, any>>) {
    const seen = new Set<string>();
    return targets.filter(target => {
      const key = `${target.userId ?? ''}:${target.departmentKey ?? ''}:${target.roleKey ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private defaultServiceTargets(eventType: string, departments: string[]) {
    if (eventType.startsWith('service.escalation.')) {
      return [{ departmentKey: null }, ...departments.map(departmentKey => ({ departmentKey }))];
    }
    return departments.map(departmentKey => ({ departmentKey }));
  }

  private compactObject(value: Record<string, any>) {
    return Object.entries(value).reduce((acc, [key, item]) => {
      if (item === undefined || item === null || item === '') return acc;
      if (Array.isArray(item) && !item.length) return acc;
      acc[key] = item;
      return acc;
    }, {} as Record<string, any>);
  }

  private renderTemplate(template: any, fallback: string, context: Record<string, any>) {
    if (!template || typeof template !== 'string') return fallback;
    return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, key) => {
      const value = key.split('.').reduce((acc: any, part: string) => acc?.[part], context);
      return value === undefined || value === null ? '' : String(value);
    });
  }

  private parseSubmissionServiceTime(submission: ServiceSubmission) {
    const payload = submission.payload ?? {};
    const service = submission.service;
    const dateValue = this.payloadValueByRole(payload, service, 'service_date');
    const timeValue = this.payloadValueByRole(payload, service, 'service_time');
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

  private payloadValueByRole(payload: Record<string, any>, service: any, role: string) {
    const field = Array.isArray(service?.formSchema) ? service.formSchema.find((item: any) => item?.role === role) : null;
    if (field?.key && payload[field.key] !== undefined) return payload[field.key];
    const fallbackKeys: Record<string, string[]> = {
      service_date: ['serviceDate', 'date', 'bookingDate', 'pickupDate'],
      service_time: ['serviceTime', 'time', 'bookingTime', 'pickupTime'],
    };
    const key = (fallbackKeys[role] ?? []).find(item => payload[item] !== undefined);
    return key ? payload[key] : undefined;
  }

  private serviceDepartments(service: any): string[] {
    const departments = Array.isArray(service?.departmentKeys) ? service.departmentKeys.filter(Boolean) : [];
    if (departments.length) return departments;
    if (service?.departmentKey) return [service.departmentKey];
    return ['all'];
  }

  private serviceTitle(eventType: string, service: any) {
    const name = this.pickText(service?.name) || service?.serviceKey || 'Dịch vụ';
    if (eventType === 'service.submitted') return `Yêu cầu mới: ${name}`;
    if (eventType === 'service.cancelled') return `Yêu cầu đã hủy: ${name}`;
    if (eventType === 'service.escalation.unassigned') return `Quá SLA chưa gán xử lý: ${name}`;
    if (eventType === 'service.escalation.unacknowledged') return `Quá SLA chưa nhận yêu cầu: ${name}`;
    if (eventType === 'service.escalation.service_due') return `Đến hạn phục vụ: ${name}`;
    if (eventType === 'service.escalation.service_overdue') return `Quá hạn phục vụ: ${name}`;
    if (eventType === 'service.escalation.assignee_unavailable') return `Cảnh báo bàn giao: ${name}`;
    if (eventType === 'service.handover.requested') return `Đã bàn giao yêu cầu: ${name}`;
    if (eventType.startsWith('service.status.')) return `Cập nhật yêu cầu: ${name}`;
    return `Thông báo dịch vụ: ${name}`;
  }

  private serviceBody(eventType: string, submission: any, service: any, status?: string, actor?: any) {
    const name = this.pickText(service?.name) || service?.serviceKey || submission?.serviceId || 'dịch vụ';
    const source = submission?.sourceApiKeyLabel ? ` từ ${submission.sourceApiKeyLabel}` : '';
    if (eventType === 'service.escalation.assignee_unavailable') {
      const assignee = submission?.assignedUserName || submission?.assignedUserId || 'người xử lý hiện tại';
      const availability = actor?.availability?.status ? ` (${actor.availability.status})` : '';
      return `${assignee}${availability} còn yêu cầu ${name}${source} chưa kết thúc. Quản lý nên kiểm tra và chuyển giao nếu cần.`;
    }
    if (eventType === 'service.handover.requested') return `Yêu cầu ${name}${source} đã được bàn giao để ca/bộ phận khác xử lý tiếp.`;
    return `Yêu cầu ${name}${source} đang ở trạng thái ${status ?? submission?.status ?? 'submitted'}.`;
  }

  private foodOrderTitle(eventType: string, order: any) {
    if (eventType === 'food_order.submitted' && order.status === 'draft') {
      return `Bàn ${order.tableCode ?? ''} có khách mới – cần xác nhận order ${order.orderCode ?? order.id}`;
    }
    if (eventType === 'food_order.submitted') return `Order mới: ${order.orderCode ?? order.id}`;
    if (eventType === 'food_order.cancelled') return `Order đã hủy: ${order.orderCode ?? order.id}`;
    if (eventType.startsWith('food_order.payment.')) return `Thanh toán order: ${order.orderCode ?? order.id}`;
    return `Cập nhật order: ${order.orderCode ?? order.id}`;
  }

  private foodOrderBody(order: any, status?: string, paymentStatus?: string) {
    const place = [order.tableCode ? `Bàn ${order.tableCode}` : null, order.roomNumber ? `Phòng ${order.roomNumber}` : null, order.guestName].filter(Boolean).join(' · ');
    const amount = Number(order.total ?? 0).toLocaleString('vi-VN');
    return `${place || 'Khách'} · ${amount} ${order.currency ?? 'VND'} · trạng thái ${status ?? order.status}${paymentStatus ? ` · thanh toán ${paymentStatus}` : ''}.`;
  }

  private laundryOrderTitle(eventType: string, order: any) {
    const code = order.orderCode ?? order.id;
    const express = order.express ? ' (giặt nhanh)' : '';
    if (eventType === 'laundry_order.submitted') return `Order giặt là mới${express}: ${code}`;
    if (eventType === 'laundry_order.cancelled') return `Order giặt là đã huỷ: ${code}`;
    if (eventType === 'laundry_order.pickup_overdue') return `Quá giờ lấy đồ giặt: ${code}`;
    if (eventType === 'laundry_order.overdue') return `Quá hạn trả đồ giặt${express}: ${code}`;
    if (eventType === 'laundry_order.revised') return `Giá giặt là đã điều chỉnh sau kiểm đồ: ${code}`;
    if (eventType === 'laundry_order.revision_pending') return `Chờ khách xác nhận giá mới: ${code}`;
    if (eventType === 'laundry_order.revision_accepted') return `Khách đồng ý giá mới, có thể giặt: ${code}`;
    if (eventType === 'laundry_order.revision_rejected') return `Khách không đồng ý giá mới, cần gọi khách: ${code}`;
    if (eventType === 'laundry_order.guest_confirm_overdue') return `Khách chưa xác nhận giá mới, cần gọi khách: ${code}`;
    if (eventType === 'laundry_order.incident_reported') return `Sự cố đồ giặt: ${code}`;
    if (eventType === 'laundry_order.incident_resolved') return `Đã giải quyết sự cố đồ giặt: ${code}`;
    if (eventType === 'laundry_order.payment.needs_review') return `Tiền giặt là cần tra soát: ${code}`;
    if (eventType === 'laundry_order.payment.refund_due') return `Order giặt là đã huỷ cần hoàn tiền: ${code}`;
    if (eventType.startsWith('laundry_order.payment.')) return `Thanh toán giặt là: ${code}`;
    return `Cập nhật order giặt là: ${code}`;
  }

  private laundryOrderBody(order: any, status?: string, paymentStatus?: string, timeZone = 'Asia/Ho_Chi_Minh') {
    const place = [order.roomNumber ? `Phòng ${order.roomNumber}` : null, order.guestName].filter(Boolean).join(' · ');
    const amount = Number(order.total ?? 0).toLocaleString('vi-VN');
    const promised = order.promisedAt
      ? ` · hạn trả ${new Date(order.promisedAt).toLocaleString('vi-VN', { timeZone, dateStyle: 'short', timeStyle: 'short' })}`
      : '';
    return `${place || 'Khách'} · ${amount} ${order.currency ?? 'VND'} · trạng thái ${status ?? order.status}${paymentStatus ? ` · thanh toán ${paymentStatus}` : ''}${promised}.`;
  }

  private defaultMaintenanceTargets(eventType: string, ticket: any, departments: string[]) {
    if (eventType.includes('overdue')) return [{ departmentKey: null }, ...departments.map(departmentKey => ({ departmentKey }))];
    if (ticket?.severity === 'urgent') return [{ departmentKey: null }, ...departments.map(departmentKey => ({ departmentKey }))];
    if (ticket?.severity === 'high') return departments.map(departmentKey => ({ departmentKey }));
    return departments.map(departmentKey => ({ departmentKey }));
  }

  private maintenanceTitle(eventType: string, ticket: any) {
    const code = ticket.ticketCode ?? ticket.id;
    if (eventType === 'maintenance.ticket.created') return `Phiếu bảo trì mới: ${code}`;
    if (eventType === 'maintenance.response.overdue') return `Quá hạn phản hồi bảo trì: ${code}`;
    if (eventType === 'maintenance.completion.overdue') return `Quá hạn hoàn thành bảo trì: ${code}`;
    return `Cập nhật bảo trì: ${code}`;
  }

  private maintenanceBody(eventType: string, ticket: any, actor?: any) {
    const place = [ticket.roomNumber ? `Phòng ${ticket.roomNumber}` : null, ticket.area, ticket.assetCode].filter(Boolean).join(' · ');
    const severity = ticket.severity ? `Mức độ: ${ticket.severity}` : '';
    if (eventType === 'maintenance.response.overdue') return `${place || 'Ticket bảo trì'} quá hạn phản hồi. ${severity}`;
    if (eventType === 'maintenance.completion.overdue') return `${place || 'Ticket bảo trì'} quá hạn hoàn thành. ${severity}`;
    return [`${place || 'Có phiếu bảo trì mới'}.`, severity, ticket.description ? `Nội dung: ${ticket.description}` : '', actor?.source ? `Nguồn: ${actor.source}` : ''].filter(Boolean).join(' ');
  }

  private maintenancePriority(eventType: string, ticket: any): NotificationPriority {
    if (eventType.includes('overdue') || ticket?.severity === 'urgent') return 'urgent';
    if (ticket?.severity === 'high') return 'high';
    if (ticket?.severity === 'low') return 'normal';
    return 'high';
  }

  private priorityForEvent(eventType: string): NotificationPriority {
    if (eventType.includes('overdue') || eventType.includes('failed') || eventType.includes('escalation')) return 'urgent';
    if (eventType.includes('submitted') || eventType.includes('cancelled')) return 'high';
    // Tiền cần tra soát hoặc cần hoàn cho khách (đợt 2b).
    if (eventType.endsWith('.needs_review') || eventType.endsWith('.refund_due')) return 'high';
    if (eventType.endsWith('.revision_rejected') || eventType.endsWith('.incident_reported')) return 'high';
    return 'normal';
  }

  private pickText(value: string | Record<string, string> | undefined) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private async findVisibleNotification(actor: any, id: string) {
    const item = await this.notifications.findOne({ where: { id } });
    if (!item) throw new NotFoundException('Notification not found');
    this.assertHotelScope(actor, item.hotelId);
    if (!this.isVisibleToActor(actor, item)) throw new ForbiddenException('Notification is outside actor scope');
    return item;
  }

  private resolveHotelScope(actor: any, requestedHotelId?: string) {
    if (actor?.type === 'env_admin' || actor?.role === 'admin') {
      if (!requestedHotelId) throw new BadRequestException('hotelId is required for env admin');
      return [requestedHotelId];
    }
    const hotelIds = Array.isArray(actor?.hotelIds) ? actor.hotelIds : [];
    if (requestedHotelId) {
      if (!hotelIds.includes(requestedHotelId)) throw new ForbiddenException('Hotel is outside actor scope');
      return [requestedHotelId];
    }
    if (!hotelIds.length) throw new ForbiddenException('User has no hotel membership');
    return hotelIds;
  }

  private assertHotelScope(actor: any, hotelId: string) {
    this.resolveHotelScope(actor, hotelId);
  }

  private actorVisibilitySql(actor: any) {
    if (actor?.type === 'env_admin' || actor?.role === 'admin') return '1=1';
    const departments = actor?.departments ?? {};
    const hotelClauses = Object.entries(departments).map(([hotelId, items], index) => {
      const departmentKeys = Array.isArray(items) ? items : [];
      if (departmentKeys.includes('all')) return `notification.hotelId = :hotelId${index}`;
      if (departmentKeys.length) return `(notification.hotelId = :hotelId${index} AND notification.departmentKey IN (:...departmentKeys${index}))`;
      return '';
    }).filter(Boolean);
    const departmentSql = ['notification.departmentKey IS NULL', ...hotelClauses].join(' OR ');
    return `(
      notification.userId = :userId
      OR (
        notification.userId IS NULL
        AND (${departmentSql})
      )
    )`;
  }

  private actorVisibilityParams(actor: any) {
    if (actor?.type === 'env_admin' || actor?.role === 'admin') return {};
    const params: Record<string, any> = {
      userId: actor?.userId ?? actor?.sub ?? '',
    };
    Object.entries(actor?.departments ?? {}).forEach(([hotelId, items], index) => {
      params[`hotelId${index}`] = hotelId;
      params[`departmentKeys${index}`] = Array.isArray(items) ? items : [];
    });
    return params;
  }

  private isVisibleToActor(actor: any, notification: Notification) {
    if (actor?.type === 'env_admin' || actor?.role === 'admin') return true;
    const userId = actor?.userId ?? actor?.sub;
    if (notification.userId && notification.userId !== userId) return false;
    if (!notification.departmentKey) return true;
    const departments = actor?.departments?.[notification.hotelId] ?? [];
    return departments.includes('all') || departments.includes(notification.departmentKey);
  }
}
