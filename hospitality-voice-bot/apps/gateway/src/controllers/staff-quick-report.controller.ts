import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, HttpStatus, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HotelService, ServiceSubmission, ServiceSubmissionStatus } from '@app/hotel';
import { LAUNDRY_ORDER_STATUSES, LaundryOrderStatus, LaundryService } from '@app/laundry';
import { LlmService } from '@app/llm';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActor, buildAuditActorLabel } from '../admin/audit-actor';
import { NotificationsService } from '../notifications/notifications.service';

type QuickReportAction = {
  action: 'update_status' | 'add_note' | 'unclear';
  nextStatus?: ServiceSubmissionStatus | LaundryOrderStatus;
  note: string;
  confidence: number;
  reason?: string;
};

const SERVICE_STATUSES: ServiceSubmissionStatus[] = ['submitted', 'acknowledged', 'processing', 'sent', 'completed', 'cancelled', 'failed'];
const TERMINAL_STATUSES: ServiceSubmissionStatus[] = ['completed', 'cancelled'];
const LAUNDRY_STATUSES: LaundryOrderStatus[] = LAUNDRY_ORDER_STATUSES;
const LAUNDRY_TERMINAL_STATUSES: LaundryOrderStatus[] = ['completed', 'cancelled'];

@ApiTags('Staff')
@Controller('v1/staff')
export class StaffQuickReportController {
  constructor(
    private readonly hotels: HotelService,
    private readonly laundry: LaundryService,
    private readonly llm: LlmService,
    private readonly notifications: NotificationsService,
    @InjectRepository(ServiceSubmission)
    private readonly submissions: Repository<ServiceSubmission>,
  ) {}

  @Post('me/service-submissions/:id/quick-report')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('service:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff quick report by text or voice transcript' })
  async quickReportServiceSubmission(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; text?: string; autoApply?: boolean },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const text = body.text?.trim();
    if (!text) throw new BadRequestException('Report text is required');

    const submission = await this.submissions.findOne({
      where: { id, hotelId },
      relations: { service: true },
    });
    if (!submission) throw new BadRequestException('Service submission not found');

    const action = await this.parseQuickReport(text, submission);
    const shouldApply = body.autoApply !== false && action.confidence >= 0.82 && action.action !== 'unclear';
    if (!shouldApply) {
      return {
        success: true,
        applied: false,
        action,
        message: 'Chưa đủ chắc chắn để tự cập nhật. Vui lòng kiểm tra lại trước khi áp dụng.',
      };
    }

    const nextStatus = action.action === 'update_status' ? action.nextStatus : submission.status;
    if (!nextStatus || !SERVICE_STATUSES.includes(nextStatus as ServiceSubmissionStatus)) throw new BadRequestException('Invalid parsed service status');
    if (TERMINAL_STATUSES.includes(submission.status) && nextStatus !== submission.status) {
      throw new BadRequestException('Service submission is already in terminal status');
    }

    const note = action.note || text;
    const saved = await this.hotels.updateServiceSubmissionStatus(hotelId, id, nextStatus as ServiceSubmissionStatus, note, {
      ...buildAuditActor(req.user),
      quickReport: true,
      originalText: text,
      parsedAction: action,
    });
    this.notifications.notifyServiceSubmissionEvent({
      eventType: action.action === 'update_status' ? `service.status.${nextStatus}` : 'service.quick_report.note',
      submission: saved,
      service: saved.service,
      status: saved.status,
      actor: buildAuditActor(req.user),
    }).catch(() => {});

    return {
      success: true,
      applied: true,
      action,
      submission: saved,
      message: action.action === 'update_status'
        ? `Đã cập nhật trạng thái sang ${nextStatus}.`
        : 'Đã lưu báo cáo nhanh vào timeline.',
    };
  }

  @Post('me/laundry-orders/:id/quick-report')
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions('miniapp:laundry:status:update')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Staff quick report for laundry order by text or voice transcript' })
  async quickReportLaundryOrder(
    @Param('id') id: string,
    @Body() body: { hotelSlug?: string; text?: string; autoApply?: boolean },
    @Request() req: any,
  ) {
    const hotelId = this.resolveUserHotel(req.user, body.hotelSlug);
    const text = body.text?.trim();
    if (!text) throw new BadRequestException('Report text is required');

    const order = await this.laundry.getOrder(hotelId, id);
    const action = await this.parseLaundryQuickReport(text, order);
    const shouldApply = body.autoApply !== false && action.confidence >= 0.82 && action.action !== 'unclear';
    if (!shouldApply) {
      return {
        success: true,
        applied: false,
        action,
        message: 'Chưa đủ chắc chắn để tự cập nhật. Vui lòng kiểm tra lại trước khi áp dụng.',
      };
    }

    const nextStatus = action.action === 'update_status' ? action.nextStatus : order.status;
    if (!nextStatus || !LAUNDRY_STATUSES.includes(nextStatus as LaundryOrderStatus)) throw new BadRequestException('Invalid parsed laundry status');
    if (LAUNDRY_TERMINAL_STATUSES.includes(order.status) && nextStatus !== order.status) {
      throw new BadRequestException('Laundry order is already in terminal status');
    }

    const note = action.note || text;
    const result = await this.laundry.transitionOrderStatus(hotelId, id, nextStatus as LaundryOrderStatus, {
      note,
      actor: buildAuditActorLabel(req.user),
      metadataPatch: {
        ...(action.action === 'update_status' && nextStatus === 'accepted' ? { assignedUserId: req.user?.userId, assignedUserName: req.user?.username ?? req.user?.email } : {}),
        quickReport: true,
        originalText: text,
        parsedAction: action,
      },
    });
    const saved = result.order;
    if (result.changed) {
      this.notifications.notifyLaundryOrderEvent({
        eventType: nextStatus === 'cancelled' ? 'laundry_order.cancelled' : 'laundry_order.status_changed',
        order: saved,
        status: saved.status,
        previousStatus: result.previousStatus,
        actor: buildAuditActor(req.user),
      }).catch(() => {});
    }

    return {
      success: true,
      applied: true,
      action,
      order: saved,
      message: action.action === 'update_status'
        ? `Đã cập nhật trạng thái giặt là sang ${nextStatus}.`
        : 'Đã lưu báo cáo nhanh giặt là vào timeline.',
    };
  }

  private async parseQuickReport(text: string, submission: ServiceSubmission): Promise<QuickReportAction> {
    const rule = this.parseQuickReportByRule(text);
    if (rule.confidence >= 0.9) return rule;
    const llmAction = await this.parseQuickReportByLlm(text, submission).catch(() => null);
    return this.normalizeAction(llmAction ?? rule, text);
  }

  private parseQuickReportByRule(text: string): QuickReportAction {
    const normalized = text.toLowerCase().normalize('NFC');
    if (/(đã|da|xong|hoàn tất|hoan tat|done|finished|complete|completed).*(dọn|don|làm|lam|xong|sạch|sach|phòng|phong)|^(xong|done|finished|completed)$/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'completed', note: text, confidence: 0.95, reason: 'matched_completed_keywords' };
    }
    if (/(đang|dang|bắt đầu|bat dau|start|starting|processing).*(dọn|don|làm|lam|xử lý|xu ly|phòng|phong)|^(đang làm|dang lam|processing)$/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'processing', note: text, confidence: 0.9, reason: 'matched_processing_keywords' };
    }
    if (/(đã nhận|da nhan|nhận việc|nhan viec|accepted|acknowledged)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'acknowledged', note: text, confidence: 0.9, reason: 'matched_acknowledged_keywords' };
    }
    if (/(không vào được|khong vao duoc|khách trong phòng|khach trong phong|thiếu|thieu|hỏng|hong|bẩn|ban|cần thêm|can them|blocked|cannot access)/i.test(normalized)) {
      return { action: 'add_note', note: text, confidence: 0.86, reason: 'matched_note_keywords' };
    }
    return { action: 'unclear', note: text, confidence: 0.2, reason: 'no_rule_match' };
  }

  private async parseQuickReportByLlm(text: string, submission: ServiceSubmission): Promise<QuickReportAction | null> {
    const serviceName = this.pickText(submission.service?.name) || submission.service?.serviceKey || 'service';
    const systemPrompt = [
      'Bạn là bộ phân tích báo cáo nhanh của nhân viên khách sạn.',
      'Chỉ trả về JSON hợp lệ, không markdown.',
      'Không tự tạo trạng thái ngoài danh sách: acknowledged, processing, completed, cancelled, failed.',
      'Nếu nhân viên nói đã làm xong/đã dọn xong/phòng sạch, chọn update_status completed.',
      'Nếu nhân viên chỉ báo phát sinh hoặc chưa chắc, chọn add_note.',
      'Nếu không hiểu, chọn unclear.',
    ].join('\n');
    const contextText = JSON.stringify({
      currentStatus: submission.status,
      serviceName,
      serviceKey: submission.service?.serviceKey,
      allowedOutput: {
        action: ['update_status', 'add_note', 'unclear'],
        nextStatus: ['acknowledged', 'processing', 'completed', 'cancelled', 'failed'],
        confidence: '0..1',
      },
    });
    const result = await this.llm.chat(text, 'vi' as any, [], [], {
      systemPrompt,
      contextText,
      maxHistoryMessages: 0,
    });
    const parsed = this.extractJson(result.text);
    return parsed ? this.normalizeAction(parsed, text) : null;
  }

  private async parseLaundryQuickReport(text: string, order: any): Promise<QuickReportAction> {
    const rule = this.parseLaundryQuickReportByRule(text);
    if (rule.confidence >= 0.9) return rule;
    const llmAction = await this.parseLaundryQuickReportByLlm(text, order).catch(() => null);
    return this.normalizeLaundryAction(llmAction ?? rule, text);
  }

  private parseLaundryQuickReportByRule(text: string): QuickReportAction {
    const normalized = text.toLowerCase().normalize('NFC');
    if (/(đã nhận đồ|nhận đồ|đã nhận|da nhan do|nhan do|accepted|received)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'accepted', note: text, confidence: 0.9, reason: 'matched_laundry_accepted_keywords' };
    }
    if (/(đã kiểm đồ|kiểm đồ xong|kiểm xong|da kiem do|kiem xong|inspected)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'inspected', note: text, confidence: 0.9, reason: 'matched_laundry_inspected_keywords' };
    }
    if (/(đang giặt|đang là|đang ủi|đang xử lý|dang giat|dang la|dang ui|washing|ironing|processing)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'processing', note: text, confidence: 0.9, reason: 'matched_laundry_processing_keywords' };
    }
    if (/(giặt xong|đã giặt xong|là xong|ủi xong|sẵn sàng giao|giat xong|la xong|ui xong|ready)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'ready', note: text, confidence: 0.95, reason: 'matched_laundry_ready_keywords' };
    }
    if (/(đã giao|giao khách|đã trả đồ|tra do|delivered)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'delivered', note: text, confidence: 0.92, reason: 'matched_laundry_delivered_keywords' };
    }
    if (/(hoàn tất|hoàn thành|hoan tat|hoan thanh|xong hết|khách nhận đủ|khach nhan du|completed|finished|done)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'completed', note: text, confidence: 0.92, reason: 'matched_laundry_completed_keywords' };
    }
    if (/(hủy|huy|khách hủy|cancelled|canceled)/i.test(normalized)) {
      return { action: 'update_status', nextStatus: 'cancelled', note: text, confidence: 0.9, reason: 'matched_laundry_cancelled_keywords' };
    }
    if (/(thiếu|thieu|rách|rach|ố|o mau|bẩn|ban|mất|mat|stain|missing|damaged|dirty)/i.test(normalized)) {
      return { action: 'add_note', note: text, confidence: 0.86, reason: 'matched_laundry_note_keywords' };
    }
    return { action: 'unclear', note: text, confidence: 0.2, reason: 'no_rule_match' };
  }

  private async parseLaundryQuickReportByLlm(text: string, order: any): Promise<QuickReportAction | null> {
    const systemPrompt = [
      'Bạn là bộ phân tích báo cáo nhanh của nhân viên khách sạn cho đơn giặt là.',
      'Chỉ trả về JSON hợp lệ, không markdown.',
      'Không tự tạo trạng thái ngoài danh sách: accepted, inspected, processing, ready, delivered, completed, cancelled.',
      'Trạng thái chỉ được đi tiến so với currentStatus.',
      'Nếu nhân viên nói đã nhận đồ, chọn update_status accepted.',
      'Nếu nhân viên nói đã kiểm đồ/kiểm đếm xong, chọn update_status inspected.',
      'Nếu nhân viên nói đang giặt/đang là/đang xử lý, chọn update_status processing.',
      'Nếu nhân viên nói giặt xong/sẵn sàng giao, chọn update_status ready.',
      'Nếu nhân viên nói đã giao/trả đồ cho khách, chọn update_status delivered.',
      'Nếu nhân viên chỉ báo phát sinh như thiếu, rách, ố, mất đồ hoặc chưa chắc, chọn add_note.',
      'Nếu không hiểu, chọn unclear.',
    ].join('\n');
    const contextText = JSON.stringify({
      currentStatus: order.status,
      orderCode: order.orderCode,
      allowedOutput: {
        action: ['update_status', 'add_note', 'unclear'],
        nextStatus: ['accepted', 'inspected', 'processing', 'ready', 'delivered', 'completed', 'cancelled'],
        confidence: '0..1',
      },
    });
    const result = await this.llm.chat(text, 'vi' as any, [], [], {
      systemPrompt,
      contextText,
      maxHistoryMessages: 0,
    });
    const parsed = this.extractJson(result.text);
    return parsed ? this.normalizeLaundryAction(parsed, text) : null;
  }

  private normalizeLaundryAction(value: any, fallbackNote: string): QuickReportAction {
    const action = ['update_status', 'add_note', 'unclear'].includes(value?.action) ? value.action : 'unclear';
    const nextStatus = LAUNDRY_STATUSES.includes(value?.nextStatus) ? value.nextStatus : undefined;
    return {
      action: action === 'update_status' && !nextStatus ? 'unclear' : action,
      nextStatus,
      note: typeof value?.note === 'string' && value.note.trim() ? value.note.trim() : fallbackNote,
      confidence: Math.max(0, Math.min(1, Number(value?.confidence ?? 0))),
      reason: typeof value?.reason === 'string' ? value.reason : undefined,
    };
  }

  private normalizeAction(value: any, fallbackNote: string): QuickReportAction {
    const action = ['update_status', 'add_note', 'unclear'].includes(value?.action) ? value.action : 'unclear';
    const nextStatus = SERVICE_STATUSES.includes(value?.nextStatus) ? value.nextStatus : undefined;
    return {
      action: action === 'update_status' && !nextStatus ? 'unclear' : action,
      nextStatus,
      note: typeof value?.note === 'string' && value.note.trim() ? value.note.trim() : fallbackNote,
      confidence: Math.max(0, Math.min(1, Number(value?.confidence ?? 0))),
      reason: typeof value?.reason === 'string' ? value.reason : undefined,
    };
  }

  private extractJson(text: string) {
    const raw = text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
    try {
      return JSON.parse(raw);
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) return null;
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
  }

  private resolveUserHotel(user: any, requestedHotelId?: string): string {
    if (user?.type === 'env_admin' || user?.role === 'admin') {
      if (!requestedHotelId) throw new BadRequestException('hotelSlug is required');
      return requestedHotelId;
    }
    const hotelIds = Array.isArray(user?.hotelIds) ? user.hotelIds : [];
    if (requestedHotelId) {
      if (!hotelIds.includes(requestedHotelId)) throw new ForbiddenException('Hotel is outside actor scope');
      return requestedHotelId;
    }
    if (!hotelIds[0]) throw new ForbiddenException('User has no hotel membership');
    return hotelIds[0];
  }

  private pickText(value: string | Record<string, string> | undefined, lang = 'vi'): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }
}
