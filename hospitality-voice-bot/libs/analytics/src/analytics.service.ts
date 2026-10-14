import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, In, Like, MoreThanOrEqual } from 'typeorm';
import { Conversation } from './entities/conversation.entity';
import { ConversationSession, ConversationSurvey, ConversationLifecycleStatus, ConversationCloseReason, SurveyStatus } from './entities/conversation-session.entity';
import { VoiceChatResponse, VoiceChatRequest } from '@app/shared';
import { ConversationRealtimeService } from './conversation-realtime.service';

export interface LogConversationDto {
  request:   VoiceChatRequest;
  response?: VoiceChatResponse;
  error?:    string;
  saveText:  boolean;
  meta?:     Record<string, any>;
}

export interface ConversationFilter {
  hotelId:    string;
  fromDate?:  Date;
  toDate?:    Date;
  lang?:      string;
  ragHit?:    boolean;
  hadError?:  boolean;
  search?:    string;
  sessionId?: string;
}

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @InjectRepository(Conversation)
    private readonly repo: Repository<Conversation>,
    @InjectRepository(ConversationSession)
    private readonly sessionRepo: Repository<ConversationSession>,
    @InjectRepository(ConversationSurvey)
    private readonly surveyRepo: Repository<ConversationSurvey>,
    @Optional()
    private readonly realtime?: ConversationRealtimeService,
  ) {}

  async touchConversation(dto: LogConversationDto & { hotelId: string; sessionId: string; lang: string; context?: Record<string, any> }) {
    const now = new Date();
    const existing = await this.sessionRepo.findOne({ where: { hotelId: dto.hotelId, sessionId: dto.sessionId } });
    const status: ConversationLifecycleStatus = existing?.status === 'closed' ? 'reopened' : 'active';
    const turns = (existing?.turns ?? 0) + 1;
    const summary = {
      ...(existing?.summary ?? {}),
      firstUserText: existing?.summary?.firstUserText ?? dto.request.text ?? '',
      lastUserText: dto.request.text ?? '',
      lastBotText: dto.response?.text ?? '',
      lastProvider: dto.response?.meta?.llmProvider ?? 'unknown',
      lastSenderType: dto.response?.meta?.senderType ?? dto.meta?.senderType ?? 'ai',
      lastBotMode: dto.response?.meta?.botMode ?? dto.meta?.botMode,
      lastRagHit: dto.response?.meta?.usedRag ?? false,
    };
    const entity = this.sessionRepo.create({
      ...(existing ?? {}),
      hotelId: dto.hotelId,
      sessionId: dto.sessionId,
      lang: dto.lang,
      status,
      turns,
      startedAt: existing?.startedAt ?? now,
      lastActivityAt: now,
      summary,
      context: dto.context ?? existing?.context ?? {},
      surveyStatus: existing?.surveyStatus ?? 'pending',
    });
    await this.sessionRepo.save(entity);
    return entity;
  }

  async markIdle(hotelId: string, sessionId: string, reason: ConversationCloseReason = 'inactivity') {
    const existing = await this.sessionRepo.findOne({ where: { hotelId, sessionId } });
    if (!existing || existing.status === 'closed') return existing ?? null;
    existing.status = 'idle';
    existing.idleSinceAt = new Date();
    existing.closeReason = reason;
    return this.sessionRepo.save(existing);
  }

  async markActive(hotelId: string, sessionId: string, context: Record<string, any> = {}) {
    const existing = await this.sessionRepo.findOne({ where: { hotelId, sessionId } });
    const now = new Date();
    if (!existing) {
      const created = this.sessionRepo.create({
        hotelId,
        sessionId,
        lang: context.lang ?? 'vi',
        status: 'active',
        turns: 0,
        startedAt: now,
        lastActivityAt: now,
        summary: {},
        context,
        surveyStatus: 'pending',
      });
      return this.sessionRepo.save(created);
    }
    existing.status = existing.status === 'closed' ? 'reopened' : 'active';
    existing.lastActivityAt = now;
    existing.context = { ...(existing.context ?? {}), ...context };
    return this.sessionRepo.save(existing);
  }

  async updateSessionContext(hotelId: string, sessionId: string, patch: Record<string, any>) {
    const existing = await this.sessionRepo.findOne({ where: { hotelId, sessionId } });
    const now = new Date();
    if (!existing) {
      return this.sessionRepo.save(this.sessionRepo.create({
        hotelId,
        sessionId,
        lang: patch.lang ?? 'vi',
        status: 'active',
        turns: 0,
        startedAt: now,
        lastActivityAt: now,
        summary: {},
        context: patch,
        surveyStatus: 'pending',
      }));
    }
    existing.context = { ...(existing.context ?? {}), ...patch };
    existing.lastActivityAt = now;
    return this.sessionRepo.save(existing);
  }

  async closeConversation(hotelId: string, sessionId: string, reason: ConversationCloseReason = 'unknown') {
    const existing = await this.sessionRepo.findOne({ where: { hotelId, sessionId } });
    if (!existing) return null;
    existing.status = 'closed';
    existing.closedAt = new Date();
    existing.closeReason = reason;
    return this.sessionRepo.save(existing);
  }

  async closeExpiredSessions(timeoutMs: number, maxRows = 200) {
    const cutoff = new Date(Date.now() - timeoutMs);
    const rows = await this.sessionRepo.find({
      where: [
        { status: 'active' as any, lastActivityAt: MoreThanOrEqual(new Date(0)) },
        { status: 'idle' as any, lastActivityAt: MoreThanOrEqual(new Date(0)) },
      ],
      order: { lastActivityAt: 'ASC' },
      take: maxRows,
    });
    const expired = rows.filter(row => row.lastActivityAt < cutoff && row.status !== 'closed');
    for (const row of expired) {
      row.status = 'closed';
      row.closedAt = new Date();
      row.closeReason = 'inactivity';
      await this.sessionRepo.save(row);
    }
    return { closed: expired.length, sessionIds: expired.map(row => row.sessionId) };
  }

  async queueSurvey(hotelId: string, sessionId: string) {
    const session = await this.sessionRepo.findOne({ where: { hotelId, sessionId } });
    if (!session || session.surveyStatus !== 'pending') return session ?? null;
    session.surveyStatus = 'sent';
    session.surveySentAt = new Date();
    await this.sessionRepo.save(session);
    return session;
  }

  async submitSurvey(hotelId: string, sessionId: string, score: number, label?: string, comment?: string) {
    const survey = await this.surveyRepo.findOne({ where: { hotelId, sessionId } });
    const entity = this.surveyRepo.create({
      ...(survey ?? {}),
      hotelId,
      sessionId,
      score,
      label,
      comment,
      meta: { submittedVia: 'bot', submittedAt: new Date().toISOString() },
    });
    const saved = await this.surveyRepo.save(entity);
    await this.sessionRepo.update({ hotelId, sessionId }, { surveyStatus: 'submitted', surveyRespondedAt: new Date() });
    return saved;
  }

  async getSessionById(hotelId: string, sessionId: string) {
    return this.sessionRepo.findOne({ where: { hotelId, sessionId } });
  }

  async getLatestConversation(hotelId: string, sessionId: string) {
    return this.repo.findOne({
      where: { hotelId, sessionId },
      order: { createdAt: 'DESC' },
    });
  }

  // ─── Log ─────────────────────────────────────────────────────────────────────

  async logConversation(dto: LogConversationDto): Promise<void> {
    try {
      const { request: req, response: res, error, saveText } = dto;
      const meta = res?.meta;
      const entity = this.repo.create({
        hotelId:        req.hotelId,
        sessionId:      req.sessionId,
        lang:           res?.lang ?? req.preferredLang ?? 'vi',
        hadAudio:       !!req.audioB64,
        userText:       saveText ? (req.text ?? null) : null,
        botText:        saveText ? (res?.text ?? null) : null,
        ragHit:         meta?.usedRag ?? false,
        ragChunks:      meta?.ragChunks ?? 0,
        sttDurationMs:  meta?.sttDurationMs,
        llmDurationMs:  meta?.totalDurationMs
                          ? meta.totalDurationMs - (meta.sttDurationMs ?? 0) - (meta.ttsDurationMs ?? 0)
                          : undefined,
        ttsDurationMs:  meta?.ttsDurationMs,
        totalDurationMs: meta?.totalDurationMs ?? 0,
        llmProvider:    meta?.llmProvider ?? 'unknown',
        ttsProvider:    res ? 'piper' : 'unknown',
        hadError:       !!error,
        errorMessage:   error ?? null,
        meta:           {
          ...(dto.meta ?? {}),
          ...(meta?.botMode && { botMode: meta.botMode }),
          ...(meta?.senderType && { senderType: meta.senderType }),
          ...(meta?.llmModel && { llmModel: meta.llmModel }),
          ...(meta?.handoffRequired !== undefined && { handoffRequired: meta.handoffRequired }),
          ...(meta?.handoffReason && { handoffReason: meta.handoffReason }),
        },
      });
      const saved = await this.repo.save(entity);
      this.realtime?.emitConversation(saved);
    } catch (err) {
      this.logger.error(`Failed to log conversation: ${err.message}`);
    }
  }

  async logConversationEvent(dto: {
    hotelId: string;
    sessionId: string;
    lang: string;
    userText?: string;
    botText?: string;
    hadAudio?: boolean;
    meta?: Record<string, any>;
    senderType?: 'guest' | 'ai' | 'ai_draft' | 'staff' | 'system';
    botMode?: string;
    staffUserId?: string;
    staffUserName?: string;
    staffDepartmentKey?: string;
  }): Promise<void> {
    try {
      const entity = this.repo.create({
        hotelId: dto.hotelId,
        sessionId: dto.sessionId,
        lang: dto.lang,
        hadAudio: dto.hadAudio ?? false,
        userText: dto.userText ?? null,
        botText: dto.botText ?? null,
        ragHit: false,
        ragChunks: 0,
        sttDurationMs: 0,
        llmDurationMs: 0,
        ttsDurationMs: 0,
        totalDurationMs: 0,
        llmProvider: 'service',
        ttsProvider: 'none',
        hadError: false,
        errorMessage: null,
        meta: {
          ...(dto.meta ?? {}),
          ...(dto.senderType && { senderType: dto.senderType }),
          ...(dto.botMode && { botMode: dto.botMode }),
          ...(dto.staffUserId && { staffUserId: dto.staffUserId }),
          ...(dto.staffUserName && { staffUserName: dto.staffUserName }),
          ...(dto.staffDepartmentKey && { staffDepartmentKey: dto.staffDepartmentKey }),
        },
      });
      const saved = await this.repo.save(entity);
      this.realtime?.emitConversation(saved);
    } catch (err) {
      this.logger.error(`Failed to log service conversation event: ${err.message}`);
    }
  }

  // ─── List với filter đầy đủ ───────────────────────────────────────────────────

  async listHandoffSessions(hotelId: string, page = 1, limit = 20) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const liveStatuses: ConversationLifecycleStatus[] = ['active', 'idle', 'reopened'];
    const handoffCondition = `(
      c.meta @> CAST(:handoffRequired AS jsonb)
      OR c.meta->>'senderType' = 'staff'
      OR c.meta->>'senderType' = 'ai_draft'
      OR c.meta->>'botMode' IN ('human_full', 'ai_suggest_human_approve', 'human_reply')
    )`;
    const idRows = await this.repo.createQueryBuilder('c')
      .select('c.id', 'id')
      .innerJoin(ConversationSession, 's', 's."hotelId" = c."hotelId" AND s."sessionId" = c."sessionId" AND s.status IN (:...liveStatuses)', { liveStatuses })
      .distinctOn(['c.sessionId'])
      .where('c."hotelId" = :hotelId', { hotelId })
      .andWhere(handoffCondition, { handoffRequired: JSON.stringify({ handoffRequired: true }) })
      .orderBy('c.sessionId', 'ASC')
      .addOrderBy('c.createdAt', 'DESC')
      .offset((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .getRawMany();
    const ids = idRows.map(row => row.id).filter(Boolean);
    const rowMap = ids.length
      ? new Map((await this.repo.find({ where: { id: In(ids) } })).map(row => [row.id, row]))
      : new Map<string, Conversation>();
    const rows = ids.map(id => rowMap.get(id)).filter(Boolean) as Conversation[];
    const totalRows = await this.repo.createQueryBuilder('c')
      .innerJoin(ConversationSession, 's', 's."hotelId" = c."hotelId" AND s."sessionId" = c."sessionId" AND s.status IN (:...liveStatuses)', { liveStatuses })
      .select('COUNT(DISTINCT c."sessionId")', 'count')
      .where('c."hotelId" = :hotelId', { hotelId })
      .andWhere(handoffCondition, { handoffRequired: JSON.stringify({ handoffRequired: true }) })
      .getRawOne();
    const lifecycles = await Promise.all(rows.map(row => this.getSessionById(hotelId, row.sessionId)));
    const lifecycleBySession = new Map(lifecycles.filter(Boolean).map(item => [item!.sessionId, item]));
    const items = rows.map(row => {
      const lifecycle = lifecycleBySession.get(row.sessionId);
      return {
        sessionId: row.sessionId,
        lang: lifecycle?.lang ?? row.lang,
        status: lifecycle?.status ?? 'active',
        lastActivityAt: lifecycle?.lastActivityAt ?? row.createdAt,
        summary: lifecycle?.summary ?? {},
        context: lifecycle?.context ?? {},
        latestConversation: row,
      };
    });
    const total = Number(totalRows?.count ?? 0);
    return { items, total, page: safePage, limit: safeLimit, pages: Math.ceil(total / safeLimit) };
  }

  async listRecentSessions(hotelId: string, page = 1, limit = 20) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const [sessions, total] = await this.sessionRepo.findAndCount({
      where: { hotelId, status: In(['active', 'idle', 'reopened'] as ConversationLifecycleStatus[]) },
      order: { lastActivityAt: 'DESC' },
      take: safeLimit,
      skip: (safePage - 1) * safeLimit,
    });
    const sessionIds = sessions.map(item => item.sessionId);
    const latestRows = sessionIds.length
      ? await this.repo.createQueryBuilder('c')
        .distinctOn(['c."sessionId"'])
        .where('c."hotelId" = :hotelId', { hotelId })
        .andWhere('c."sessionId" IN (:...sessionIds)', { sessionIds })
        .orderBy('c."sessionId"', 'ASC')
        .addOrderBy('c."createdAt"', 'DESC')
        .getMany()
      : [];
    const latestBySession = new Map(latestRows.map(row => [row.sessionId, row]));
    const items = sessions.map(session => ({
      sessionId: session.sessionId,
      lang: session.lang,
      status: session.status,
      lastActivityAt: session.lastActivityAt,
      summary: session.summary ?? {},
      context: session.context ?? {},
      latestConversation: latestBySession.get(session.sessionId) ?? null,
    }));
    return { items, total, page: safePage, limit: safeLimit, pages: Math.ceil(total / safeLimit) };
  }

  async updateConversationMeta(hotelId: string, conversationId: string, patch: Record<string, any>) {
    const row = await this.repo.findOne({ where: { hotelId, id: conversationId } });
    if (!row) return null;
    row.meta = { ...(row.meta ?? {}), ...patch };
    const saved = await this.repo.save(row);
    this.realtime?.emitConversation(saved);
    return saved;
  }

  async getConversationById(hotelId: string, conversationId: string) {
    return this.repo.findOne({ where: { hotelId, id: conversationId } });
  }

  async getConversations(filter: ConversationFilter, page = 1, limit = 20) {
    const qb = this.repo.createQueryBuilder('c')
      .where('c."hotelId" = :hotelId', { hotelId: filter.hotelId })
      .orderBy('c."createdAt"', 'DESC')
      .take(limit)
      .skip((page - 1) * limit);

    if (filter.fromDate) qb.andWhere('c."createdAt" >= :from', { from: filter.fromDate });
    if (filter.toDate)   qb.andWhere('c."createdAt" <= :to',   { to:   filter.toDate   });
    if (filter.lang)     qb.andWhere('c.lang = :lang',        { lang: filter.lang     });
    if (filter.ragHit   !== undefined) qb.andWhere('c."ragHit" = :ragHit',   { ragHit:   filter.ragHit   });
    if (filter.hadError !== undefined) qb.andWhere('c."hadError" = :hadError', { hadError: filter.hadError });
    if (filter.sessionId) qb.andWhere('c."sessionId" = :sid', { sid: filter.sessionId });

    if (filter.search) {
      qb.andWhere(
        '(c."userText" ILIKE :s OR c."botText" ILIKE :s OR c."sessionId" ILIKE :s)',
        { s: `%${filter.search}%` },
      );
    }

    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }

  // ─── Stats ─────────────────────────────────────────────────────────────────────

  async getStats(query: { hotelId: string; fromDate?: Date; toDate?: Date }) {
    const { hotelId } = query;
    const from = query.fromDate ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to   = query.toDate   ?? new Date();
    const where = { hotelId, createdAt: Between(from, to) };

    const [total, rows] = await Promise.all([
      this.repo.count({ where }),
      this.repo.createQueryBuilder('c')
        .select([
          'COUNT(*)::int                                AS total',
          'COUNT(*) FILTER (WHERE c."hadError")::int    AS errors',
          'COUNT(*) FILTER (WHERE c."ragHit")::int      AS rag_hits',
          'AVG(c."totalDurationMs")::int               AS avg_duration_ms',
          'AVG(c."sttDurationMs")::int                 AS avg_stt_ms',
          'AVG(c."ttsDurationMs")::int                 AS avg_tts_ms',
        ])
        .where('c."hotelId" = :hotelId', { hotelId })
        .andWhere('c."createdAt" BETWEEN :from AND :to', { from, to })
        .getRawOne(),
    ]);

    const byLang = await this.repo.createQueryBuilder('c')
      .select(['c.lang AS lang', 'COUNT(*)::int AS count'])
      .where('c."hotelId" = :hotelId', { hotelId })
      .andWhere('c."createdAt" BETWEEN :from AND :to', { from, to })
      .groupBy('c.lang').getRawMany();

    const byDay = await this.repo.createQueryBuilder('c')
      .select(['DATE(c."createdAt") AS date', 'COUNT(*)::int AS count', 'AVG(c."totalDurationMs")::int AS avg_ms'])
      .where('c."hotelId" = :hotelId', { hotelId })
      .andWhere('c."createdAt" >= :from7', { from7: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) })
      .groupBy('DATE(c."createdAt")').orderBy('date', 'ASC').getRawMany();

    const byProvider = await this.repo.createQueryBuilder('c')
      .select(['c."llmProvider" AS provider', 'COUNT(*)::int AS count'])
      .where('c."hotelId" = :hotelId', { hotelId })
      .andWhere('c."createdAt" BETWEEN :from AND :to', { from, to })
      .groupBy('c."llmProvider"').getRawMany();

    return {
      period: { from, to },
      summary: rows,
      byLang, byDay, byProvider,
      ragHitRate: total > 0 ? Math.round((Number(rows?.rag_hits ?? 0) / total) * 100) : 0,
    };
  }

  async getRecentErrors(hotelId: string, limit = 10) {
    return this.repo.find({
      where:  { hotelId, hadError: true },
      order:  { createdAt: 'DESC' },
      take:   limit,
    });
  }

  async getLifecycle(hotelId: string, sessionId: string) {
    return this.sessionRepo.findOne({ where: { hotelId, sessionId } });
  }

  async listLifecycle(hotelId: string, page = 1, limit = 20) {
    const [items, total] = await this.sessionRepo.findAndCount({
      where: { hotelId },
      order: { updatedAt: 'DESC' },
      take: limit,
      skip: (page - 1) * limit,
    });
    const sessionIds = items.map(item => item.sessionId);
    const firstRows = sessionIds.length
      ? await this.repo.createQueryBuilder('c')
        .distinctOn(['c."sessionId"'])
        .select('c."sessionId"', 'sessionId')
        .addSelect('c."userText"', 'firstUserText')
        .where('c."hotelId" = :hotelId', { hotelId })
        .andWhere('c."sessionId" IN (:...sessionIds)', { sessionIds })
        .andWhere('c."userText" IS NOT NULL')
        .andWhere('c."userText" <> :empty', { empty: '' })
        .orderBy('c."sessionId"', 'ASC')
        .addOrderBy('c."createdAt"', 'ASC')
        .getRawMany()
      : [];
    const firstTextBySession = new Map(firstRows.map(row => [row.sessionId, row.firstUserText]));
    const enrichedItems = items.map(item => ({
      ...item,
      firstUserText: item.summary?.firstUserText ?? firstTextBySession.get(item.sessionId) ?? null,
    }));
    return { items: enrichedItems, total, page, limit, pages: Math.ceil(total / limit) };
  }

  async listSurveys(hotelId: string, page = 1, limit = 20) {
    const [items, total] = await this.surveyRepo.findAndCount({
      where: { hotelId },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: (page - 1) * limit,
    });
    return { items, total, page, limit, pages: Math.ceil(total / limit) };
  }
}
