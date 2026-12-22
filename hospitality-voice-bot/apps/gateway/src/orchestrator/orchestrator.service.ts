import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { SttService } from '@app/stt';
import { TtsService } from '@app/tts';
import { LlmService } from '@app/llm';
import { RagService } from '@app/rag';
import { SessionService, VoiceChatRequest, VoiceChatResponse, SupportedLang, BotOperationMode } from '@app/shared';
import { HotelService } from '@app/hotel';
import { AnalyticsService } from '@app/analytics';
import { WebhookService } from '@app/webhook';
import { ScenarioService } from '@app/scenario';
import { RestaurantService } from '@app/restaurant';
import { LaundryService } from '@app/laundry';
import { NotificationsService } from '../notifications/notifications.service';

type DynamicIntent = 'time' | 'date' | 'weather' | 'fx' | 'travel' | 'restaurant_menu';
type RoutingSource = 'mini_app' | 'service' | 'live_api' | 'scenario' | 'rag';

@Injectable()
export class OrchestratorService {
  private readonly logger = new Logger(OrchestratorService.name);

  constructor(
    private readonly stt: SttService,
    private readonly tts: TtsService,
    private readonly llm: LlmService,
    private readonly rag: RagService,
    private readonly session: SessionService,
    private readonly hotels: HotelService,
    private readonly analytics: AnalyticsService,
    private readonly webhook: WebhookService,
    private readonly scenarios: ScenarioService,
    private readonly restaurant: RestaurantService,
    private readonly laundry: LaundryService,
    private readonly notifications: NotificationsService,
  ) {}

  async handleVoiceChat(req: VoiceChatRequest): Promise<VoiceChatResponse> {
    const total = Date.now();
    if (!req.audioB64 && !req.text) throw new BadRequestException('Provide audioB64 or text');

    let hotelSettings: Record<string, any> = {};
    let hotelProfile: { name?: string; address?: string; slug?: string } | undefined;
    try {
      const hotel = await this.hotels.findBySlug(req.hotelId);
      hotelSettings = hotel.settings ?? {};
      hotelProfile = { name: hotel.name, address: hotel.address, slug: hotel.slug };
    } catch {}

    let response: VoiceChatResponse | undefined;
    let errorMsg: string | undefined;
    let userText = req.text ?? '';
    let conversationRequest: VoiceChatRequest = req;

    try {
      let detectedLang: SupportedLang;
      let sttDurationMs: number | undefined;

      if (req.audioB64) {
        const buf = Buffer.from(req.audioB64, 'base64');
        const t = Date.now();
        const result = await this.stt.transcribe(buf);
        sttDurationMs = Date.now() - t;
        userText = await this._normalizeTranscript(result.text, result.lang);
        detectedLang = result.lang;
        this.logger.log(`STT -> "${userText.slice(0, 60)}" [${detectedLang}] ${sttDurationMs}ms`);
      } else {
        userText = req.text!;
        detectedLang = req.preferredLang ?? 'vi';
      }

      const lang = req.preferredLang ?? detectedLang;
      const ttsLang = this._resolveTtsLang(lang, userText);
      conversationRequest = { ...req, text: userText };
      const lifecycle = await this.analytics.getSessionById(req.hotelId, req.sessionId).catch(() => null);
      const botMode = this._resolveBotOperationMode(hotelSettings, req, lifecycle?.context);
      const sourceContext = {
        hotelProfile,
        hotelSettings,
        botOperationOverride: lifecycle?.context?.botOperationModeOverride ?? null,
        apiKeyId: req.apiKeyId,
        apiKeyLabel: req.apiKeyLabel,
        apiKeyType: req.apiKeyType,
        apiKeyContext: req.apiKeyContext ?? {},
      };
      await this.analytics.touchConversation({
        request: conversationRequest,
        lang,
        hotelId: req.hotelId,
        sessionId: req.sessionId,
        saveText: true,
        context: sourceContext,
      }).catch(() => {});

      if (botMode === 'human_full') {
        response = await this._buildHumanHandoffResponse({
          lang,
          ttsLang,
          userText,
          sttDurationMs,
          sessionId: req.sessionId,
          totalStartedAt: total,
          botMode,
          reason: 'human_full',
        });
        return response;
      }

      if (botMode === 'hybrid_forms_auto') {
        const actionRoute = await this._matchActionRoute(userText, lang, req.hotelId, hotelSettings, req.apiKeyScopes ?? []);
        if (actionRoute) {
          const ttsStart = Date.now();
          const ttsResult = await this._synthesizeSafely(this._stripForTts(actionRoute.reply.text), ttsLang);
          const ttsDurationMs = Date.now() - ttsStart;
          response = {
            text: actionRoute.reply.text,
            audioB64: ttsResult?.audioB64 ?? '',
            lang,
            sessionId: req.sessionId,
            meta: {
              userText,
              sttDurationMs,
              llmProvider: 'rules',
              botMode,
              senderType: 'system',
              usedRag: false,
              ragChunks: 0,
              ttsDurationMs,
              totalDurationMs: Date.now() - total,
              ...(actionRoute.reply.ctas && actionRoute.reply.ctas.length > 0 && { ctas: actionRoute.reply.ctas }),
            } as any,
          };
          return response;
        }
        response = await this._buildHumanHandoffResponse({
          lang,
          ttsLang,
          userText,
          sttDurationMs,
          sessionId: req.sessionId,
          totalStartedAt: total,
          botMode,
          reason: 'hybrid_chat',
        });
        return response;
      }

      const dynamicReply = await this._handleDynamicFacts(userText, lang, req.hotelId, hotelSettings, hotelProfile, req.apiKeyScopes ?? []);
      if (dynamicReply) {
        const ttsStart = Date.now();
        const ttsResult = await this._synthesizeSafely(this._stripForTts(dynamicReply.text), ttsLang);
        const ttsDurationMs = Date.now() - ttsStart;
        response = {
          text: dynamicReply.text,
          audioB64: ttsResult?.audioB64 ?? '',
          lang,
          sessionId: req.sessionId,
          meta: {
            userText,
            sttDurationMs,
            llmProvider: 'rules',
            botMode,
            senderType: 'system',
            usedRag: false,
            ragChunks: 0,
            ttsDurationMs,
            totalDurationMs: Date.now() - total,
            ...(dynamicReply.ctas && dynamicReply.ctas.length > 0 && { ctas: dynamicReply.ctas }),
          } as any,
        };
        return response;
      }

      let ragChunks: any[] = [];
      try {
        const ragResult = await this.rag.search(userText, lang, req.hotelId);
        ragChunks = ragResult.chunks;
        this.logger.log(`RAG -> ${ragChunks.length} chunks`);
      } catch (err) {
        this.logger.warn(`RAG failed: ${err.message}`);
      }

      const history = await this.session.getHistory(req.sessionId);
      const summary = await this.session.getSummary(req.sessionId).catch(() => '');
      const tags = await this.session.getTags(req.sessionId).catch(() => []);
      const llmContextText = await this._buildLlmContextText(req, hotelSettings, hotelProfile);
      const llmContextSettings = hotelSettings.llmContext ?? {};
      const llmHistory = [
        ...(summary ? [{ role: 'system' as const, content: `Conversation summary so far:\n${summary}` }] : []),
        ...(tags.length > 0 ? [{ role: 'system' as const, content: `Memory tags:\n${tags.join(', ')}` }] : []),
        ...history.slice(-8),
      ];
      const llmResult = await this.llm.chat(userText, lang, ragChunks, llmHistory, {
        systemPrompt: hotelSettings.llmSystemPrompt,
        contextText: llmContextText,
        maxHistoryMessages: Number(llmContextSettings.maxConversationMessages ?? 6),
      });
      this.logger.log(`LLM -> "${llmResult.text.slice(0, 60)}" provider=${llmResult.provider}`);

      const shouldRunScenario = this._routePriority(hotelSettings, 'scenario') <= this._routePriority(hotelSettings, 'rag');
      const scenarioResult = shouldRunScenario
        ? await this.scenarios.run({
            userText,
            lang,
            hotelId: req.hotelId,
            sessionId: req.sessionId,
            ragChunks,
            llmResponse: llmResult.text,
          })
        : { finalText: llmResult.text, modified: false, matchedScenarios: [], ctas: [] };

      const finalText = scenarioResult.finalText;
      if (scenarioResult.modified) {
        this.logger.log(
          `Scenario modified response. Matched: [${scenarioResult.matchedScenarios.join(', ')}]` +
          ` CTAs: ${scenarioResult.ctas.length}`,
        );
      }

      if (botMode === 'ai_suggest_human_approve') {
        await this.analytics.logConversationEvent({
          hotelId: req.hotelId,
          sessionId: req.sessionId,
          lang,
          botText: finalText,
          senderType: 'ai_draft',
          botMode,
          meta: {
            draftStatus: 'pending',
            llmProvider: llmResult.provider,
            llmModel: llmResult.model,
            usedRag: llmResult.usedRag || ragChunks.length > 0,
            ragChunks: ragChunks.length,
            matchedScenarios: scenarioResult.matchedScenarios,
            ctas: scenarioResult.ctas,
          },
        });
        response = await this._buildHumanHandoffResponse({
          lang,
          ttsLang,
          userText,
          sttDurationMs,
          sessionId: req.sessionId,
          totalStartedAt: total,
          botMode,
          reason: 'ai_draft_pending',
        });
        return response;
      }

      await this.session.appendHistory(req.sessionId, userText, finalText);
      this._refreshSessionMemory(req.sessionId, lang, summary, tags, history, userText, finalText).catch(() => {});
      await this.analytics.touchConversation({
        request: conversationRequest,
        response: {
          text: finalText,
          audioB64: '',
          lang,
          sessionId: req.sessionId,
          meta: {
            userText,
            sttDurationMs,
            llmProvider: llmResult.provider,
            llmModel: llmResult.model,
            botMode,
            senderType: 'ai',
            usedRag: llmResult.usedRag || ragChunks.length > 0,
            ragChunks: ragChunks.length,
            ttsDurationMs: 0,
            totalDurationMs: 0,
          },
        } as any,
        lang,
        hotelId: req.hotelId,
        sessionId: req.sessionId,
        saveText: true,
        context: sourceContext,
      }).catch(() => {});

      const ttsText = this._stripForTts(finalText);
      const ttsStart = Date.now();
      const ttsResult = await this._synthesizeSafely(ttsText, ttsLang);
      const ttsDurationMs = Date.now() - ttsStart;

      response = {
        text: finalText,
        audioB64: ttsResult?.audioB64 ?? '',
        lang,
        sessionId: req.sessionId,
        meta: {
          userText,
          sttDurationMs,
          llmProvider: llmResult.provider,
          llmModel: llmResult.model,
          botMode,
          senderType: 'ai',
          usedRag: llmResult.usedRag || ragChunks.length > 0,
          ragChunks: ragChunks.length,
          ttsDurationMs,
            totalDurationMs: Date.now() - total,
            ...(scenarioResult.ctas.length > 0 && { ctas: scenarioResult.ctas }),
            ...(scenarioResult.matchedScenarios.length > 0 && {
              matchedScenarios: scenarioResult.matchedScenarios,
            }),
        } as any,
      };
    } catch (err) {
      errorMsg = err.message;
      throw err;
    } finally {
      const saveText = hotelSettings.saveConversations !== false;
      this.analytics.logConversation({ request: conversationRequest, response, error: errorMsg, saveText }).catch(() => {});
      if (response) {
        this.analytics.queueSurvey(req.hotelId, req.sessionId).catch(() => {});
      } else if (errorMsg) {
        this.analytics.markIdle(req.hotelId, req.sessionId, 'unknown').catch(() => {});
      }

      if (response) {
        if ((response.meta as any)?.handoffRequired) {
          this._notifyHandoffIfNeeded(req, response, conversationRequest.text).catch(() => {});
        }
        this.webhook.dispatch(req.hotelId, 'conversation.created', {
          sessionId: req.sessionId,
          lang: response.lang,
          userText: hotelSettings.saveConversations !== false ? conversationRequest.text : undefined,
          botText: hotelSettings.saveConversations !== false ? response.text : undefined,
          meta: response.meta,
        }).catch(() => {});
      } else if (errorMsg) {
        this.webhook.dispatch(req.hotelId, 'conversation.error', {
          sessionId: req.sessionId,
          error: errorMsg,
        }).catch(() => {});
      }
    }

    return response!;
  }

  private async _notifyHandoffIfNeeded(req: VoiceChatRequest, response: VoiceChatResponse, userText?: string) {
    const session = await this.analytics.getSessionById(req.hotelId, req.sessionId).catch(() => null);
    if (session?.context?.handoffNotification?.notifiedAt) return;
    await this.analytics.updateSessionContext(req.hotelId, req.sessionId, {
      handoffNotification: {
        notifiedAt: new Date().toISOString(),
        reason: (response.meta as any)?.handoffReason ?? null,
        botMode: (response.meta as any)?.botMode ?? null,
      },
    });
    await this.notifications.notifyConversationHandoff({
      hotelId: req.hotelId,
      sessionId: req.sessionId,
      lang: response.lang,
      reason: (response.meta as any)?.handoffReason,
      botMode: (response.meta as any)?.botMode,
      userText,
      apiKeyLabel: req.apiKeyLabel,
      departmentKey: req.apiKeyContext?.handoffDepartment ?? req.apiKeyContext?.department ?? 'frontdesk',
      actor: {
        source: 'bot',
        apiKeyId: req.apiKeyId,
        apiKeyLabel: req.apiKeyLabel,
        apiKeyType: req.apiKeyType,
      },
    });
  }

  private _resolveBotOperationMode(hotelSettings: Record<string, any>, req: VoiceChatRequest, sessionContext?: Record<string, any>): BotOperationMode {
    const value = sessionContext?.botOperationModeOverride ?? req.apiKeyContext?.botOperationMode ?? req.apiKeyContext?.botMode ?? hotelSettings.botOperationMode;
    if (value === 'human_full' || value === 'hybrid_forms_auto' || value === 'ai_suggest_human_approve') return value;
    return 'ai_full';
  }

  private async _buildHumanHandoffResponse(input: {
    lang: SupportedLang;
    ttsLang: SupportedLang;
    userText: string;
    sttDurationMs?: number;
    sessionId: string;
    totalStartedAt: number;
    botMode: BotOperationMode;
    reason: string;
  }): Promise<VoiceChatResponse> {
    const text = this._humanHandoffText(input.lang);
    const ttsStart = Date.now();
    const ttsResult = await this._synthesizeSafely(this._stripForTts(text), input.ttsLang);
    const ttsDurationMs = Date.now() - ttsStart;
    return {
      text,
      audioB64: ttsResult?.audioB64 ?? '',
      lang: input.lang,
      sessionId: input.sessionId,
      meta: {
        userText: input.userText,
        sttDurationMs: input.sttDurationMs,
        llmProvider: 'human',
        botMode: input.botMode,
        senderType: 'system',
        handoffRequired: true,
        handoffReason: input.reason,
        usedRag: false,
        ragChunks: 0,
        ttsDurationMs,
        totalDurationMs: Date.now() - input.totalStartedAt,
      } as any,
    };
  }

  private _humanHandoffText(lang: SupportedLang): string {
    const text: Record<string, string> = {
      vi: 'Mình đã chuyển tin nhắn của bạn cho nhân viên phụ trách. Nhân viên sẽ hỗ trợ bạn trực tiếp ngay khi có thể.',
      en: 'I have forwarded your message to the staff. A staff member will assist you directly as soon as possible.',
      zh: '我已将您的消息转给工作人员。工作人员会尽快直接协助您。',
      ja: 'スタッフにメッセージを共有しました。担当スタッフができるだけ早く直接サポートします。',
      ko: '메시지를 담당 직원에게 전달했습니다. 직원이 가능한 한 빨리 직접 도와드리겠습니다.',
    };
    return text[lang] ?? text.en;
  }

  async handleVoiceChatDryRun(
    req: VoiceChatRequest,
    history: Array<{ role: 'user' | 'assistant' | 'system'; content: string }> = [],
  ): Promise<VoiceChatResponse> {
    const total = Date.now();
    if (!req.text) throw new BadRequestException('Dry-run requires text');

    let hotelSettings: Record<string, any> = {};
    let hotelProfile: { name?: string; address?: string; slug?: string } | undefined;
    try {
      const hotel = await this.hotels.findBySlug(req.hotelId);
      hotelSettings = hotel.settings ?? {};
      hotelProfile = { name: hotel.name, address: hotel.address, slug: hotel.slug };
    } catch {}

    const userText = req.text;
    const lang = req.preferredLang ?? 'vi';

    const dynamicReply = await this._handleDynamicFacts(userText, lang, req.hotelId, hotelSettings, hotelProfile, req.apiKeyScopes ?? []);
    if (dynamicReply) {
      return {
        text: dynamicReply.text,
        audioB64: '',
        lang,
        sessionId: req.sessionId,
        meta: {
          userText,
          llmProvider: 'rules',
          usedRag: false,
          ragChunks: 0,
          ttsDurationMs: 0,
          totalDurationMs: Date.now() - total,
          dryRun: true,
        } as any,
      };
    }

    let ragChunks: any[] = [];
    try {
      const ragResult = await this.rag.search(userText, lang, req.hotelId);
      ragChunks = ragResult.chunks;
    } catch (err) {
      this.logger.warn(`Dry-run RAG failed: ${err.message}`);
    }

    const llmContextText = await this._buildLlmContextText(req, hotelSettings, hotelProfile);
    const llmContextSettings = hotelSettings.llmContext ?? {};
    const llmResult = await this.llm.chat(userText, lang, ragChunks, history.slice(-8), {
      systemPrompt: hotelSettings.llmSystemPrompt,
      contextText: llmContextText,
      maxHistoryMessages: Number(llmContextSettings.maxConversationMessages ?? 6),
    });
    const shouldRunScenario = this._routePriority(hotelSettings, 'scenario') <= this._routePriority(hotelSettings, 'rag');
    const scenarioResult = shouldRunScenario
      ? await this.scenarios.run({
          userText,
          lang,
          hotelId: req.hotelId,
          sessionId: req.sessionId,
          ragChunks,
          llmResponse: llmResult.text,
        })
      : { finalText: llmResult.text, modified: false, matchedScenarios: [], ctas: [] };

    return {
      text: scenarioResult.finalText,
      audioB64: '',
      lang,
      sessionId: req.sessionId,
      meta: {
        userText,
        llmProvider: llmResult.provider,
        usedRag: llmResult.usedRag || ragChunks.length > 0,
        ragChunks: ragChunks.length,
        ttsDurationMs: 0,
        totalDurationMs: Date.now() - total,
        dryRun: true,
        ...(scenarioResult.ctas.length > 0 && { ctas: scenarioResult.ctas }),
        ...(scenarioResult.matchedScenarios.length > 0 && {
          matchedScenarios: scenarioResult.matchedScenarios,
        }),
      } as any,
    };
  }

  async healthCheck() {
    const [stt, tts, llm, rag] = await Promise.all([
      this.stt.healthCheck(),
      this.tts.healthCheck(),
      this.llm.healthCheck(),
      this.rag.healthCheck(),
    ]);
    return {
      stt, tts, llm, rag,
      session: { provider: this.session.isUsingRedis ? 'redis' : 'in-memory' },
    };
  }

  async clearSession(sessionId: string) {
    await this.session.clearSession(sessionId);
  }

  async markSessionIdle(hotelId: string, sessionId: string) {
    await this.analytics.markIdle(hotelId, sessionId, 'inactivity').catch(() => {});
  }

  async closeSession(hotelId: string, sessionId: string, reason: string) {
    const session = await this.analytics.closeConversation(hotelId, sessionId, reason as any).catch(() => null);
    const updated = await this.analytics.queueSurvey(hotelId, sessionId).catch(() => null);
    await this.session.clearSession(sessionId).catch(() => {});
    return {
      session,
      survey: updated ? { status: updated.surveyStatus, sentAt: updated.surveySentAt } : null,
    };
  }

  private _stripForTts(text: string): string {
    return text
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/#{1,6}\s/g, '')
      .replace(/[ðŸŽ¬ðŸ“‹ðŸ’†ðŸ½ï¸ðŸš¨ðŸ†˜ðŸ“žðŸŽ¯]/gu, '')
      .replace(/\n{2,}/g, '. ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  private _resolveTtsLang(lang: SupportedLang, text: string): SupportedLang {
    const normalizedText = text.toLowerCase();
    const hasEnglishSignals = /[a-z]{3,}/i.test(normalizedText) && !/[à-ỹ]/i.test(normalizedText);
    const hasVietnameseSignals = /[à-ỹ]/i.test(normalizedText) || /(hôm nay|ngày mai|thời tiết|du lịch|tỷ giá|khách sạn)/i.test(normalizedText);

    if (hasVietnameseSignals && !hasEnglishSignals) return 'vi';
    if (hasEnglishSignals && !hasVietnameseSignals) return 'en';
    return lang;
  }

  private async _synthesizeSafely(text: string, lang: SupportedLang) {
    if (!text.trim()) return null;
    try {
      return await this.tts.synthesize(text, lang);
    } catch (error) {
      this.logger.warn(`TTS skipped for lang=${lang}: ${error?.message ?? error}`);
      return null;
    }
  }

  private async _normalizeTranscript(text: string, lang: SupportedLang): Promise<string> {
    const trimmed = text.trim();
    if (!trimmed) return trimmed;

    try {
      const result = await this.llm.chat(
        `Normalize this transcript for ${lang}. Keep the original meaning, fix punctuation lightly, and return only the cleaned transcript:\n${trimmed}`,
        lang,
        [],
        [],
      );
      return result.text?.trim() || trimmed;
    } catch {
      return trimmed;
    }
  }

  private async _refreshSessionMemory(
    sessionId: string,
    lang: SupportedLang,
    currentSummary: string,
    currentTags: string[],
    history: Array<{ role: string; content: string }>,
    userText: string,
    botText: string,
  ): Promise<void> {
    try {
      const recentTurns = history.slice(-4).map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`).join('\n');
      const prompt = [
        'Update the conversation summary for a hotel voice bot.',
        'Keep it concise, factual, and in the same language as the conversation.',
        'Focus on user goals, preferences, unresolved questions, and important entities.',
        'Return ONLY valid JSON. Do not include markdown, code fences, or explanations.',
        currentSummary ? `Current summary:\n${currentSummary}` : 'Current summary: (empty)',
        currentTags.length > 0 ? `Current tags:\n${currentTags.join(', ')}` : 'Current tags: (empty)',
        recentTurns ? `Recent turns:\n${recentTurns}` : 'Recent turns: (none)',
        `New user message: ${userText}`,
        `New assistant message: ${botText}`,
        'Include a JSON array named tags if you can infer the main topics, with values only from: weather, travel, service, fx, time, date, other.',
        'Format: {"summary":"...","tags":["weather","travel"]}',
      ].join('\n\n');

      const result = await this.llm.chat(
        prompt,
        lang,
        [],
        [],
      );
      const raw = result.text?.trim() ?? '';
      const json = this._extractJsonObject(raw);
      if (json) {
        const parsed = JSON.parse(json);
        if (typeof parsed?.summary === 'string' && parsed.summary.trim()) {
          await this.session.setSummary(sessionId, parsed.summary.trim());
        }
        if (Array.isArray(parsed?.tags)) {
          await this.session.setTags(sessionId, parsed.tags.map((tag: any) => String(tag)));
        }
      } else if (raw) {
        await this.session.setSummary(sessionId, raw);
      }
    } catch (error) {
      this.logger.warn(`Session summary refresh failed: ${error.message}`);
    }
  }

  private _extractJsonObject(raw: string): string | null {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const source = fenced?.[1]?.trim() ?? raw.trim();
    const start = source.indexOf('{');
    const end = source.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    return source.slice(start, end + 1);
  }

  private async _handleDynamicFacts(
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    hotelSettings: Record<string, any>,
    hotelProfile?: { name?: string; address?: string; slug?: string },
    apiKeyScopes: string[] = [],
  ): Promise<{ text: string; ctas?: Array<{ type: 'video' | 'link' | 'booking' | 'phone' | 'map'; label?: Record<string, string>; url: string; icon?: string }> } | null> {
    const normalized = userText.toLowerCase().trim();
    const timezone = hotelSettings.timezone ?? 'Asia/Ho_Chi_Minh';
    const liveRules = await this._loadLiveRules(hotelId, hotelSettings);
    const ragPriority = this._routePriority(hotelSettings, 'rag');
    const liveApiPriority = this._routePriority(hotelSettings, 'live_api');
    const hasRoomPriceContext = this._isRoomPriceContext(normalized);
    const hasExplicitFxSignal = /(\bfx\b|\bforex\b|\bexchange\b|\bexchange rate\b|\bcurrency\b|\bty gia\b|\btỷ giá\b|\bquy doi\b|\bquy đổi\b|\bdoi tien\b|\bđổi tiền\b|\bngoai te\b|\bngoại tệ\b|\bchuyen doi tien te\b|\bchuyển đổi tiền tệ\b)/i.test(userText);

    if (hasRoomPriceContext && !hasExplicitFxSignal) {
      this.logger.debug(`Skipping dynamic facts for room-price context: ${userText.slice(0, 160)}`);
      return null;
    }

    const actionRoute = await this._matchActionRoute(userText, lang, hotelId, hotelSettings, apiKeyScopes);
    if (actionRoute && actionRoute.priority <= ragPriority && actionRoute.priority <= liveApiPriority) {
      return actionRoute.reply;
    }

    const parsedQuestion = await this.llm.parseQuestion(userText, lang).catch(() => null);
    const parsedIntents = parsedQuestion?.intents?.filter(intent => intent !== 'unknown') ?? [];
    const extractedIntents = this._extractDynamicIntents(normalized);
    const intents = this._mergeDynamicIntents(parsedIntents, extractedIntents, normalized);
    const hasTravelIntent = this._isTravelQuery(normalized);
    const maxIntents = Number(process.env.VOICE_BOT_MAX_DYNAMIC_INTENTS ?? 2);

    const filteredIntents = hasRoomPriceContext
      ? intents.filter(intent => intent !== 'fx')
      : intents;

    if (actionRoute && actionRoute.priority <= ragPriority && filteredIntents.length === 0) {
      return actionRoute.reply;
    }

    if (hasTravelIntent && filteredIntents.length === 1 && filteredIntents[0] === 'travel') {
      return null;
    }

    this.logger.debug(
      `Question parser => intents=[${filteredIntents.join(', ')}], needsClarification=${parsedQuestion?.needsClarification ?? false}, raw=${parsedQuestion?.raw?.slice(0, 180) ?? 'n/a'}`,
    );

    if (parsedQuestion?.needsClarification && filteredIntents.length > 0) {
      const firstIntent = filteredIntents[0];
      const firstReply = await this._resolveIntentReply(firstIntent, userText, lang, hotelId, hotelSettings, hotelProfile, liveRules, timezone);
      if (firstIntent === 'restaurant_menu' && firstReply) {
        return {
          text: firstReply,
          ...(firstReply.includes(this._foodOrderPrompt(lang)) && { ctas: this._foodOrderCtas() }),
        };
      }
      return {
        text: lang === 'vi'
          ? `${firstReply ? `${firstReply} ` : ''}${this._phrase(lang, 'clarify_broad')}`
          : `${firstReply ? `${firstReply} ` : ''}${this._phrase(lang, 'clarify_broad')}`,
      };
    }

    if (filteredIntents.length > maxIntents) {
      const firstReply = await this._resolveIntentReply(filteredIntents[0], userText, lang, hotelId, hotelSettings, hotelProfile, liveRules, timezone);

      return {
        text: lang === 'vi'
          ? `${firstReply ? `${firstReply} ` : ''}${this._phrase(lang, 'clarify_many')}`
          : `${firstReply ? `${firstReply} ` : ''}${this._phrase(lang, 'clarify_many')}`,
        ...(filteredIntents[0] === 'restaurant_menu' && firstReply?.includes(this._foodOrderPrompt(lang)) && { ctas: this._foodOrderCtas() }),
      };
    }

    if (filteredIntents.length > 0 && liveApiPriority >= ragPriority) {
      return actionRoute && actionRoute.priority <= ragPriority ? actionRoute.reply : null;
    }

    const parts: string[] = [];

    for (const intent of filteredIntents) {
      const reply = await this._resolveIntentReply(intent, userText, lang, hotelId, hotelSettings, hotelProfile, liveRules, timezone);
      if (reply) parts.push(reply);
    }

    if (parts.length === 0) {
      if (actionRoute && actionRoute.priority <= ragPriority) {
        return actionRoute.reply;
      }
      if (hasTravelIntent) {
        return {
          text: this._phrase(lang, 'travel_clarify'),
        };
      }
      return null;
    }

    if (hasTravelIntent) {
      parts.push(this._phrase(lang, 'travel_followup'));
    }
    const hasFoodOrderPrompt = parts.some(part => part.includes(this._foodOrderPrompt(lang)));
    return {
      text: parts.join(' '),
      ...(hasFoodOrderPrompt && { ctas: this._foodOrderCtas() }),
    };
  }

  private _extractDynamicIntents(text: string): DynamicIntent[] {
    const intents: DynamicIntent[] = [];
    if (this._isRestaurantMenuQuery(text)) intents.push('restaurant_menu');
    if (this._isTimeQuery(text)) intents.push('time');
    if (this._isDateQuery(text) && !intents.includes('date')) intents.push('date');
    if (this._isWeatherQuery(text)) intents.push('weather');
    if (this._isFxQuery(text)) intents.push('fx');
    if (this._isTravelQuery(text)) intents.push('travel');
    return intents;
  }

  private async _matchMiniAppRoute(
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    apiKeyScopes: string[],
  ): Promise<{ text: string; ctas?: Array<{ type: 'video' | 'link' | 'booking' | 'phone' | 'map'; label?: Record<string, string>; url: string; icon?: string }> } | null> {
    return (await this._matchActionRoute(userText, lang, hotelId, {}, apiKeyScopes))?.reply ?? null;
  }

  private async _matchActionRoute(
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    hotelSettings: Record<string, any>,
    apiKeyScopes: string[],
  ): Promise<{ priority: number; source: 'mini_app' | 'service'; reply: { text: string; ctas?: Array<{ type: 'video' | 'link' | 'booking' | 'phone' | 'map'; label?: Record<string, string>; url: string; icon?: string }> } } | null> {
    const routeText = this._normalizeRouteKeyword(userText);
    const [apps, services] = await Promise.all([
      this.hotels.listMiniAppCatalogs().catch(() => []),
      this.hotels.listServices(hotelId).catch(() => []),
    ]);

    const miniAppCandidates = apps
      .filter((app: any) => app.enabled !== false)
      .filter((app: any) => this._hasMiniAppGuestScopes(app.requiredScopes, app.permissions, apiKeyScopes))
      .map((app: any) => ({
        type: 'mini_app',
        app,
        priority: this._routePriority(hotelSettings, 'mini_app'),
        tiePriority: Number(app.routingPriority ?? 1),
        matched: this._matchedKeywords(routeText, app.triggerKeywords ?? []),
      }))
      .filter(candidate => candidate.matched.length > 0);

    if (miniAppCandidates.length === 0) return null;

    const serviceCandidates = services
      .filter((service: any) => service.enabled !== false)
      .map((service: any) => ({
        type: 'service',
        service,
        priority: this._routePriority(hotelSettings, 'service'),
        tiePriority: Number(service.priority ?? 100),
        matched: this._matchedKeywords(routeText, service.triggers ?? []),
      }))
      .filter(candidate => candidate.matched.length > 0);

    const candidates = [...miniAppCandidates, ...serviceCandidates]
      .sort((left, right) => left.priority - right.priority || left.tiePriority - right.tiePriority || right.matched[0].length - left.matched[0].length);

    const winner = candidates[0];
    if (!winner) return null;

    if (winner.type === 'mini_app') {
      const app = (winner as any).app;
      const label = this._pickLocalizedText(app.name, lang) || app.appKey;
      return {
        priority: winner.priority,
        source: 'mini_app',
        reply: {
          text: this._phrase(lang, 'miniapp_open_prompt', { name: label }),
          ctas: [{
            type: 'booking',
            icon: app.icon ?? '🧩',
            label: this._localizedCtaLabel(app.name, label),
            url: `miniapp://${app.appKey}`,
          }],
        },
      };
    }

    const service = (winner as any).service;
    const label = this._pickLocalizedText(service.name, lang) || service.serviceKey;
    // Dịch vụ có CTA mini-app (ví dụ Giặt là, Q37): mở thẳng mini-app thay vì form.
    if (service.cta?.type === 'mini_app' && service.cta?.appKey) {
      return {
        priority: winner.priority,
        source: 'service',
        reply: {
          text: this._phrase(lang, 'miniapp_open_prompt', { name: label }),
          ctas: [{
            type: 'booking',
            icon: service.cta.icon ?? service.icon ?? '🧩',
            label: this._localizedCtaLabel(service.name, label),
            url: `miniapp://${service.cta.appKey}`,
          }],
        },
      };
    }
    return {
      priority: winner.priority,
      source: 'service',
      reply: {
        text: this._phrase(lang, 'service_open_prompt', { name: label }),
        ctas: [{
          type: 'booking',
          icon: service.icon ?? '🧩',
          label: this._localizedCtaLabel(service.name, label),
          url: `service://${service.serviceKey}`,
        }],
      },
    };
  }

  private _routePriority(hotelSettings: Record<string, any>, source: RoutingSource): number {
    const defaults: Record<RoutingSource, number> = {
      mini_app: 1,
      service: 2,
      scenario: 3,
      live_api: 4,
      rag: 9,
    };
    const configured = hotelSettings.routingPriorities?.[source] ?? hotelSettings.routingPriority?.[source];
    const value = Number(configured ?? defaults[source]);
    return Number.isFinite(value) ? value : defaults[source];
  }

  private _matchedKeywords(normalizedText: string, keywords: string[]): string[] {
    return (keywords ?? [])
      .map(keyword => String(keyword ?? '').trim())
      .filter(Boolean)
      .filter(keyword => normalizedText.includes(this._normalizeRouteKeyword(keyword)))
      .sort((left, right) => right.length - left.length);
  }

  private _normalizeRouteKeyword(value: string): string {
    return String(value ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private _hasMiniAppGuestScopes(requiredScopes: any, permissions: any, apiKeyScopes: string[]): boolean {
    const required = Array.isArray(requiredScopes?.guest)
      ? requiredScopes.guest
      : Array.isArray(permissions?.guestScopes)
        ? permissions.guestScopes
        : [];
    if (required.length === 0) return true;
    return required.every((scope: string) => apiKeyScopes.includes(scope));
  }

  private _pickLocalizedText(value: any, lang: SupportedLang): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return String(value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '');
  }

  private _localizedCtaLabel(value: any, fallback: string): Record<string, string> {
    if (value && typeof value === 'object') return value;
    return { vi: fallback, en: fallback };
  }

  private _mergeDynamicIntents(
    parsedIntents: DynamicIntent[],
    extractedIntents: DynamicIntent[],
    normalizedText: string,
  ): DynamicIntent[] {
    const combined = [...new Set([...extractedIntents, ...parsedIntents])];
    return combined.filter(intent => this._isExplicitDynamicIntent(intent, normalizedText));
  }

  private _isExplicitDynamicIntent(
    intent: DynamicIntent,
    text: string,
  ): boolean {
    if (intent === 'restaurant_menu') return this._isRestaurantMenuQuery(text);
    if (intent === 'time') return this._isTimeQuery(text);
    if (intent === 'date') return this._isDateQuery(text);
    if (intent === 'weather') return this._isWeatherQuery(text);
    if (intent === 'fx') return this._isFxQuery(text);
    if (intent === 'travel') return this._isTravelQuery(text);
    return false;
  }

  private async _resolveIntentReply(
    intent: DynamicIntent,
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    hotelSettings: Record<string, any>,
    hotelProfile: { name?: string; address?: string; slug?: string } | undefined,
    liveRules: Array<any>,
    timezone: string,
  ): Promise<string | null> {
    if (intent === 'restaurant_menu') {
      return (await this._handleRestaurantMenuQuery(userText, lang, hotelId, hotelSettings))?.text ?? null;
    }
    if (intent === 'weather') {
      return (await this._handleWeatherQuery(userText, lang, hotelId, hotelSettings, hotelProfile, liveRules))?.text ?? null;
    }
    if (intent === 'fx') {
      return (await this._handleFxQuery(userText, lang, hotelId, hotelSettings, liveRules))?.text ?? null;
    }
    if (intent === 'time') {
      return (await this._handleDateTimeQuery('time', lang, timezone, liveRules))?.text ?? null;
    }
    if (intent === 'date') {
      return (await this._handleDateTimeQuery('date', lang, timezone, liveRules))?.text ?? null;
    }
    if (intent === 'travel') {
      return this._phrase(lang, 'travel_help');
    }
    return null;
  }

  private _formatNowByTimezone(lang: SupportedLang, timezone: string, includeTime: boolean): string {
    const now = new Date();
    const formatted = new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-US', {
      timeZone: timezone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' } : {}),
    }).format(now);

    if (lang === 'vi') {
      return includeTime
        ? `Hiện tại theo múi giờ ${timezone}, thời gian là ${formatted}.`
        : `Hôm nay là ${formatted} theo múi giờ ${timezone}.`;
    }

    return includeTime
      ? `Current time in ${timezone} is ${formatted}.`
      : `Today is ${formatted} in ${timezone}.`;
  }

  private _isRestaurantMenuQuery(text: string): boolean {
    const normalized = text.toLowerCase();
    const hasMenuWord = /(\bmenu\b|\bthuc don\b|\bthực đơn\b|\bfood menu\b|\brestaurant menu\b|\bmón hôm nay\b|\bmon hom nay\b)/i.test(normalized);
    const hasMealWord = /(\bbreakfast\b|\blunch\b|\bdinner\b|\bbrunch\b|\băn sáng\b|\ban sang\b|\bbữa sáng\b|\bbua sang\b|\băn trưa\b|\ban trua\b|\bbữa trưa\b|\bbua trua\b|\băn tối\b|\ban toi\b|\bbữa tối\b|\bbua toi\b)/i.test(normalized);
    const asksAvailability = /(\bcó gì\b|\bco gi\b|\bwhat.*have\b|\bavailable\b|\bphục vụ gì\b|\bphuc vu gi\b|\bserved\b|\bmón gì\b|\bmon gi\b)/i.test(normalized);
    const foodContext = /(\bnhà hàng\b|\bnha hang\b|\brestaurant\b|\bdining\b|\bfood\b|\bmón\b|\bmon\b|\bđồ ăn\b|\bdo an\b)/i.test(normalized);
    return hasMenuWord || hasMealWord || (foodContext && asksAvailability);
  }

  private async _handleRestaurantMenuQuery(
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    hotelSettings: Record<string, any>,
  ): Promise<{ text: string; ctas?: Array<{ type: 'video' | 'link' | 'booking' | 'phone' | 'map'; label?: Record<string, string>; url: string; icon?: string }> } | null> {
    const menus = await this.restaurant.listEnabledMenusWithEntries(hotelId).catch(err => {
      this.logger.warn(`Restaurant menu lookup failed: ${err.message}`);
      return [];
    });
    const mealPeriod = this._detectMealPeriod(userText);
    const timezone = hotelSettings.timezone ?? 'Asia/Ho_Chi_Minh';
    const matchedMenus = menus.filter(menu => this._restaurantMenuMatchesQuery(menu, mealPeriod, timezone, hotelSettings));

    if (!matchedMenus.length) {
      return {
        text: lang === 'vi'
          ? 'Hiện mình chưa thấy dữ liệu menu phù hợp trong hệ thống nhà hàng, nên không muốn trả lời theo thông tin cũ.'
          : 'I cannot find a matching live restaurant menu right now, so I do not want to answer from outdated information.',
      };
    }

    return { text: this._formatRestaurantMenuReply(matchedMenus, mealPeriod, lang), ctas: this._foodOrderCtas() };
  }

  private _detectMealPeriod(text: string): 'breakfast' | 'lunch' | 'dinner' | 'all' {
    if (/(\bbreakfast\b|\bbrunch\b|\băn sáng\b|\ban sang\b|\bbữa sáng\b|\bbua sang\b|\bsáng\b|\bsang\b)/i.test(text)) return 'breakfast';
    if (/(\blunch\b|\băn trưa\b|\ban trua\b|\bbữa trưa\b|\bbua trua\b|\btrưa\b|\btrua\b)/i.test(text)) return 'lunch';
    if (/(\bdinner\b|\băn tối\b|\ban toi\b|\bbữa tối\b|\bbua toi\b|\btối\b|\btoi\b)/i.test(text)) return 'dinner';
    return 'all';
  }

  private _restaurantMenuMatchesQuery(
    menu: any,
    mealPeriod: 'breakfast' | 'lunch' | 'dinner' | 'all',
    timezone: string,
    hotelSettings: Record<string, any>,
  ): boolean {
    if (menu.enabled === false) return false;
    if (!this._menuMatchesToday(menu, timezone)) return false;
    if (mealPeriod === 'all') return true;

    const windows = this._menuWindows(menu);
    if (!windows.length) return true;
    const period = this._mealPeriodWindow(mealPeriod, hotelSettings);
    if (windows.some(window => this._timeWindowsOverlap(window, period))) return true;

    const text = `${menu.key ?? ''} ${this._pickLocalizedText(menu.name, 'vi')} ${this._pickLocalizedText(menu.name, 'en')}`.toLowerCase();
    return this._mealPeriodKeywords(mealPeriod).some(keyword => text.includes(keyword));
  }

  private _menuMatchesToday(menu: any, timezone: string): boolean {
    const days = Array.isArray(menu.schedule?.days) ? menu.schedule.days : [];
    if (!days.length) return true;
    const today = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(new Date()).toLowerCase();
    const dayMap: Record<string, string> = { sun: 'sun', mon: 'mon', tue: 'tue', wed: 'wed', thu: 'thu', fri: 'fri', sat: 'sat' };
    return days.map((day: string) => String(day).slice(0, 3).toLowerCase()).includes(dayMap[today] ?? today);
  }

  private _menuWindows(menu: any): Array<{ from: number; to: number }> {
    const scheduleWindows = Array.isArray(menu.schedule?.timeWindows) ? menu.schedule.timeWindows : [];
    const parsed = scheduleWindows
      .map((window: any) => ({ from: this._timeTextToMinutes(window?.from), to: this._timeTextToMinutes(window?.to) }))
      .filter((window: any) => window.from !== null && window.to !== null) as Array<{ from: number; to: number }>;
    if (parsed.length) return parsed;

    const serviceWindow = String(menu.serviceWindow ?? '');
    const match = serviceWindow.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
    if (!match) return [];
    const from = this._timeTextToMinutes(match[1]);
    const to = this._timeTextToMinutes(match[2]);
    return from === null || to === null ? [] : [{ from, to }];
  }

  private _mealPeriodWindow(mealPeriod: 'breakfast' | 'lunch' | 'dinner', hotelSettings: Record<string, any>) {
    const configured = hotelSettings.restaurantMealPeriods?.[mealPeriod] ?? hotelSettings.mealPeriods?.[mealPeriod];
    const from = this._timeTextToMinutes(configured?.from) ?? ({ breakfast: 300, lunch: 630, dinner: 1050 }[mealPeriod]);
    const to = this._timeTextToMinutes(configured?.to) ?? ({ breakfast: 630, lunch: 870, dinner: 1320 }[mealPeriod]);
    return { from, to };
  }

  private _mealPeriodKeywords(mealPeriod: 'breakfast' | 'lunch' | 'dinner') {
    return {
      breakfast: ['breakfast', 'sang', 'sáng', 'morning'],
      lunch: ['lunch', 'trua', 'trưa', 'noon'],
      dinner: ['dinner', 'toi', 'tối', 'evening'],
    }[mealPeriod];
  }

  private _timeWindowsOverlap(a: { from: number; to: number }, b: { from: number; to: number }) {
    const expand = (window: { from: number; to: number }) => window.from <= window.to
      ? [window]
      : [{ from: window.from, to: 24 * 60 }, { from: 0, to: window.to }];
    return expand(a).some(left => expand(b).some(right => left.from < right.to && right.from < left.to));
  }

  private _timeTextToMinutes(value: string | undefined): number | null {
    if (!value) return null;
    const match = String(value).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }

  private _formatRestaurantMenuReply(menus: any[], mealPeriod: 'breakfast' | 'lunch' | 'dinner' | 'all', lang: SupportedLang) {
    const title = lang === 'vi'
      ? mealPeriod === 'all' ? 'Hôm nay nhà hàng đang có các món:' : `Các món ${this._mealPeriodLabel(mealPeriod, lang)} hiện có:`
      : mealPeriod === 'all' ? 'Today’s available dishes are:' : `Available ${this._mealPeriodLabel(mealPeriod, lang)} dishes are:`;
    const seen = new Set<string>();
    const dishLines = menus.flatMap(menu => {
      const menuName = this._pickLocalizedText(menu.name, lang) || menu.key;
      const windowText = this._menuWindowLabel(menu);
      return (menu.entries ?? [])
        .filter((entry: any) => entry.enabled !== false && entry.item?.enabled !== false && entry.item?.available !== false)
        .map((entry: any) => {
          const itemName = this._pickLocalizedText(entry.item?.name, lang) || entry.item?.sku || entry.itemId;
          const itemKey = String(entry.item?.id ?? entry.itemId ?? itemName);
          if (seen.has(itemKey)) return '';
          seen.add(itemKey);
          const price = Number(entry.priceOverride ?? entry.item?.price ?? 0);
          const priceText = price > 0 ? ` - ${price.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')} ${entry.item?.currency ?? 'VND'}` : '';
          const sourceText = menuName ? ` (${menuName}${windowText ? ` ${windowText}` : ''})` : '';
          return `- ${itemName}${priceText}${sourceText}`;
        })
        .filter(Boolean);
    });
    const lines = dishLines.slice(0, 12);
    if (!lines.length) {
      return lang === 'vi'
        ? 'Hiện menu hôm nay đã có trong hệ thống nhưng chưa có món nào đang bật hiển thị.'
        : 'Today’s menu exists in the system, but no visible dishes are currently enabled.';
    }
    const tail = dishLines.length > 12
      ? (lang === 'vi' ? `\nCòn ${dishLines.length - 12} món khác trong hệ thống.` : `\nThere are ${dishLines.length - 12} more dishes.`)
      : '';
    return `${title}\n${lines.join('\n')}${tail}\n\n${this._foodOrderPrompt(lang)}`;
  }

  private _foodOrderPrompt(lang: SupportedLang) {
    if (lang === 'en') return 'Would you like to open Food Order to view and order directly?';
    if (lang === 'zh') return '您想打开点餐页面直接查看并下单吗？';
    if (lang === 'ja') return 'フードオーダーを開いて、直接確認・注文しますか？';
    if (lang === 'ko') return '푸드 오더를 열어 직접 보고 주문하시겠어요?';
    return 'Bạn có muốn mở dịch vụ đặt món để xem và đặt trực tiếp không?';
  }

  private _foodOrderCtas() {
    return [{
      type: 'booking' as const,
      label: {
        vi: 'Có, mở đặt món',
        en: 'Yes, open food order',
        zh: '是，打开点餐',
        ja: 'はい、注文を開く',
        ko: '네, 음식 주문 열기',
      },
      url: 'food-order://open',
      icon: '🍽️',
    }];
  }

  private _mealPeriodLabel(mealPeriod: 'breakfast' | 'lunch' | 'dinner' | 'all', lang: SupportedLang) {
    const labels = {
      vi: { breakfast: 'buổi sáng', lunch: 'buổi trưa', dinner: 'buổi tối', all: 'hôm nay' },
      en: { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner', all: 'today' },
    };
    return (labels[lang === 'vi' ? 'vi' : 'en'] as any)[mealPeriod];
  }

  private _menuWindowLabel(menu: any) {
    const windows = this._menuWindows(menu);
    if (windows.length) {
      return windows.map(window => `${this._minutesToTimeText(window.from)}-${this._minutesToTimeText(window.to)}`).join(', ');
    }
    return menu.serviceWindow ?? '';
  }

  private _minutesToTimeText(value: number) {
    const normalized = ((value % (24 * 60)) + (24 * 60)) % (24 * 60);
    const hour = Math.floor(normalized / 60).toString().padStart(2, '0');
    const minute = (normalized % 60).toString().padStart(2, '0');
    return `${hour}:${minute}`;
  }

  private _isTimeQuery(text: string): boolean {
    if (this._isHotelEventTimeQuery(text)) return false;

    return /(\bwhat time is it\b|\bcurrent time\b|\btime now\b|\bwhat is the time now\b|\bclock now\b|\bmấy giờ rồi\b|\bmay gio roi\b|\bgiờ hiện tại\b|\bgiờ bây giờ\b|\bbây giờ mấy giờ\b|\bthời gian hiện tại\b)/i.test(text);
  }

  private _isHotelEventTimeQuery(text: string): boolean {
    const hasTimeQuestion = /(\bwhat time\b|\bwhen\b|\btime\b|\bhour\b|\bmấy giờ\b|\bmay gio\b|\bkhi nào\b|\blúc nào\b|\bgiờ\b)/i.test(text);
    if (!hasTimeQuestion) return false;

    return /(\bcheck[\s-]?in\b|\bcheck[\s-]?out\b|\bbreakfast\b|\blunch\b|\bdinner\b|\brestaurant\b|\bdining\b|\bbar\b|\bspa\b|\bpool\b|\bgym\b|\bshuttle\b|\bairport\b|\btour\b|\btrip\b|\bopen\b|\bclose\b|\bstarts?\b|\bends?\b|\bavailable\b|\bnhận phòng\b|\bnhan phong\b|\btrả phòng\b|\btra phong\b|\băn sáng\b|\ban sang\b|\bbữa sáng\b|\bbua sang\b|\bnhà hàng\b|\bnha hang\b|\bhồ bơi\b|\bho boi\b|\bxe đưa đón\b|\bxe dua don\b|\bsân bay\b|\bsan bay\b|\bdu lịch\b|\bdu lich\b|\bmở cửa\b|\bmo cua\b|\bđóng cửa\b|\bdong cua\b|\bbắt đầu\b|\bbat dau\b|\bkết thúc\b|\bket thuc\b)/i.test(text);
  }

  private _isDateQuery(text: string): boolean {
    const explicitDatePatterns = /(\bdate\b|\bwhat day\b|\bwhich day\b|\bday of week\b|\bhôm nay là ngày\b|\bngày hôm nay\b|\bngày mai\b|\bngày kia\b|\bthứ mấy\b|\btháng mấy\b|\bnăm nay\b|\btháng này\b|\bweek day\b|\btoday is\b|\bwhat date\b|\bcurrent date\b)/i;
    if (!explicitDatePatterns.test(text)) return false;

    const isFoodMenuContext = /(\bmenu\b|\bnhà hàng\b|\brestaurant\b|\bfood\b|\bmón\b|\băn\b|\bdining\b)/i.test(text);
    if (isFoodMenuContext && !/(\bngày mai\b|\bngày kia\b|\bthứ mấy\b|\bdate\b|\btoday is\b|\bwhat date\b|\bcurrent date\b)/i.test(text)) {
      return false;
    }

    return true;
  }

  private _isWeatherQuery(text: string): boolean {
    return /(\bweather\b|\bforecast\b|\btemperature\b|\bthoi tiet\b|\bdu bao\b|\bnhiet do\b|\bthời tiết\b|\bdự báo\b|\bnhiệt độ\b)/i.test(text);
  }

  private _isFxQuery(text: string): boolean {
    const lower = text.toLowerCase();
    const hasExchangeSignal = /(\bfx\b|\bforex\b|\bexchange\b|\bexchange rate\b|\bcurrency\b|\bty gia\b|\btỷ giá\b|\bquy doi\b|\bquy đổi\b|\bdoi tien\b|\bđổi tiền\b|\bngoai te\b|\bngoại tệ\b|\bty giá\b|\bchuyen doi tien te\b|\bchuyển đổi tiền tệ\b)/i.test(text);
    const currencyCount = (lower.match(/\b(usd|vnd|thb|sgd|jpy|eur|krw|cny|aud|gbp|cad)\b/gi) ?? []).length;
    const hasRoomPriceContext = /(\bphong\b|\broom\b|\bdich vu phong\b|\bdịch vụ phòng\b|\bgia phong\b|\bgiá phòng\b|\bgia dich vu\b|\bgiá dịch vụ\b|\bgia\b|\bgiá\b)/i.test(text);
    const hasExplicitCurrencyAmount = /(\d+(?:[.,]\d+)?\s?(usd|vnd|thb|sgd|jpy|eur|krw|cny|aud|gbp|cad)|\b(usd|vnd|thb|sgd|jpy|eur|krw|cny|aud|gbp|cad)\b\s?\d+(?:[.,]\d+)?)/i.test(text);

    if (hasRoomPriceContext && !hasExchangeSignal && !hasExplicitCurrencyAmount && currencyCount < 2) return false;
    return hasExchangeSignal || hasExplicitCurrencyAmount || currencyCount >= 2;
  }

  private _isTravelQuery(text: string): boolean {
    return /(\btravel\b|\btour\b|\btrip\b|\bdu lich\b|\bdu lịch\b|\bdi choi\b|\bdi chơi\b|\btham quan\b|\bitsinerary\b)/i.test(text);
  }

  private _isRoomPriceContext(text: string): boolean {
    return /(\bgia phong\b|\bgiá phòng\b|\bdich vu phong\b|\bdịch vụ phòng\b|\bphong\b|\broom\b|\bgia dich vu\b|\bgiá dịch vụ\b|\bgia\b|\bgiá\b)/i.test(text);
  }

  private async _handleWeatherQuery(
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    hotelSettings: Record<string, any>,
    hotelProfile?: { name?: string; address?: string; slug?: string },
    liveRules?: Array<any>,
  ): Promise<{ text: string } | null> {
    const rules = this._resolveLiveRules(liveRules ?? [], 'weather');
    const fallbackMessage = lang === 'vi'
      ? this._phrase(lang, 'weather_fallback')
      : this._phrase(lang, 'weather_fallback');
    const wantsTomorrow = /(\bmai\b|\btomorrow\b|\bngay mai\b|\bngày mai\b)/i.test(userText);
    const wantsDayAfterTomorrow = /(\bngay kia\b|\bngày kia\b|\bday after tomorrow\b)/i.test(userText);
    const wantsToday = !wantsTomorrow && !wantsDayAfterTomorrow && /(\bhom nay\b|\bhôm nay\b|\btoday\b|\bnow\b|\bcurrent\b)/i.test(userText);

    const context = {
      hotelSettings,
      hotelProfile,
      lang,
      locationHint:
        hotelSettings.weatherLocation ??
        hotelSettings.city ??
        this._guessCityFromAddress(hotelProfile?.address) ??
        hotelProfile?.name ??
        hotelProfile?.slug ??
        'Ho Chi Minh City',
      latitude: this._parseCoord(hotelSettings.weatherLat ?? hotelSettings.latitude),
      longitude: this._parseCoord(hotelSettings.weatherLng ?? hotelSettings.longitude),
    };

    const pieces: string[] = [];

    if (wantsToday) {
      const todayText = await this._runLiveRules(rules.length > 0 ? rules : [
        { id: 'weather-live-today', name: 'Weather Live Today', kind: 'weather', enabled: true, priority: 1, source: 'live_api', provider: 'open-meteo' },
        { id: 'weather-config-today', name: 'Weather Config Today', kind: 'weather', enabled: true, priority: 2, source: 'hotel_config' },
        { id: 'weather-fixed-today', name: 'Weather Fixed Today', kind: 'weather', enabled: true, priority: 3, source: 'fixed', defaultValue: hotelSettings.weatherSummary ?? hotelSettings.weatherNote, noDataMessage: fallbackMessage },
      ], context);
      if (todayText) pieces.push(todayText);
    }

    if (wantsTomorrow) {
      const tomorrowText = await this._runLiveRules(rules.length > 0 ? rules : [
        { id: 'weather-live-tomorrow', name: 'Weather Live Tomorrow', kind: 'weather_tomorrow', enabled: true, priority: 1, source: 'live_api', provider: 'open-meteo' },
        { id: 'weather-config-tomorrow', name: 'Weather Config Tomorrow', kind: 'weather_tomorrow', enabled: true, priority: 2, source: 'hotel_config' },
        { id: 'weather-fixed-tomorrow', name: 'Weather Fixed Tomorrow', kind: 'weather_tomorrow', enabled: true, priority: 3, source: 'fixed', defaultValue: hotelSettings.weatherSummary ?? hotelSettings.weatherNote, noDataMessage: fallbackMessage },
      ], context);
      if (tomorrowText) pieces.push(tomorrowText);
    }

    if (wantsDayAfterTomorrow) {
      const dayAfterTomorrowText = await this._runLiveRules(rules.length > 0 ? rules : [
        { id: 'weather-live-day-after-tomorrow', name: 'Weather Live Day After Tomorrow', kind: 'weather_tomorrow', enabled: true, priority: 1, source: 'live_api', provider: 'open-meteo' },
        { id: 'weather-config-day-after-tomorrow', name: 'Weather Config Day After Tomorrow', kind: 'weather_tomorrow', enabled: true, priority: 2, source: 'hotel_config' },
        { id: 'weather-fixed-day-after-tomorrow', name: 'Weather Fixed Day After Tomorrow', kind: 'weather_tomorrow', enabled: true, priority: 3, source: 'fixed', defaultValue: hotelSettings.weatherSummary ?? hotelSettings.weatherNote, noDataMessage: fallbackMessage },
      ], context);
      if (dayAfterTomorrowText) pieces.push(dayAfterTomorrowText);
    }

    const seen = new Set<string>();
    const cleanedPieces = pieces
      .map(piece => piece.trim())
      .filter(piece => piece !== '' && !/unavailable|mixed conditions/i.test(piece))
      .filter(piece => {
        const normalized = piece
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .replace(/[^\p{L}\p{N}\s°%.-]/gu, '')
          .trim();
        if (seen.has(normalized)) return false;
        seen.add(normalized);
        return true;
      });
    if (cleanedPieces.length > 0) return { text: cleanedPieces.join(' ') };
    return { text: fallbackMessage };
  }

  private async _handleFxQuery(
    userText: string,
    lang: SupportedLang,
    hotelId: string,
    hotelSettings: Record<string, any>,
    liveRules?: Array<any>,
  ): Promise<{ text: string } | null> {
    const normalized = userText.toUpperCase();
    const defaultBase = 'VND';
    const parsed = this._parseFxQuery(normalized);
    const base = parsed.base ?? defaultBase;
    const quote = parsed.quote ?? defaultBase;

    if (base === quote) {
      return {
        text: lang === 'vi'
          ? `1 ${base} bằng 1 ${quote}.`
          : `1 ${base} equals 1 ${quote}.`,
      };
    }

    const rules = this._resolveLiveRules(liveRules ?? [], 'fx_rate');
    const fallbackMessage = lang === 'vi'
      ? this._phrase(lang, 'fx_fallback', { base, quote })
      : this._phrase(lang, 'fx_fallback', { base, quote });
    const context = { hotelSettings, lang, base, quote, amount: parsed.amount };
    const result = await this._runLiveRules(rules.length > 0 ? rules : [
      { id: 'fx-live', name: 'FX Live', kind: 'fx_rate', enabled: true, priority: 1, source: 'live_api', provider: 'open-er-api' },
      { id: 'fx-config', name: 'FX Config', kind: 'fx_rate', enabled: true, priority: 2, source: 'hotel_config' },
      { id: 'fx-fixed', name: 'FX Fixed', kind: 'fx_rate', enabled: true, priority: 3, source: 'fixed', defaultValue: this._getFxConfigRate(hotelSettings, base, quote)?.toString(), noDataMessage: fallbackMessage },
    ], context);

    if (!result) return { text: fallbackMessage };
    const rate = Number.parseFloat(result);
    if (!Number.isFinite(rate)) return { text: fallbackMessage };
    return this._formatFxReply(lang, parsed.amount, base, quote, rate, 'registry');
  }

  private async _handleDateTimeQuery(
    intent: 'time' | 'date',
    lang: SupportedLang,
    timezone: string,
    liveRules?: Array<any>,
  ): Promise<{ text: string } | null> {
    const rules = this._resolveLiveRules(liveRules ?? [], intent);
    const fallbackText = this._formatNowByTimezone(lang, timezone, intent === 'time');
    const result = await this._runLiveRules(rules.length > 0 ? rules : [
      {
        id: intent === 'time' ? 'time-live' : 'date-live',
        name: intent === 'time' ? 'Time Live' : 'Date Live',
        kind: intent,
        enabled: true,
        priority: 1,
        source: 'live_api',
        provider: 'system',
      },
      {
        id: intent === 'time' ? 'time-fixed' : 'date-fixed',
        name: intent === 'time' ? 'Time Fixed' : 'Date Fixed',
        kind: intent,
        enabled: true,
        priority: 2,
        source: 'fixed',
        defaultValue: fallbackText,
        noDataMessage: fallbackText,
      },
    ], { lang, timezone });

    return { text: result || fallbackText };
  }

  private _parseFxQuery(text: string): { amount: number; base: string | null; quote: string | null } {
    const amountMatch = text.match(/(\d+(?:[.,]\d+)?)/);
    const amount = amountMatch ? Number.parseFloat(amountMatch[1].replace(',', '.')) : 1;

    const codes = ['USD', 'VND', 'THB', 'SGD', 'JPY', 'EUR', 'KRW', 'CNY', 'AUD', 'GBP', 'CAD'];
    const found = codes.filter(code => new RegExp(`\\b${code}\\b`, 'i').test(text));

    let base: string | null = null;
    let quote: string | null = null;

    const toMatch = text.match(/\bTO\b|\bSANG\b|\bSÁNG\b|\b->\b|→/i);
    if (found.length >= 2) {
      if (toMatch) {
        const left = text.slice(0, toMatch.index).match(/\b(USD|VND|THB|SGD|JPY|EUR|KRW|CNY|AUD|GBP|CAD)\b/i);
        const right = text.slice((toMatch.index ?? 0) + 1).match(/\b(USD|VND|THB|SGD|JPY|EUR|KRW|CNY|AUD|GBP|CAD)\b/i);
        base = left?.[1]?.toUpperCase() ?? found[0];
        quote = right?.[1]?.toUpperCase() ?? found[1];
      } else {
        base = found[0];
        quote = found[1];
      }
    } else if (found.length === 1) {
      const single = found[0];
      if (single === 'VND') {
        const other = this._detectOtherCurrency(text);
        if (!other) return { amount, base: null, quote: null };
        base = 'VND';
        quote = other;
      } else {
        const other = this._detectOtherCurrency(text);
        if (!other) {
          if (/(\bto\b|\bsang\b|\b->\b|→)/i.test(text)) {
            base = single;
            quote = 'VND';
          } else {
            return { amount, base: null, quote: null };
          }
        } else {
          base = single;
          quote = other === single ? null : other;
        }
      }
    } else if (/đổi tiền|quy đổi|exchange|convert/i.test(text)) {
      base = this._detectOtherCurrency(text) ?? 'USD';
      quote = 'VND';
    }

    return { amount, base, quote };
  }

  private _detectOtherCurrency(text: string): string | null {
    const codes = ['USD', 'VND', 'THB', 'SGD', 'JPY', 'EUR', 'KRW', 'CNY', 'AUD', 'GBP', 'CAD'];
    for (const code of codes) {
      if (new RegExp(`\\b${code}\\b`, 'i').test(text)) return code;
    }
    return null;
  }

  private _getFixedRate(
    overrideRates: Record<string, number> | undefined,
    base: string,
    quote: string,
  ): { rate: number } | null {
    if (!overrideRates) return null;
    const direct = overrideRates[`${base}_${quote}`] ?? overrideRates[`${base}/${quote}`];
    const reverse = overrideRates[`${quote}_${base}`] ?? overrideRates[`${quote}/${base}`];
    if (typeof direct === 'number' && Number.isFinite(direct)) return { rate: direct };
    if (typeof reverse === 'number' && Number.isFinite(reverse) && reverse !== 0) return { rate: 1 / reverse };
    return null;
  }

  private async _loadLiveRules(hotelId: string, hotelSettings: Record<string, any>): Promise<Array<any>> {
    const rules = await this.hotels.listLiveApis(hotelId).catch(() => []);
    if (Array.isArray(rules) && rules.length > 0) return rules;
    return Array.isArray(hotelSettings.liveApis) ? hotelSettings.liveApis : [];
  }

  private _resolveLiveRules(rules: Array<any>, kind: string): Array<any> {
    return rules
      .filter((rule: any) => rule && rule.enabled !== false && rule.kind === kind)
      .sort((a: any, b: any) => (a.priority ?? 0) - (b.priority ?? 0));
  }

  private async _runLiveRules(rules: Array<any>, context: any): Promise<string | null> {
    for (const rule of rules) {
      const result = await this._runLiveRule(rule, context);
      if (result !== null && result !== undefined && String(result).trim() !== '') {
        return String(result);
      }
      if (rule.defaultValue !== undefined && rule.defaultValue !== null && String(rule.defaultValue).trim() !== '') {
        return String(rule.defaultValue);
      }
      const noDataMessage = this._pickLocalizedText(rule.noDataMessage, context.lang);
      if (noDataMessage.trim() !== '') {
        return noDataMessage;
      }
    }
    return null;
  }

  private async _runLiveRule(rule: any, context: any): Promise<string | number | null> {
    if (rule.source === 'fixed') return rule.defaultValue ?? null;
    if (rule.source === 'hotel_config') {
      if (rule.kind === 'time') {
        return this._formatNowByTimezone(context.lang, context.timezone ?? 'Asia/Ho_Chi_Minh', true);
      }
      if (rule.kind === 'date') {
        return this._formatNowByTimezone(context.lang, context.timezone ?? 'Asia/Ho_Chi_Minh', false);
      }
      if (rule.kind === 'weather') {
        return context.hotelSettings.weatherSummary ?? context.hotelSettings.weatherNote ?? null;
      }
      if (rule.kind === 'weather_tomorrow') {
        return null;
      }
      if (rule.kind === 'fx_rate') {
        const rate = this._getFxConfigRate(context.hotelSettings, context.base, context.quote);
        return rate ?? null;
      }
      return null;
    }
    if (rule.source === 'live_api') {
      if (rule.kind === 'time') {
        return this._formatNowByTimezone(context.lang, context.timezone ?? 'Asia/Ho_Chi_Minh', true);
      }
      if (rule.kind === 'date') {
        return this._formatNowByTimezone(context.lang, context.timezone ?? 'Asia/Ho_Chi_Minh', false);
      }
      if (rule.kind === 'weather') {
        const weather = await this._fetchOpenMeteoWeather({
          locationHint: context.locationHint,
          latitude: context.latitude,
          longitude: context.longitude,
        });
        if (!weather) return null;
        return context.lang === 'vi'
          ? `Thời tiết hiện tại tại ${weather.locationName} là ${this._localizeWeatherSummary(weather.summary, 'vi')}, nhiệt độ ${weather.temperature}°C, cảm giác như ${weather.feelsLike}°C, độ ẩm ${weather.humidity}%, gió ${weather.windSpeed} km/h.`
          : `Current weather in ${weather.locationName}: ${weather.summary}, ${weather.temperature}°C, feels like ${weather.feelsLike}°C, humidity ${weather.humidity}%, wind ${weather.windSpeed} km/h.`;
      }
      if (rule.kind === 'weather_tomorrow') {
        const weather = await this._fetchOpenMeteoTomorrowWeather({
          locationHint: context.locationHint,
          latitude: context.latitude,
          longitude: context.longitude,
        });
        if (!weather) return null;
        return context.lang === 'vi'
          ? `Thời tiết ngày mai tại ${weather.locationName} dự kiến ${this._localizeWeatherSummary(weather.summary, 'vi')}, nhiệt độ ${weather.temperatureMin}–${weather.temperatureMax}°C, gió ${weather.windSpeed} km/h.`
          : `Tomorrow's weather in ${weather.locationName}: ${weather.summary}, ${weather.temperatureMin}–${weather.temperatureMax}°C, wind ${weather.windSpeed} km/h.`;
      }
      if (rule.kind === 'fx_rate') {
        const provider = String(rule.provider ?? 'open-er-api');
        const rate = provider === 'frankfurter'
          ? await this._fetchFrankfurterRate(context.base, context.quote)
          : await this._fetchOpenErRate(context.base, context.quote);
        return rate?.rate ?? null;
      }
    }
    return null;
  }

  private _getFxConfigRate(hotelSettings: Record<string, any>, base: string, quote: string): number | null {
    const overrideRates = hotelSettings.fxRates ?? hotelSettings.exchangeRates;
    const fixedRate = this._getFixedRate(overrideRates, base, quote);
    return fixedRate?.rate ?? null;
  }

  private async _fetchExchangeRate(base: string, quote: string): Promise<null | { rate: number; source: string }> {
    const openEr = await this._fetchOpenErRate(base, quote);
    if (openEr) return openEr;

    const frankfurter = await this._fetchFrankfurterRate(base, quote);
    if (frankfurter) return frankfurter;

    return null;
  }

  private async _fetchFrankfurterRate(base: string, quote: string): Promise<null | { rate: number; source: string }> {
    const url = new URL(`https://api.frankfurter.app/latest`);
    url.searchParams.set('from', base);
    url.searchParams.set('to', quote);
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json() as any;
    const rate = data?.rates?.[quote];
    if (typeof rate !== 'number') return null;
    return { rate, source: 'Frankfurter' };
  }

  private async _fetchOpenErRate(base: string, quote: string): Promise<null | { rate: number; source: string }> {
    const url = new URL(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`);
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = await res.json() as any;
    const rate = data?.rates?.[quote];
    if (typeof rate !== 'number') return null;
    return { rate, source: 'OpenERAPI' };
  }

  private _formatFxReply(lang: SupportedLang, amount: number, base: string, quote: string, rate: number, source: string): { text: string } {
    const converted = amount * rate;
    const amountText = this._formatNumber(amount, base);
    const convertedText = this._formatNumber(converted, quote);
    return {
      text: lang === 'vi'
        ? `${amountText} ${base} ≈ ${convertedText} ${quote} (nguồn: ${source}).`
        : `${amountText} ${base} ≈ ${convertedText} ${quote} (source: ${source}).`,
    };
  }

  private _formatNumber(value: number, currency: string): string {
    const fractionDigits = currency === 'VND' ? 0 : 2;
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: fractionDigits, minimumFractionDigits: fractionDigits }).format(value);
  }

  private _getConfigBlocks(hotelSettings: Record<string, any>): Array<{ name: string; items: Array<{ key: string; value: string }> }> {
    const blocks = hotelSettings.customConfigBlocks;
    if (!Array.isArray(blocks)) return [];
    return blocks
      .map((block: any) => ({
        name: String(block?.name ?? '').trim(),
        items: Array.isArray(block?.items)
          ? block.items.map((item: any) => ({ key: String(item?.key ?? '').trim(), value: String(item?.value ?? '') })).filter(item => item.key)
          : [],
      }))
      .filter(block => block.name);
  }

  private _getConfigBlock(
    hotelSettings: Record<string, any>,
    name: string,
  ): Record<string, string> | null {
    const blocks = this._getConfigBlocks(hotelSettings);
    const target = blocks.find(block => block.name.toLowerCase() === name.toLowerCase());
    if (!target) return null;
    return target.items.reduce<Record<string, string>>((acc, item) => {
      acc[item.key] = item.value;
      return acc;
    }, {});
  }

  private async _fetchOpenMeteoWeather(input: {
    locationHint: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<null | {
    locationName: string;
    temperature: number;
    feelsLike: number;
    humidity: number;
    windSpeed: number;
    summary: string;
  }> {
    let latitude = input.latitude;
    let longitude = input.longitude;
    let locationName = input.locationHint;

    if (latitude === null || longitude === null || Number.isNaN(latitude) || Number.isNaN(longitude)) {
      const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
      geoUrl.searchParams.set('name', input.locationHint);
      geoUrl.searchParams.set('count', '1');
      geoUrl.searchParams.set('language', 'en');
      geoUrl.searchParams.set('format', 'json');

      const geoRes = await fetch(geoUrl.toString(), { signal: AbortSignal.timeout(5000) });
      if (!geoRes.ok) return null;
      const geo = await geoRes.json() as any;
      const place = geo?.results?.[0];
      if (!place) return null;
      latitude = place.latitude;
      longitude = place.longitude;
      locationName = [place.name, place.admin1, place.country].filter(Boolean).join(', ') || locationName;
    }

    const weatherUrl = new URL('https://api.open-meteo.com/v1/forecast');
    weatherUrl.searchParams.set('latitude', String(latitude));
    weatherUrl.searchParams.set('longitude', String(longitude));
    weatherUrl.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code');
    weatherUrl.searchParams.set('timezone', 'auto');

    const weatherRes = await fetch(weatherUrl.toString(), { signal: AbortSignal.timeout(5000) });
    if (!weatherRes.ok) return null;
    const weather = await weatherRes.json() as any;
    const current = weather?.current;
    if (!current) return null;

    return {
      locationName,
      temperature: Math.round(current.temperature_2m),
      feelsLike: Math.round(current.apparent_temperature ?? current.temperature_2m),
      humidity: Math.round(current.relative_humidity_2m ?? 0),
      windSpeed: Math.round(current.wind_speed_10m ?? 0),
      summary: this._mapWeatherCode(current.weather_code),
    };
  }

  private async _fetchOpenMeteoTomorrowWeather(input: {
    locationHint: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<null | {
    locationName: string;
    temperatureMin: number;
    temperatureMax: number;
    windSpeed: number;
    summary: string;
  }> {
    let latitude = input.latitude;
    let longitude = input.longitude;
    let locationName = input.locationHint;

    if (latitude === null || longitude === null || Number.isNaN(latitude) || Number.isNaN(longitude)) {
      const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
      geoUrl.searchParams.set('name', input.locationHint);
      geoUrl.searchParams.set('count', '1');
      geoUrl.searchParams.set('language', 'en');
      geoUrl.searchParams.set('format', 'json');

      const geoRes = await fetch(geoUrl.toString(), { signal: AbortSignal.timeout(5000) });
      if (!geoRes.ok) return null;
      const geo = await geoRes.json() as any;
      const place = geo?.results?.[0];
      if (!place) return null;
      latitude = place.latitude;
      longitude = place.longitude;
      locationName = [place.name, place.admin1, place.country].filter(Boolean).join(', ') || locationName;
    }

    const weatherUrl = new URL('https://api.open-meteo.com/v1/forecast');
    weatherUrl.searchParams.set('latitude', String(latitude));
    weatherUrl.searchParams.set('longitude', String(longitude));
    weatherUrl.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,weather_code,wind_speed_10m_max');
    weatherUrl.searchParams.set('forecast_days', '2');
    weatherUrl.searchParams.set('timezone', 'auto');

    const weatherRes = await fetch(weatherUrl.toString(), { signal: AbortSignal.timeout(5000) });
    if (!weatherRes.ok) return null;
    const weather = await weatherRes.json() as any;
    const daily = weather?.daily;
    if (!daily) return null;

    return {
      locationName,
      temperatureMin: Math.round(Number(daily.temperature_2m_min?.[1] ?? NaN)),
      temperatureMax: Math.round(Number(daily.temperature_2m_max?.[1] ?? NaN)),
      windSpeed: Math.round(Number(daily.wind_speed_10m_max?.[1] ?? 0)),
      summary: this._mapWeatherCode(Number(daily.weather_code?.[1] ?? -1)),
    };
  }

  private _mapWeatherCode(code: number): string {
    const map: Record<number, string> = {
      0: 'trời quang',
      1: 'trời quang nhẹ',
      2: 'ít mây',
      3: 'nhiều mây',
      45: 'sương mù',
      48: 'sương mù băng',
      51: 'mưa phùn nhẹ',
      53: 'mưa phùn vừa',
      55: 'mưa phùn dày',
      61: 'mưa nhẹ',
      63: 'mưa vừa',
      65: 'mưa to',
      71: 'tuyết nhẹ',
      73: 'tuyết vừa',
      75: 'tuyết dày',
      80: 'mưa rào',
      81: 'mưa rào',
      82: 'mưa rào mạnh',
      95: 'dông',
    };
    return map[code] ?? 'thời tiết thay đổi';
  }

  private _localizeWeatherSummary(summary: string, lang: SupportedLang): string {
    if (lang !== 'vi') return summary;
    const map: Array<[RegExp, string]> = [
      [/\bovercast\b/gi, 'nhiều mây'],
      [/\bclear sky\b/gi, 'trời quang'],
      [/\bmainly clear\b/gi, 'trời quang nhẹ'],
      [/\bpartly cloudy\b/gi, 'ít mây'],
      [/\bmixed conditions\b/gi, 'thời tiết thay đổi'],
      [/\brain showers\b/gi, 'mưa rào'],
      [/\bthunderstorm\b/gi, 'dông'],
      [/\bunavailable\b/gi, 'thời tiết thay đổi'],
    ];
    return map.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), summary);
  }

  private _phrase(
    lang: SupportedLang,
    key: 'clarify_broad' | 'clarify_many' | 'travel_clarify' | 'travel_followup' | 'travel_help' | 'weather_fallback' | 'fx_fallback' | 'miniapp_open_prompt' | 'service_open_prompt',
    params?: { base?: string; quote?: string; name?: string },
  ): string {
    const phrases = {
      vi: {
        clarify_broad: 'Mình thấy câu hỏi của bạn hơi rộng. Bạn có thể tách thành từng ý nhỏ để mình trả lời đầy đủ hơn không?',
        clarify_many: 'Mình thấy bạn đang hỏi nhiều vấn đề cùng lúc. Bạn có thể tách từng ý để mình trả lời rõ từng phần không?',
        travel_clarify: 'Mình thấy bạn có nhắc đến du lịch. Bạn có thể nói rõ hơn là muốn đi tour, gợi ý điểm đến hay cần lịch trình chi tiết không?',
        travel_followup: 'Nếu bạn muốn, mình có thể hỗ trợ thêm về du lịch, tour hoặc lịch trình cụ thể.',
        travel_help: 'Bạn muốn đi du lịch hay tham quan, mình có thể hỗ trợ gợi ý tour, điểm đến hoặc lịch trình phù hợp cho bạn.',
        weather_fallback: 'Mình chưa lấy được dữ liệu thời tiết trực tiếp lúc này, nên không muốn đoán sai.',
        fx_fallback: params?.base && params?.quote
          ? `Mình chưa lấy được tỷ giá trực tiếp cho ${params.base}/${params.quote} lúc này, nên không muốn đoán sai.`
          : 'Mình chưa lấy được tỷ giá trực tiếp lúc này, nên không muốn đoán sai.',
        miniapp_open_prompt: `Mình đã tìm thấy app phù hợp: ${params?.name ?? 'dịch vụ này'}. Bạn có thể bấm nút mở bên dưới, hoặc nhắn "mở" để mình mở giúp.`,
        service_open_prompt: `Mình đã tìm thấy form phù hợp: ${params?.name ?? 'dịch vụ này'}. Mình sẽ mở form để bạn điền thông tin nhé.`,
      },
      en: {
        clarify_broad: 'I think your question is a bit broad. Could you split it into smaller questions so I can answer more fully?',
        clarify_many: 'I think you may be asking several things at once. Could you separate them so I can answer each one clearly?',
        travel_clarify: 'I noticed you mentioned travel. Could you tell me whether you want tour suggestions, destination ideas, or a detailed itinerary?',
        travel_followup: 'If you want, I can also help with travel, tours, or a detailed itinerary.',
        travel_help: 'If you want travel help, I can suggest tours, destinations, or a suitable itinerary.',
        weather_fallback: 'I could not fetch live weather right now, so I do not want to guess.',
        fx_fallback: params?.base && params?.quote
          ? `I could not fetch a live exchange rate for ${params.base}/${params.quote} right now, so I do not want to guess.`
          : 'I could not fetch a live exchange rate right now, so I do not want to guess.',
        miniapp_open_prompt: `I found a matching app: ${params?.name ?? 'this service'}. You can tap the button below, or reply "open" and I’ll open it for you.`,
        service_open_prompt: `I found a matching form: ${params?.name ?? 'this service'}. I’ll open it so you can fill in the details.`,
      },
    } as const;

    const selected = (phrases as any)[lang] ?? phrases.en;
    return selected[key] ?? phrases.en[key];
  }

  private async _buildLlmContextText(
    req: VoiceChatRequest,
    hotelSettings: Record<string, any>,
    hotelProfile?: { name?: string; address?: string; slug?: string },
  ): Promise<string> {
    const settings = hotelSettings.llmContext ?? {};
    if (settings.enabled === false) return '';

    const maxRecentActivities = Math.max(0, Number(settings.maxRecentActivities ?? 5));
    const maxChars = Math.max(500, Number(settings.maxChars ?? 3000));
    const lines: string[] = [];

    if (hotelProfile?.name || hotelProfile?.address || hotelProfile?.slug) {
      lines.push('Hotel profile:');
      if (hotelProfile.name) lines.push(`- Name: ${hotelProfile.name}`);
      if (hotelProfile.slug) lines.push(`- ID: ${hotelProfile.slug}`);
      if (hotelProfile.address) lines.push(`- Address: ${hotelProfile.address}`);
      if (hotelSettings.timezone) lines.push(`- Timezone: ${hotelSettings.timezone}`);
    }

    if (settings.includeApiKeyContext !== false) {
      const context = req.apiKeyContext ?? {};
      const apiKeyLines = [
        req.apiKeyLabel ? `- Tablet/API key label: ${req.apiKeyLabel}` : null,
        req.apiKeyType ? `- API key type: ${req.apiKeyType}` : null,
        context.locationType ? `- Location type: ${context.locationType}` : null,
        context.roomNumber ? `- Room: ${context.roomNumber}` : null,
        context.tableCode ? `- Table: ${context.tableCode}` : null,
        context.displayLabel ? `- Display label: ${context.displayLabel}` : null,
      ].filter(Boolean) as string[];
      if (apiKeyLines.length) {
        lines.push('Tablet/context:');
        lines.push(...apiKeyLines);
      }
    }

    if (maxRecentActivities > 0) {
      const activityLines = await this._buildRecentActivityLines(req, hotelSettings, maxRecentActivities);
      if (activityLines.length) {
        lines.push('Recent guest activities:');
        lines.push(...activityLines);
      }
    }

    const text = lines.join('\n').trim();
    return text.length > maxChars ? `${text.slice(0, maxChars)}\n...` : text;
  }

  private async _buildRecentActivityLines(
    req: VoiceChatRequest,
    hotelSettings: Record<string, any>,
    limit: number,
  ): Promise<string[]> {
    const settings = hotelSettings.llmContext ?? {};
    const days = Math.max(1, Number(settings.endedSinceDays ?? 2));
    const [serviceSubmissions, foodOrders, laundryOrders] = await Promise.all([
      settings.includeServiceSubmissions === false
        ? Promise.resolve([])
        : this.hotels.listRecentServiceSubmissionsForSource(req.hotelId, undefined, req.sessionId, days).catch(() => []),
      settings.includeFoodOrders === false
        ? Promise.resolve([])
        : this.restaurant.listRecentOrdersForSource(req.hotelId, {
          sourceApiKeyId: undefined,
          sessionId: req.sessionId,
          tableCode: undefined,
          endedSinceDays: days,
        }).catch(() => []),
      settings.includeLaundryOrders === false
        ? Promise.resolve([])
        : this.laundry.listRecentOrdersForSource(req.hotelId, {
          sourceApiKeyId: undefined,
          sessionId: req.sessionId,
          endedSinceDays: days,
        }).catch(() => []),
    ]);

    return [
      ...serviceSubmissions.map(item => ({
        at: item.updatedAt ?? item.createdAt,
        text: this._formatServiceSubmissionContext(item),
      })),
      ...foodOrders.map(item => ({
        at: item.updatedAt ?? item.createdAt,
        text: this._formatFoodOrderContext(item),
      })),
      ...laundryOrders.map(item => ({
        at: item.updatedAt ?? item.createdAt,
        text: this._formatLaundryOrderContext(item),
      })),
    ]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, limit)
      .map(item => `- ${item.text}`);
  }

  private _formatServiceSubmissionContext(submission: any): string {
    const serviceName = this._pickContextText(submission.service?.name) || submission.service?.serviceKey || submission.serviceId || 'service';
    const parts = [
      `Service request ${serviceName}`,
      submission.status ? `status=${submission.status}` : null,
      submission.sourceApiKeyLabel ? `source=${submission.sourceApiKeyLabel}` : null,
      submission.submittedAt ? `submittedAt=${new Date(submission.submittedAt).toISOString()}` : null,
      submission.internalNote ? `note=${this._shortText(submission.internalNote, 120)}` : null,
    ].filter(Boolean);
    return parts.join(', ');
  }

  private _formatFoodOrderContext(order: any): string {
    const items = Array.isArray(order.items)
      ? order.items.slice(0, 4).map((item: any) => `${this._pickContextText(item.itemSnapshot?.name) || item.itemSnapshot?.name || item.itemId} x${item.quantity}`).join('; ')
      : '';
    const parts = [
      `Food order ${order.orderCode}`,
      order.status ? `status=${order.status}` : null,
      order.paymentStatus ? `payment=${order.paymentStatus}` : null,
      order.total ? `total=${Number(order.total).toLocaleString('vi-VN')} ${order.currency ?? 'VND'}` : null,
      order.tableCode ? `table=${order.tableCode}` : null,
      order.roomNumber ? `room=${order.roomNumber}` : null,
      items ? `items=${items}` : null,
    ].filter(Boolean);
    return parts.join(', ');
  }

  private _formatLaundryOrderContext(order: any): string {
    const items = Array.isArray(order.lines)
      ? order.lines.slice(0, 4).map((line: any) => `${this._pickContextText(line.itemSnapshot?.name) || line.itemId} x${line.quantity}`).join('; ')
      : '';
    const parts = [
      `Laundry order ${order.orderCode}`,
      order.status ? `status=${order.status}` : null,
      order.paymentStatus ? `payment=${order.paymentStatus}` : null,
      order.total ? `total=${Number(order.total).toLocaleString('vi-VN')} ${order.currency ?? 'VND'}` : null,
      order.roomNumber ? `room=${order.roomNumber}` : null,
      order.pickupTime ? `pickup=${order.pickupTime}` : null,
      items ? `items=${items}` : null,
    ].filter(Boolean);
    return parts.join(', ');
  }

  private _pickContextText(value: any, lang: SupportedLang = 'vi'): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }

  private _shortText(value: string, max: number): string {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}...` : text;
  }

  private _guessCityFromAddress(address?: string): string | null {
    if (!address) return null;
    const parts = address.split(',').map(part => part.trim()).filter(Boolean);
    if (parts.length === 0) return null;
    return parts[parts.length - 2] ?? parts[parts.length - 1] ?? null;
  }

  private _parseCoord(value: any): number | null {
    if (value === undefined || value === null || value === '') return null;
    const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
    return Number.isFinite(parsed) ? parsed : null;
  }
}

