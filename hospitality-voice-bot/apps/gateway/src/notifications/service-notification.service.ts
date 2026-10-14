import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { HotelService } from '@app/hotel';

type ServiceSubmissionLike = {
  id: string;
  hotelId: string;
  serviceId: string;
  sessionId?: string;
  status?: string;
  payload?: Record<string, any>;
  createdAt?: Date;
  submittedAt?: Date;
  service?: {
    serviceKey?: string;
    name?: string | Record<string, string>;
    departmentKey?: string;
    departmentKeys?: string[];
    metadata?: Record<string, any>;
  };
};

type NotificationRule = {
  id?: string;
  name?: string;
  enabled?: boolean;
  channel?: 'telegram';
  events?: string[];
  serviceIds?: string[];
  serviceKeys?: string[];
  departments?: string[];
  statuses?: string[];
  telegram?: {
    botToken?: string;
    chatId?: string;
  };
};

@Injectable()
export class ServiceNotificationService {
  private readonly logger = new Logger(ServiceNotificationService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly hotels: HotelService,
  ) {}

  async notifyServiceSubmission(submission: ServiceSubmissionLike) {
    await this.notifyTelegram(submission, 'submitted').catch(error => {
      this.logger.warn(`Telegram service submission notify failed: ${error.message}`);
    });
  }

  private async notifyTelegram(submission: ServiceSubmissionLike, event: string) {
    const hotel = await this.hotels.findBySlug(submission.hotelId);
    const settings = hotel.settings ?? {};
    const telegram = settings.serviceNotifications?.telegram ?? settings.telegram ?? {};
    const enabled = telegram.enabled ?? settings.telegramEnabled ?? this.config.get<string>('TELEGRAM_ENABLED') === 'true';
    if (!enabled) return;

    const baseBotToken = telegram.botToken ?? settings.telegramBotToken ?? this.config.get<string>('TELEGRAM_BOT_TOKEN');
    const baseChatId = telegram.chatId ?? settings.telegramChatId ?? this.config.get<string>('TELEGRAM_CHAT_ID');
    const rules = this.matchingRules(settings.serviceNotifications?.rules, submission, event);
    const targets = rules.length
      ? rules.map(rule => ({
        rule,
        botToken: rule.telegram?.botToken || baseBotToken,
        chatId: rule.telegram?.chatId || baseChatId,
      }))
      : [{ rule: null, botToken: baseBotToken, chatId: baseChatId }];

    if (!targets.some(target => target.botToken && target.chatId)) {
      this.logger.warn(`Telegram config missing for hotel=${submission.hotelId}`);
      return;
    }

    for (const target of targets) {
      if (!target.botToken || !target.chatId) continue;
      await axios.post(
        `https://api.telegram.org/bot${target.botToken}/sendMessage`,
        {
          chat_id: target.chatId,
          text: this.formatTelegramMessage(hotel.name, submission, target.rule?.name),
          disable_web_page_preview: true,
        },
        { timeout: 8000 },
      );
    }
  }

  private matchingRules(rules: NotificationRule[] | undefined, submission: ServiceSubmissionLike, event: string) {
    if (!Array.isArray(rules)) return [];
    return rules.filter(rule => {
      if (rule.enabled === false) return false;
      if ((rule.channel ?? 'telegram') !== 'telegram') return false;
      if (rule.events?.length && !rule.events.includes(event)) return false;
      if (rule.statuses?.length && !rule.statuses.includes(submission.status ?? 'submitted')) return false;
      if (rule.serviceIds?.length && !rule.serviceIds.includes(submission.serviceId)) return false;
      if (rule.serviceKeys?.length && !rule.serviceKeys.includes(submission.service?.serviceKey ?? '')) return false;
      const departments = this.serviceDepartments(submission);
      if (rule.departments?.length && !rule.departments.includes('all') && !rule.departments.some(item => departments.includes(item))) return false;
      return true;
    });
  }

  private serviceDepartments(submission: ServiceSubmissionLike) {
    const raw = [
      ...(submission.service?.departmentKeys ?? []),
      submission.service?.departmentKey,
      submission.service?.metadata?.department,
      submission.service?.metadata?.staffDepartment,
      ...(Array.isArray(submission.service?.metadata?.departmentKeys) ? submission.service.metadata.departmentKeys : []),
    ];
    return Array.from(new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean)));
  }

  private formatTelegramMessage(hotelName: string, submission: ServiceSubmissionLike, ruleName?: string) {
    const serviceName = this.pickLocalizedText(submission.service?.name) || submission.service?.serviceKey || submission.serviceId;
    const rows = Object.entries(submission.payload ?? {})
      .slice(0, 20)
      .map(([key, value]) => `• ${key}: ${this.formatValue(value)}`);
    return [
      '🔔 Có đăng ký dịch vụ mới',
      ruleName ? `Rule: ${ruleName}` : '',
      `Khách sạn: ${hotelName} (${submission.hotelId})`,
      `Dịch vụ: ${serviceName}`,
      `Trạng thái: ${submission.status ?? 'submitted'}`,
      `Session: ${submission.sessionId ?? 'no-session'}`,
      `Thời gian: ${(submission.submittedAt ?? submission.createdAt ?? new Date()).toISOString()}`,
      '',
      rows.length ? rows.join('\n') : 'Payload: trống',
      '',
      `Submission ID: ${submission.id}`,
    ].filter(item => item !== '').join('\n');
  }

  private pickLocalizedText(value?: string | Record<string, string>) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private formatValue(value: any) {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }
}
