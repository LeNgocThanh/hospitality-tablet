import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Scenario } from './entities/scenario.entity';
import { ScenarioVersion } from './entities/scenario-version.entity';
import { ScenarioMatcher } from './engine/scenario-matcher';
import { ScenarioExecutor } from './engine/scenario-executor';
import { ScenarioContext, ScenarioConfig } from './scenario.types';

@Injectable()
export class ScenarioService {
  private readonly logger = new Logger(ScenarioService.name);

  // In-memory cache theo hotelId — invalidate khi update
  private readonly cache = new Map<string, { scenarios: Scenario[]; cachedAt: number }>();
  private readonly CACHE_TTL_MS = 60_000; // 1 phút

  constructor(
    @InjectRepository(Scenario) private readonly repo: Repository<Scenario>,
    @InjectRepository(ScenarioVersion) private readonly versionRepo: Repository<ScenarioVersion>,
    private readonly matcher:  ScenarioMatcher,
    private readonly executor: ScenarioExecutor,
  ) {}

  // ─── Main pipeline integration ────────────────────────────────────────────────

  /**
   * Chạy toàn bộ scenario engine cho 1 request
   * Gọi từ OrchestratorService sau khi có RAG chunks và LLM response
   */
  async run(params: {
    userText:    string;
    lang:        string;
    hotelId:     string;
    sessionId:   string;
    ragChunks:   any[];
    llmResponse: string;
  }): Promise<{
    finalText:        string;
    ctas:             any[];
    matchedScenarios: string[];
    modified:         boolean;
  }> {
    const scenarios = await this._getCached(params.hotelId);
    if (scenarios.length === 0) {
      return { finalText: params.llmResponse, ctas: [], matchedScenarios: [], modified: false };
    }

    // Lấy categories từ RAG chunks đã có
    const ragCategories = [...new Set(params.ragChunks.map(c => c.category))];

    // Match scenarios
    const matched = await this.matcher.findMatching(
      params.userText, params.lang, ragCategories, scenarios,
    );

    if (matched.length === 0) {
      return { finalText: params.llmResponse, ctas: [], matchedScenarios: [], modified: false };
    }

    // Build initial context
    const ctx: ScenarioContext = {
      userText:         params.userText,
      lang:             params.lang,
      hotelId:          params.hotelId,
      sessionId:        params.sessionId,
      ragChunks:        params.ragChunks,
      llmResponse:      params.llmResponse,
      variables:        {},
      ctas:             [],
      finalText:        params.llmResponse,
      matchedScenarios: [],
    };

    // Execute scenarios
    const result = await this.executor.execute(matched, ctx);

    // Update match stats (fire and forget)
    matched.forEach(s => {
      this.repo.update(s.id, {
        matchCount:    () => 'match_count + 1',
        lastMatchedAt: new Date(),
      }).catch(() => {});
    });

    return {
      finalText:        result.finalText,
      ctas:             result.ctas,
      matchedScenarios: result.matchedScenarios,
      modified:         result.finalText !== params.llmResponse || result.ctas.length > 0,
    };
  }

  // ─── CRUD ─────────────────────────────────────────────────────────────────────

  async findAll(hotelId: string): Promise<Scenario[]> {
    return this.repo.find({
      where: { hotelId },
      order: { priority: 'ASC', createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<Scenario> {
    const s = await this.repo.findOne({ where: { id } });
    if (!s) throw new NotFoundException(`Scenario ${id} not found`);
    return s;
  }

  async create(hotelId: string, config: Partial<ScenarioConfig>, source: ScenarioVersion['source'] = 'create'): Promise<Scenario> {
    const s = this.repo.create({ ...config, hotelId } as Partial<Scenario>);
    const saved = await this.repo.save(s);
    await this._saveVersion(saved, source);
    this._invalidateCache(hotelId);
    return saved;
  }

  async update(id: string, config: Partial<ScenarioConfig>): Promise<Scenario> {
    const s = await this.findOne(id);
    Object.assign(s, config);
    const saved = await this.repo.save(s);
    await this._saveVersion(saved, 'update');
    this._invalidateCache(s.hotelId);
    return saved;
  }

  async clone(id: string, targetHotelId: string): Promise<Scenario> {
    const source = await this.findOne(id);
    const nextPriority = await this._nextPriority(targetHotelId);
    const cloned = this.repo.create(this._buildClonePayload(source, targetHotelId, nextPriority));
    const saved = await this.repo.save(cloned);
    this._invalidateCache(targetHotelId);
    return saved;
  }

  async cloneMany(ids: string[], targetHotelId: string): Promise<Scenario[]> {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (uniqueIds.length === 0) return [];

    const created: Scenario[] = [];
    let priority = await this._nextPriority(targetHotelId);

    for (const id of uniqueIds) {
      const source = await this.findOne(id);
      const cloned = this.repo.create(this._buildClonePayload(source, targetHotelId, priority));
      created.push(await this.repo.save(cloned));
      priority += 10;
    }

    this._invalidateCache(targetHotelId);
    return created;
  }

  async delete(id: string): Promise<void> {
    const s = await this.findOne(id);
    await this._saveVersion(s, 'delete');
    await this.repo.delete(id);
    this._invalidateCache(s.hotelId);
  }

  async toggleActive(id: string): Promise<Scenario> {
    const s = await this.findOne(id);
    s.isActive = !s.isActive;
    const saved = await this.repo.save(s);
    this._invalidateCache(s.hotelId);
    return saved;
  }

  async reorder(hotelId: string, ordered: { id: string; priority: number }[]): Promise<void> {
    await Promise.all(
      ordered.map(({ id, priority }) => this.repo.update(id, { priority })),
    );
    this._invalidateCache(hotelId);
  }

  // ─── Templates (kịch bản mẫu sẵn có) ────────────────────────────────────────

  getTemplates(): Partial<ScenarioConfig>[] {
    return SCENARIO_TEMPLATES;
  }

  async createFromTemplate(hotelId: string, templateId: string): Promise<Scenario> {
    const template = SCENARIO_TEMPLATES.find(t => t.id === templateId);
    if (!template) throw new NotFoundException(`Template ${templateId} not found`);
    return this.create(hotelId, { ...template, id: undefined });
  }

  async listVersions(scenarioId: string): Promise<ScenarioVersion[]> {
    return this.versionRepo.find({
      where: { scenarioId },
      order: { versionNo: 'DESC', createdAt: 'DESC' },
      take: 50,
    });
  }

  async rollbackToVersion(scenarioId: string, versionId: string): Promise<Scenario> {
    const current = await this.findOne(scenarioId);
    const version = await this.versionRepo.findOne({ where: { id: versionId, scenarioId } });
    if (!version) throw new NotFoundException(`Scenario version ${versionId} not found`);

    await this._saveVersion(current, 'rollback');
    Object.assign(current, this._snapshotToScenarioPatch(version.snapshot));
    const saved = await this.repo.save(current);
    await this._saveVersion(saved, 'rollback');
    this._invalidateCache(saved.hotelId);
    return saved;
  }

  // ─── Private ─────────────────────────────────────────────────────────────────

  private async _getCached(hotelId: string): Promise<Scenario[]> {
    const cached = this.cache.get(hotelId);
    if (cached && Date.now() - cached.cachedAt < this.CACHE_TTL_MS) {
      return cached.scenarios;
    }
    const scenarios = await this.repo.find({
      where: { hotelId, isActive: true },
      order: { priority: 'ASC' },
    });
    this.cache.set(hotelId, { scenarios, cachedAt: Date.now() });
    return scenarios;
  }

  private _invalidateCache(hotelId: string): void {
    this.cache.delete(hotelId);
  }

  private _buildClonePayload(source: Scenario, targetHotelId: string, priority: number): Partial<Scenario> {
    const sameHotel = source.hotelId === targetHotelId;
    return {
      hotelId: targetHotelId,
      name: sameHotel ? `${source.name} (bản sao)` : source.name,
      description: source.description,
      isActive: source.isActive,
      priority,
      triggers: JSON.parse(JSON.stringify(source.triggers ?? [])),
      triggerMode: source.triggerMode,
      actions: JSON.parse(JSON.stringify(source.actions ?? [])),
      langs: source.langs ? [...source.langs] : [],
      timeRange: source.timeRange ? { ...source.timeRange } : null,
      stopOnMatch: source.stopOnMatch,
    } as Partial<Scenario>;
  }

  private async _nextPriority(hotelId: string): Promise<number> {
    const top = await this.repo.findOne({
      where: { hotelId },
      order: { priority: 'DESC', createdAt: 'DESC' },
    });
    return (top?.priority ?? 0) + 10;
  }

  private async _saveVersion(scenario: Scenario, source: ScenarioVersion['source']): Promise<void> {
    const last = await this.versionRepo.findOne({
      where: { scenarioId: scenario.id },
      order: { versionNo: 'DESC' },
    });
    const version = this.versionRepo.create({
      scenarioId: scenario.id,
      hotelId: scenario.hotelId,
      scenarioName: scenario.name,
      versionNo: (last?.versionNo ?? 0) + 1,
      source,
      snapshot: this._scenarioToSnapshot(scenario),
    });
    await this.versionRepo.save(version);
  }

  private _scenarioToSnapshot(scenario: Scenario): Record<string, any> {
    return {
      name: scenario.name,
      description: scenario.description,
      isActive: scenario.isActive,
      priority: scenario.priority,
      triggers: JSON.parse(JSON.stringify(scenario.triggers ?? [])),
      triggerMode: scenario.triggerMode,
      actions: JSON.parse(JSON.stringify(scenario.actions ?? [])),
      langs: scenario.langs ? [...scenario.langs] : [],
      timeRange: scenario.timeRange ? { ...scenario.timeRange } : null,
      stopOnMatch: scenario.stopOnMatch,
    };
  }

  private _snapshotToScenarioPatch(snapshot: Record<string, any>): Partial<Scenario> {
    return {
      name: snapshot.name,
      description: snapshot.description,
      isActive: snapshot.isActive,
      priority: snapshot.priority,
      triggers: JSON.parse(JSON.stringify(snapshot.triggers ?? [])),
      triggerMode: snapshot.triggerMode ?? 'any',
      actions: JSON.parse(JSON.stringify(snapshot.actions ?? [])),
      langs: snapshot.langs ? [...snapshot.langs] : [],
      timeRange: snapshot.timeRange ? { ...snapshot.timeRange } : null,
      stopOnMatch: Boolean(snapshot.stopOnMatch),
    } as Partial<Scenario>;
  }
}

// ─── Scenario Templates mặc định ─────────────────────────────────────────────

export const SCENARIO_TEMPLATES: Partial<ScenarioConfig>[] = [
  {
    id:          'tpl-travel',
    name:        'Du lịch & Tour',
    description: 'Trả lời câu hỏi du lịch + lồng ghép video/link booking tour',
    priority:    10,
    triggerMode: 'any',
    triggers: [
      {
        type:     'keyword',
        keywords: ['du lịch', 'tour', 'tham quan', 'điểm đến', 'travel', 'trip', 'sightseeing', '旅行', '観光'],
      },
      {
        type:        'llm_intent',
        intentNames: ['travel_inquiry', 'tour_booking', 'sightseeing_request'],
      },
    ],
    actions: [
      {
        type:       'rag_search',
        categories: ['service', 'faq'],
      },
      {
        type:          'llm_generate',
        systemPrompt:  'You are a travel consultant at a hotel. Answer warmly and enthusiastically. Mention that the hotel offers tour packages. Respond in language: {{lang}}. Use only that language, do not mix languages, do not include English if the language is not English.',
        temperature:   0.2,
      },
      {
        type:      'set_variable',
        variables: {
          cta_url:   'https://www.youtube.com/@yourcompany',
          tour_url:  'https://yourwebsite.com/tours',
        },
      },
      {
        type:     'inject_template',
        position: 'after_response',
        templates: {
          vi: '🎬 Xem video các điểm đến hấp dẫn: {{cta_url}}\n📋 Đặt tour ngay: {{tour_url}}',
          en: '🎬 Watch destination highlights: {{cta_url}}\n📋 Book a tour now: {{tour_url}}',
          zh: '🎬 观看目的地视频: {{cta_url}}\n📋 立即预订游览: {{tour_url}}',
          ja: '🎬 目的地の動画を見る: {{cta_url}}\n📋 ツアーを予約する: {{tour_url}}',
          ko: '🎬 여행지 영상 보기: {{cta_url}}\n📋 투어 예약하기: {{tour_url}}',
        },
      },
      {
        type: 'append_cta',
        ctas: [
          {
            type:  'video',
            icon:  '🎬',
            label: { vi: 'Xem video tour', en: 'Watch Tour Video', zh: '观看视频' },
            url:   'https://www.youtube.com/@yourcompany',
          },
          {
            type:  'booking',
            icon:  '📋',
            label: { vi: 'Đặt tour ngay', en: 'Book a Tour', zh: '预订游览' },
            url:   'https://yourwebsite.com/tours',
          },
        ],
      },
    ],
    stopOnMatch: false,
  },

  {
    id:          'tpl-spa',
    name:        'Spa & Wellness',
    description: 'Giới thiệu dịch vụ spa + link đặt lịch',
    priority:    20,
    triggerMode: 'any',
    triggers: [
      {
        type:     'keyword',
        keywords: ['spa', 'massage', 'thư giãn', 'relax', 'wellness', 'facial', 'body treatment'],
      },
    ],
    actions: [
      { type: 'rag_search', categories: ['service'] },
      { type: 'llm_generate' },
      {
        type:      'set_variable',
        variables: { spa_booking_url: 'https://yourwebsite.com/spa' },
      },
      {
        type:     'inject_template',
        position: 'after_response',
        templates: {
          vi: '💆 Đặt lịch spa online: {{spa_booking_url}}\nHoặc gọi nội bộ: 102',
          en: '💆 Book spa online: {{spa_booking_url}}\nOr call extension: 102',
        },
      },
      {
        type: 'append_cta',
        ctas: [{
          type:  'booking',
          icon:  '💆',
          label: { vi: 'Đặt lịch Spa', en: 'Book Spa' },
          url:   'https://yourwebsite.com/spa',
        }],
      },
    ],
    stopOnMatch: false,
  },

  {
    id:          'tpl-dining',
    name:        'Nhà hàng & Ẩm thực',
    description: 'Giới thiệu menu + đặt bàn online',
    priority:    30,
    triggerMode: 'any',
    triggers: [
      {
        type:     'keyword',
        keywords: ['ăn', 'món', 'menu', 'nhà hàng', 'đặt bàn', 'buffet', 'food', 'restaurant', 'dining', 'eat', 'meal'],
      },
      { type: 'rag_category', categories: ['menu'] },
    ],
    actions: [
      { type: 'rag_search', categories: ['menu'] },
      {
        type:         'llm_generate',
        systemPrompt: 'You are a restaurant host. Describe dishes appetizingly. Suggest booking a table. Respond in language: {{lang}}.',
      },
      {
        type:      'set_variable',
        variables: { booking_url: 'https://yourwebsite.com/dining' },
      },
      {
        type:     'inject_template',
        position: 'after_response',
        templates: {
          vi: '🍽️ Đặt bàn trực tuyến: {{booking_url}}',
          en: '🍽️ Reserve a table: {{booking_url}}',
          zh: '🍽️ 在线预订餐桌: {{booking_url}}',
        },
      },
      {
        type: 'append_cta',
        ctas: [{
          type:  'booking',
          icon:  '🍽️',
          label: { vi: 'Đặt bàn', en: 'Reserve Table', zh: '预订餐桌' },
          url:   'https://yourwebsite.com/dining',
        }],
      },
    ],
    stopOnMatch: false,
  },

  {
    id:          'tpl-emergency',
    name:        'Khẩn cấp & An toàn',
    description: 'Phản hồi ngay với số điện thoại khẩn cấp — ưu tiên cao nhất',
    priority:    1,
    triggerMode: 'any',
    triggers: [
      {
        type:     'keyword',
        keywords: ['cấp cứu', 'cháy', 'nguy hiểm', 'emergency', 'fire', 'help', 'sos', '救命', '긴급'],
        matchAll:  false,
      },
    ],
    actions: [
      {
        type:      'set_variable',
        variables: { emergency_phone: '113', hotel_phone: '028-3822-xxxx' },
      },
      {
        type:     'inject_template',
        position: 'replace_response',
        templates: {
          vi: '🚨 **KHẨN CẤP** — Vui lòng gọi ngay:\n• Cảnh sát/Cứu thương: **113/115**\n• Lễ tân khách sạn 24/7: **{{hotel_phone}}**\nNhân viên sẽ hỗ trợ bạn ngay lập tức.',
          en: '🚨 **EMERGENCY** — Please call immediately:\n• Police/Ambulance: **113/115**\n• Hotel front desk 24/7: **{{hotel_phone}}**\nStaff will assist you immediately.',
        },
      },
      {
        type: 'append_cta',
        ctas: [
          {
            type:  'phone',
            icon:  '🆘',
            label: { vi: 'Gọi 113', en: 'Call 113' },
            url:   'tel:113',
          },
          {
            type:  'phone',
            icon:  '📞',
            label: { vi: 'Lễ tân 24/7', en: 'Front Desk 24/7' },
            url:   'tel:02838220000',
          },
        ],
      },
    ],
    stopOnMatch: true,   // QUAN TRỌNG: dừng mọi scenario khác
  },

  {
    id:          'tpl-default',
    name:        'Mặc định (RAG thuần)',
    description: 'Chạy khi không có kịch bản nào match — RAG + LLM thông thường',
    priority:    999,
    triggerMode: 'any',
    triggers: [{ type: 'always' }],
    actions: [
      { type: 'rag_search' },
      { type: 'llm_generate' },
    ],
    stopOnMatch: true,
  },
];
