import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Conversation } from '@app/analytics';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { SignageContent, SignageMediaType } from './entities/signage-content.entity';

type SignagePayload = Partial<SignageContent> & {
  title?: string | Record<string, string>;
};

type SignageTarget = {
  apiKeyId?: string;
  roomNumber?: string;
};

type SignageAnalyticsFilter = {
  from?: Date;
  to?: Date;
  contentId?: string;
  apiKeyId?: string;
  roomNumber?: string;
  scopeType?: string;
  limit?: number;
};

@Injectable()
export class SignageService {
  constructor(
    @InjectRepository(SignageContent)
    private readonly repo: Repository<SignageContent>,
    @InjectRepository(Conversation)
    private readonly conversationRepo: Repository<Conversation>,
  ) {}

  async list(hotelId: string) {
    return this.repo.find({
      where: { hotelId },
      order: { priority: 'ASC', createdAt: 'DESC' },
    });
  }

  async listActive(hotelId: string, now = new Date(), target: SignageTarget = {}) {
    const rows = await this.repo.find({
      where: [
        { hotelId, enabled: true, startsAt: IsNull(), endsAt: IsNull() },
        { hotelId, enabled: true, startsAt: LessThanOrEqual(now), endsAt: IsNull() },
        { hotelId, enabled: true, startsAt: IsNull(), endsAt: MoreThanOrEqual(now) },
        { hotelId, enabled: true, startsAt: LessThanOrEqual(now), endsAt: MoreThanOrEqual(now) },
      ],
      order: { priority: 'ASC', createdAt: 'DESC' },
    });
    return rows
      .filter(row => this.matchesSchedule(row.schedule, now) && this.matchesScope(row.metadata, target))
      .sort((a, b) => {
        const rank = this.scopeRank(a.metadata) - this.scopeRank(b.metadata);
        if (rank !== 0) return rank;
        const priority = a.priority - b.priority;
        if (priority !== 0) return priority;
        return b.createdAt.getTime() - a.createdAt.getTime();
      });
  }

  async create(hotelId: string, data: SignagePayload) {
    const entity = this.repo.create(this.normalize(hotelId, data));
    return this.repo.save(entity);
  }

  async update(hotelId: string, id: string, data: SignagePayload) {
    const entity = await this.repo.findOne({ where: { hotelId, id } });
    if (!entity) throw new NotFoundException('Signage content not found');
    Object.assign(entity, this.normalize(hotelId, data, entity));
    return this.repo.save(entity);
  }

  async delete(hotelId: string, id: string) {
    const result = await this.repo.delete({ hotelId, id });
    if (!result.affected) throw new NotFoundException('Signage content not found');
    return { deleted: true };
  }

  async get(hotelId: string, id: string) {
    return this.repo.findOne({ where: { hotelId, id } });
  }

  async analyticsSummary(hotelId: string, filter: SignageAnalyticsFilter = {}) {
    const row = await this.analyticsQb(hotelId, filter)
      .select([
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_shown')::int AS shown`,
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_dismissed')::int AS dismissed`,
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_cta_clicked')::int AS "ctaClicked"`,
        `AVG(NULLIF(c.meta->>'visibleDurationMs', '')::int)::int AS "avgVisibleDurationMs"`,
      ])
      .getRawOne();
    const shown = Number(row?.shown ?? 0);
    const ctaClicked = Number(row?.ctaClicked ?? 0);
    return {
      shown,
      dismissed: Number(row?.dismissed ?? 0),
      ctaClicked,
      ctr: shown > 0 ? Number((ctaClicked / shown).toFixed(4)) : 0,
      avgVisibleDurationMs: Number(row?.avgVisibleDurationMs ?? 0),
    };
  }

  async analyticsByContent(hotelId: string, filter: SignageAnalyticsFilter = {}) {
    const rows = await this.analyticsQb(hotelId, filter)
      .select([
        `c.meta->>'signageContentId' AS "contentId"`,
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_shown')::int AS shown`,
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_cta_clicked')::int AS "ctaClicked"`,
        `MAX(c."createdAt") AS "lastEventAt"`,
        `MAX(c."createdAt") FILTER (WHERE c.meta->>'eventType' = 'signage_shown') AS "lastShownAt"`,
      ])
      .groupBy(`c.meta->>'signageContentId'`)
      .orderBy('shown', 'DESC')
      .limit(Math.min(100, Math.max(1, Number(filter.limit ?? 50))))
      .getRawMany();
    const contentIds = rows.map(row => row.contentId).filter(Boolean);
    const contents = contentIds.length ? await this.repo.find({ where: { id: In(contentIds) } }) : [];
    const contentMap = new Map(contents.map(item => [item.id, item]));
    return rows.map(row => {
      const content = contentMap.get(row.contentId);
      const shown = Number(row.shown ?? 0);
      const ctaClicked = Number(row.ctaClicked ?? 0);
      return {
        contentId: row.contentId,
        title: content?.title ?? {},
        mediaType: content?.mediaType ?? null,
        scopeType: content?.metadata?.signageScope?.type ?? 'all',
        shown,
        ctaClicked,
        ctr: shown > 0 ? Number((ctaClicked / shown).toFixed(4)) : 0,
        lastShownAt: row.lastShownAt,
        lastEventAt: row.lastEventAt,
      };
    });
  }

  async analyticsByDevice(hotelId: string, filter: SignageAnalyticsFilter = {}) {
    const rows = await this.analyticsQb(hotelId, filter)
      .select([
        `c.meta->>'sourceApiKeyId' AS "apiKeyId"`,
        `c.meta->>'sourceApiKeyLabel' AS "apiKeyLabel"`,
        `c.meta->>'roomNumber' AS "roomNumber"`,
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_shown')::int AS shown`,
        `COUNT(*) FILTER (WHERE c.meta->>'eventType' = 'signage_cta_clicked')::int AS "ctaClicked"`,
        `MAX(c."createdAt") AS "lastEventAt"`,
      ])
      .groupBy(`c.meta->>'sourceApiKeyId'`)
      .addGroupBy(`c.meta->>'sourceApiKeyLabel'`)
      .addGroupBy(`c.meta->>'roomNumber'`)
      .orderBy('shown', 'DESC')
      .limit(Math.min(100, Math.max(1, Number(filter.limit ?? 50))))
      .getRawMany();
    return rows.map(row => {
      const shown = Number(row.shown ?? 0);
      const ctaClicked = Number(row.ctaClicked ?? 0);
      return {
        apiKeyId: row.apiKeyId,
        apiKeyLabel: row.apiKeyLabel,
        roomNumber: row.roomNumber,
        shown,
        ctaClicked,
        ctr: shown > 0 ? Number((ctaClicked / shown).toFixed(4)) : 0,
        lastEventAt: row.lastEventAt,
      };
    });
  }

  async analyticsEvents(hotelId: string, filter: SignageAnalyticsFilter = {}) {
    const rows = await this.analyticsQb(hotelId, filter)
      .orderBy('c."createdAt"', 'DESC')
      .limit(Math.min(200, Math.max(1, Number(filter.limit ?? 50))))
      .getMany();
    const contentIds = rows.map(row => row.meta?.signageContentId).filter(Boolean);
    const contents = contentIds.length ? await this.repo.find({ where: { id: In(Array.from(new Set(contentIds))) } }) : [];
    const contentMap = new Map(contents.map(item => [item.id, item]));
    return rows.map(row => {
      const content = contentMap.get(row.meta?.signageContentId);
      return {
        id: row.id,
        eventType: row.meta?.eventType,
        contentId: row.meta?.signageContentId,
        contentTitle: content?.title ?? {},
        apiKeyId: row.meta?.sourceApiKeyId,
        apiKeyLabel: row.meta?.sourceApiKeyLabel,
        roomNumber: row.meta?.roomNumber,
        ctaType: row.meta?.ctaType,
        ctaTarget: row.meta?.ctaTarget,
        dismissReason: row.meta?.dismissReason,
        visibleDurationMs: Number(row.meta?.visibleDurationMs ?? 0),
        createdAt: row.createdAt,
      };
    });
  }

  private normalize(hotelId: string, data: SignagePayload, current?: SignageContent): Partial<SignageContent> {
    const mediaUrl = data.mediaUrl ?? current?.mediaUrl;
    if (!mediaUrl?.trim()) throw new BadRequestException('mediaUrl is required');
    const mediaType = this.normalizeMediaType(data.mediaType ?? current?.mediaType);
    const durationSeconds = Math.max(3, Math.min(300, Number(data.durationSeconds ?? current?.durationSeconds ?? 10)));
    return {
      hotelId,
      title: this.normalizeTitle(data.title ?? current?.title, mediaUrl),
      mediaType,
      mediaUrl: mediaUrl.trim(),
      thumbnailUrl: data.thumbnailUrl ?? current?.thumbnailUrl ?? null,
      durationSeconds,
      priority: Number(data.priority ?? current?.priority ?? 0),
      enabled: data.enabled ?? current?.enabled ?? true,
      startsAt: data.startsAt !== undefined ? this.parseDate(data.startsAt as any) : current?.startsAt ?? null,
      endsAt: data.endsAt !== undefined ? this.parseDate(data.endsAt as any) : current?.endsAt ?? null,
      schedule: this.normalizeSchedule(data.schedule ?? current?.schedule),
      cta: this.normalizeCta(data.cta ?? current?.cta),
      metadata: data.metadata ?? current?.metadata ?? {},
    };
  }

  private normalizeMediaType(value?: string): SignageMediaType {
    return value === 'video' ? 'video' : 'image';
  }

  private normalizeTitle(value: any, fallback: string): Record<string, string> {
    if (typeof value === 'string') return { vi: value, en: value };
    const title = value && typeof value === 'object' ? value : {};
    return {
      vi: String(title.vi ?? title.en ?? fallback).trim(),
      en: String(title.en ?? title.vi ?? fallback).trim(),
      ...(title.zh ? { zh: String(title.zh).trim() } : {}),
      ...(title.ja ? { ja: String(title.ja).trim() } : {}),
      ...(title.ko ? { ko: String(title.ko).trim() } : {}),
    };
  }

  private normalizeSchedule(value: any) {
    const days: number[] = Array.isArray(value?.days)
      ? value.days.map((day: any) => Number(day)).filter((day: number) => Number.isInteger(day) && day >= 0 && day <= 6)
      : [];
    const timeRanges = Array.isArray(value?.timeRanges)
      ? value.timeRanges
        .map((range: any) => ({ start: String(range?.start ?? '').trim(), end: String(range?.end ?? '').trim() }))
        .filter((range: any) => range.start && range.end)
      : [];
    return { ...(days.length ? { days: Array.from(new Set(days)) } : {}), ...(timeRanges.length ? { timeRanges } : {}) };
  }

  private normalizeCta(value: any) {
    if (!value || value.type === 'none') return null;
    const type = ['url', 'service', 'mini_app'].includes(value.type) ? value.type : 'none';
    if (type === 'none') return null;
    const label = typeof value.label === 'string'
      ? { vi: value.label, en: value.label }
      : value.label && typeof value.label === 'object'
        ? value.label
        : {};
    return {
      type,
      label,
      url: String(value.url ?? '').trim() || undefined,
      serviceKey: String(value.serviceKey ?? '').trim() || undefined,
      appKey: String(value.appKey ?? '').trim() || undefined,
      icon: String(value.icon ?? '').trim() || undefined,
    };
  }

  private parseDate(value: string | Date | null | undefined) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private matchesSchedule(schedule: SignageContent['schedule'], now: Date) {
    const days = Array.isArray(schedule?.days) ? schedule.days : [];
    if (days.length && !days.includes(now.getDay())) return false;
    const ranges = Array.isArray(schedule?.timeRanges) ? schedule.timeRanges : [];
    if (!ranges.length) return true;
    const current = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return ranges.some(range => {
      const start = String(range.start ?? '');
      const end = String(range.end ?? '');
      if (!start || !end) return false;
      return start <= end ? current >= start && current <= end : current >= start || current <= end;
    });
  }

  private matchesScope(metadata: SignageContent['metadata'], target: SignageTarget) {
    const scope = metadata?.signageScope;
    if (!scope || scope.type === 'all') return true;
    if (scope.type === 'api_key') {
      const ids = Array.isArray(scope.apiKeyIds) ? scope.apiKeyIds.map(String) : [];
      return Boolean(target.apiKeyId && ids.includes(target.apiKeyId));
    }
    if (scope.type === 'room') {
      const rooms = Array.isArray(scope.roomNumbers) ? scope.roomNumbers.map((item: any) => String(item).trim()) : [];
      return Boolean(target.roomNumber && rooms.includes(String(target.roomNumber).trim()));
    }
    return true;
  }

  private scopeRank(metadata: SignageContent['metadata']) {
    const type = metadata?.signageScope?.type;
    if (type === 'api_key') return 0;
    if (type === 'room') return 1;
    return 2;
  }

  private analyticsQb(hotelId: string, filter: SignageAnalyticsFilter) {
    const qb = this.conversationRepo.createQueryBuilder('c')
      .where('c."hotelId" = :hotelId', { hotelId })
      .andWhere(`c.meta->>'eventType' IN (:...eventTypes)`, {
        eventTypes: ['signage_shown', 'signage_dismissed', 'signage_cta_clicked'],
      });
    if (filter.from) qb.andWhere('c."createdAt" >= :from', { from: filter.from });
    if (filter.to) qb.andWhere('c."createdAt" <= :to', { to: filter.to });
    if (filter.contentId) qb.andWhere(`c.meta->>'signageContentId' = :contentId`, { contentId: filter.contentId });
    if (filter.apiKeyId) qb.andWhere(`c.meta->>'sourceApiKeyId' = :apiKeyId`, { apiKeyId: filter.apiKeyId });
    if (filter.roomNumber) qb.andWhere(`c.meta->>'roomNumber' = :roomNumber`, { roomNumber: filter.roomNumber });
    if (filter.scopeType) qb.andWhere(`c.meta->>'scopeType' = :scopeType`, { scopeType: filter.scopeType });
    return qb;
  }
}
