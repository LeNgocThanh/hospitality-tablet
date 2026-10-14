import { Injectable } from '@nestjs/common';
import { HotelService } from '@app/hotel';
import { ScenarioService } from '@app/scenario';

type RouteCandidate = {
  type: 'dynamic' | 'mini_app' | 'service' | 'scenario' | 'rag' | 'fallback';
  id: string;
  label: string;
  score: number;
  reason: string;
  priority?: number;
  warnings?: string[];
};
type RoutingSource = 'mini_app' | 'service' | 'live_api' | 'scenario' | 'rag';

const BROAD_KEYWORDS = ['giá', 'gia', 'ngày', 'ngay', 'time', 'dịch vụ', 'dich vu', 'service', 'menu', 'ăn', 'an'];

@Injectable()
export class RoutingTestService {
  constructor(
    private readonly hotels: HotelService,
    private readonly scenarios: ScenarioService,
  ) {}

  async analyzeHotel(hotelId: string) {
    const [hotel, services, scenarios, liveApis, miniApps] = await Promise.all([
      this.hotels.findBySlug(hotelId).catch(() => null),
      this.hotels.listServices(hotelId),
      this.scenarios.findAll(hotelId),
      this.hotels.listLiveApis(hotelId).catch(() => []),
      this.hotels.listMiniAppCatalogs().catch(() => []),
    ]);
    const triggerRows = [
      ...miniApps.flatMap(app => (app.triggerKeywords ?? []).map(keyword => ({
        ownerType: 'mini_app',
        ownerId: app.id,
        ownerName: this.pickText(app.name) || app.appKey,
        keyword,
      }))),
      ...services.flatMap(service => (service.triggers ?? []).map(keyword => ({
        ownerType: 'service',
        ownerId: service.id,
        ownerName: this.pickText(service.name) || service.serviceKey,
        keyword,
      }))),
      ...scenarios.flatMap(scenario => (scenario.triggers ?? []).flatMap((trigger: any) => (
        trigger.type === 'keyword'
          ? (trigger.keywords ?? []).map((keyword: string) => ({
            ownerType: 'scenario',
            ownerId: scenario.id,
            ownerName: scenario.name,
            keyword,
          }))
          : []
      ))),
      ...liveApis.flatMap(rule => this.liveApiKeywords(rule).map(keyword => ({
        ownerType: 'live_api',
        ownerId: rule.id,
        ownerName: rule.name,
        keyword,
      }))),
    ];

    const warnings = [];
    const byKeyword = new Map<string, typeof triggerRows>();
    for (const row of triggerRows) {
      const key = this.normalize(row.keyword);
      if (!key) continue;
      byKeyword.set(key, [...(byKeyword.get(key) ?? []), row]);
      if (this.isBroadKeyword(row.keyword)) {
        warnings.push({
          level: 'warning',
          type: 'broad_keyword',
          message: `Trigger "${row.keyword}" khá rộng, dễ match sai ngữ cảnh.`,
          owners: [row],
        });
      }
    }

    for (const [keyword, rows] of byKeyword.entries()) {
      const ownerKeys = new Set(rows.map(row => `${row.ownerType}:${row.ownerId}`));
      if (ownerKeys.size > 1) {
        const ownerTypes = new Set(rows.map(row => row.ownerType));
        warnings.push({
          level: 'danger',
          type: 'duplicate_keyword',
          message: `Trigger "${keyword}" đang xuất hiện ở nhiều nơi.`,
          owners: rows,
        });
        if (ownerTypes.has('scenario') && ownerTypes.has('service')) {
          warnings.push({
            level: 'danger',
            type: 'scenario_service_trigger_conflict',
            message: `Scenario và Service cùng dùng trigger "${keyword}", có thể vừa trả kịch bản vừa mở form sai ngữ cảnh.`,
            owners: rows,
          });
        }
        if (ownerTypes.has('scenario') && ownerTypes.has('live_api')) {
          warnings.push({
            level: 'warning',
            type: 'scenario_live_api_trigger_conflict',
            message: `Scenario và Live API cùng dùng trigger "${keyword}". Chat thật thường ưu tiên Live API trước, scenario có thể không chạy.`,
            owners: rows,
          });
        }
      }
    }

    for (const scenario of scenarios) {
      if (!scenario.isActive) continue;
      const hasAlways = (scenario.triggers ?? []).some((trigger: any) => trigger.type === 'always');
      const hasLlmIntent = (scenario.triggers ?? []).some((trigger: any) => trigger.type === 'llm_intent');
      if (hasAlways) {
        warnings.push({
          level: 'warning',
          type: 'always_scenario',
          message: `Scenario "${scenario.name}" có trigger always, có thể chạy ngoài ý muốn nếu priority/stopOnMatch chưa đúng.`,
          owners: [{ ownerType: 'scenario', ownerId: scenario.id, ownerName: scenario.name }],
        });
      }
      if (hasLlmIntent) {
        warnings.push({
          level: 'info',
          type: 'llm_intent',
          message: `Scenario "${scenario.name}" dùng LLM Intent; nên có keyword guard hoặc test set để kiểm tra STT câu dài.`,
          owners: [{ ownerType: 'scenario', ownerId: scenario.id, ownerName: scenario.name }],
        });
      }
    }

    return {
      hotelId,
      summary: {
        miniApps: miniApps.length,
        services: services.length,
        scenarios: scenarios.length,
        liveApis: liveApis.length,
        warnings: warnings.length,
      },
      warnings,
      triggerRows,
    };
  }

  async dryRun(hotelId: string, text: string, lang = 'vi') {
    const [hotel, services, scenarios, liveApis, miniApps] = await Promise.all([
      this.hotels.findBySlug(hotelId).catch(() => null),
      this.hotels.listServices(hotelId),
      this.scenarios.findAll(hotelId),
      this.hotels.listLiveApis(hotelId).catch(() => []),
      this.hotels.listMiniAppCatalogs().catch(() => []),
    ]);
    const settings = hotel?.settings ?? {};
    const normalized = this.normalize(text);
    const dynamicIntents = this.dynamicIntents(normalized);
    const candidates: RouteCandidate[] = [];

    for (const intent of dynamicIntents) {
      const matchingRules = liveApis.filter(rule => rule.enabled !== false && this.liveApiMatchesIntent(rule.kind, intent));
      candidates.push({
        type: 'dynamic',
        id: intent,
        label: this.dynamicLabel(intent),
        score: matchingRules.length ? 0.98 : 0.9,
        reason: matchingRules.length
          ? `Câu hỏi match dynamic intent "${intent}" và có ${matchingRules.length} live API rule đang bật.`
          : `Câu hỏi match dynamic intent "${intent}" bằng rule nội bộ.`,
        priority: this.routePriority(settings, 'live_api'),
      });
    }

    for (const app of miniApps.filter(app => app.enabled !== false)) {
      const matched = (app.triggerKeywords ?? []).filter(keyword => this.keywordMatches(normalized, keyword));
      if (matched.length) {
        candidates.push({
          type: 'mini_app',
          id: app.id,
          label: this.pickText(app.name) || app.appKey,
          score: Math.min(0.96, 0.74 + matched.length * 0.08),
          reason: `Mini app match trigger: ${matched.join(', ')}`,
          priority: this.routePriority(settings, 'mini_app') + (app.routingPriority ?? 1) / 1000,
          warnings: matched.filter(keyword => this.isBroadKeyword(keyword)).map(keyword => `Trigger "${keyword}" khá rộng.`),
        });
      }
    }

    for (const service of services.filter(service => service.enabled !== false)) {
      const matched = (service.triggers ?? []).filter(keyword => this.keywordMatches(normalized, keyword));
      if (matched.length) {
        candidates.push({
          type: 'service',
          id: service.id,
          label: this.pickText(service.name) || service.serviceKey,
          score: Math.min(0.95, 0.72 + matched.length * 0.08),
          reason: `Service form match trigger: ${matched.join(', ')}`,
          priority: this.routePriority(settings, 'service') + (service.priority ?? 100) / 1000,
          warnings: matched.filter(keyword => this.isBroadKeyword(keyword)).map(keyword => `Trigger "${keyword}" khá rộng.`),
        });
      }
    }

    for (const scenario of scenarios.filter(scenario => scenario.isActive)) {
      const result = this.matchScenario(scenario, normalized, lang);
      if (result.matched) {
        candidates.push({
          type: 'scenario',
          id: scenario.id,
          label: scenario.name,
          score: result.score,
          reason: result.reason,
          priority: this.routePriority(settings, 'scenario') + (scenario.priority ?? 100) / 1000,
          warnings: result.warnings,
        });
      }
    }

    if (!candidates.length) {
      candidates.push({
        type: 'rag',
        id: 'rag-default',
        label: 'RAG / LLM fallback',
        score: 0.5,
        reason: 'Không có dynamic/service/scenario match rõ ràng, hệ thống sẽ đi qua RAG + LLM.',
        priority: this.routePriority(settings, 'rag'),
      });
    }

    const sorted = [...candidates].sort((left, right) => (left.priority ?? 99) - (right.priority ?? 99) || right.score - left.score);
    const conflicts = this.detectRuntimeConflicts(sorted);

    return {
      hotelId,
      text,
      lang,
      winner: sorted[0],
      candidates: sorted,
      conflicts,
      note: 'Dry-run này không gọi LLM/RAG thật và không ghi conversation; dùng để preview routing/cấu hình trigger.',
    };
  }

  private matchScenario(scenario: any, normalizedText: string, lang: string) {
    const warnings: string[] = [];
    if (Array.isArray(scenario.langs) && scenario.langs.length && !scenario.langs.includes(lang)) {
      return { matched: false, score: 0, reason: 'Không match language', warnings };
    }
    const results = (scenario.triggers ?? []).map((trigger: any) => {
      if (trigger.type === 'always') {
        warnings.push('Scenario có trigger always.');
        return { matched: true, reason: 'always' };
      }
      if (trigger.type === 'keyword') {
        if (trigger.langs?.length && !trigger.langs.includes(lang)) return { matched: false, reason: 'keyword lang mismatch' };
        const matched = (trigger.keywords ?? []).filter((keyword: string) => this.keywordMatches(normalizedText, keyword));
        matched.filter((keyword: string) => this.isBroadKeyword(keyword)).forEach((keyword: string) => warnings.push(`Keyword "${keyword}" khá rộng.`));
        return { matched: trigger.matchAll ? matched.length === (trigger.keywords ?? []).length : matched.length > 0, reason: matched.length ? `keyword: ${matched.join(', ')}` : 'keyword no match' };
      }
      if (trigger.type === 'llm_intent') {
        warnings.push('LLM Intent chỉ được preview, chưa gọi LLM classifier trong dry-run.');
        const inferred = this.intentNamesFromText(normalizedText);
        const matched = (trigger.intentNames ?? []).filter((intent: string) => inferred.includes(intent));
        return { matched: matched.length > 0, reason: matched.length ? `intent preview: ${matched.join(', ')}` : 'llm intent needs classifier' };
      }
      if (trigger.type === 'rag_category') {
        warnings.push('RAG category trigger cần RAG search thật; dry-run chưa xác nhận category.');
        return { matched: false, reason: 'rag category not evaluated' };
      }
      return { matched: false, reason: 'unknown trigger' };
    });
    const matched = scenario.triggerMode === 'all' ? results.every(item => item.matched) : results.some(item => item.matched);
    const matchedReasons = results.filter(item => item.matched).map(item => item.reason);
    return {
      matched,
      score: matchedReasons.includes('always') ? 0.55 : Math.min(0.9, 0.65 + matchedReasons.length * 0.1),
      reason: matchedReasons.length ? matchedReasons.join('; ') : 'Không có trigger match trong dry-run.',
      warnings,
    };
  }

  private detectRuntimeConflicts(candidates: RouteCandidate[]) {
    const conflicts = [];
    const topTypes = new Set(candidates.filter(item => item.score >= 0.7).map(item => item.type));
    if (topTypes.has('service') && topTypes.has('scenario')) {
      conflicts.push({
        level: 'danger',
        message: 'Câu hỏi có thể vừa mở form dịch vụ vừa match scenario. Nên kiểm tra trigger trùng/rộng.',
      });
    }
    if (topTypes.has('mini_app') && topTypes.has('service')) {
      conflicts.push({
        level: 'warning',
        message: 'Câu hỏi có thể vừa mở mini-app vừa mở service form. Hãy chỉnh routingPriority hoặc trigger cho rõ hơn.',
      });
    }
    if (topTypes.has('mini_app') && topTypes.has('scenario')) {
      conflicts.push({
        level: 'warning',
        message: 'Câu hỏi có thể vừa mở mini-app vừa match scenario. Mini-app có thể được ưu tiên nếu routingPriority cao hơn.',
      });
    }
    if (topTypes.has('dynamic') && (topTypes.has('scenario') || topTypes.has('service'))) {
      conflicts.push({
        level: 'warning',
        message: 'Dynamic/live API đang được ưu tiên trước. Scenario/service có thể không chạy trong chat thật.',
      });
    }
    return conflicts;
  }

  private routePriority(settings: Record<string, any>, source: RoutingSource): number {
    const defaults: Record<RoutingSource, number> = {
      mini_app: 1,
      service: 2,
      scenario: 3,
      live_api: 4,
      rag: 9,
    };
    const configured = settings.routingPriorities?.[source] ?? settings.routingPriority?.[source];
    const value = Number(configured ?? defaults[source]);
    return Number.isFinite(value) ? value : defaults[source];
  }

  private dynamicIntents(text: string) {
    const intents: string[] = [];
    if (/(\bweather\b|\bforecast\b|\btemperature\b|\bthoi tiet\b|\bdu bao\b|\bnhiet do\b|\bthời tiết\b|\bdự báo\b|\bnhiệt độ\b)/i.test(text)) intents.push('weather');
    if (/(\bmenu\b|\brestaurant menu\b|\bthuc don\b|\bthực đơn\b|\bmon an\b|\bmón ăn\b|\ban sang\b|\băn sáng\b|\ban trua\b|\băn trưa\b|\ban toi\b|\băn tối\b)/i.test(text)) intents.push('restaurant_menu');
    if (/(\bfx\b|\bforex\b|\bexchange\b|\bcurrency\b|\bty gia\b|\btỷ giá\b|\bquy doi\b|\bquy đổi\b|\bdoi tien\b|\bđổi tiền\b)/i.test(text)) intents.push('fx');
    if (/(\bmay gio\b|\bmấy giờ\b|\bcurrent time\b|\btime now\b|\bhien tai la may gio\b|\bhiện tại là mấy giờ\b)/i.test(text)) intents.push('time');
    if (/(\bhom nay\b|\bhôm nay\b|\bngay mai\b|\bngày mai\b|\btoday\b|\btomorrow\b|\bthu may\b|\bthứ mấy\b)/i.test(text)) intents.push('date');
    return intents;
  }

  private liveApiMatchesIntent(kind: string | undefined, intent: string) {
    if (intent === 'weather') return kind === 'weather' || kind === 'weather_tomorrow';
    if (intent === 'fx') return kind === 'fx_rate';
    if (intent === 'time') return kind === 'time';
    if (intent === 'date') return kind === 'date' || kind === 'time';
    return false;
  }

  private dynamicLabel(intent: string) {
    const labels: Record<string, string> = {
      weather: 'Live API thời tiết',
      fx: 'Live API tỷ giá',
      time: 'Live API thời gian',
      date: 'Live API ngày tháng',
      restaurant_menu: 'Restaurant menu API',
    };
    return labels[intent] ?? intent;
  }

  private liveApiKeywords(rule: any) {
    const configured = Array.isArray(rule.config?.triggerKeywords) ? rule.config.triggerKeywords : [];
    const byKind: Record<string, string[]> = {
      weather: ['weather', 'forecast', 'thời tiết', 'dự báo', 'nhiệt độ'],
      weather_tomorrow: ['weather', 'forecast', 'ngày mai', 'tomorrow'],
      fx_rate: ['fx', 'exchange', 'currency', 'tỷ giá', 'quy đổi', 'đổi tiền'],
      time: ['time', 'mấy giờ', 'current time'],
      date: ['date', 'today', 'tomorrow', 'hôm nay', 'ngày mai', 'thứ mấy'],
    };
    return [...new Set([...configured, ...(byKind[rule.kind] ?? [])].filter(Boolean))];
  }

  private intentNamesFromText(text: string) {
    const intents: string[] = [];
    if (/\b(du lich|tour|tham quan|travel|trip|sightseeing)\b/i.test(text)) intents.push('travel_inquiry', 'tour_booking', 'sightseeing_request');
    if (/\b(spa|massage|wellness)\b/i.test(text)) intents.push('spa_booking');
    if (/\b(room|phong|gia phong|price|rate)\b/i.test(text)) intents.push('room_price');
    return intents;
  }

  private keywordMatches(normalizedText: string, keyword: string) {
    const normalizedKeyword = this.normalize(keyword);
    return Boolean(normalizedKeyword) && normalizedText.includes(normalizedKeyword);
  }

  private isBroadKeyword(keyword: string) {
    const normalized = this.normalize(keyword);
    return normalized.length <= 2 || BROAD_KEYWORDS.includes(normalized);
  }

  private normalize(text: string) {
    return String(text ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private pickText(value: any) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
  }
}
