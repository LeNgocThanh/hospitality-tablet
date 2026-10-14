import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import {
  Scenario, ScenarioTrigger,
  KeywordTrigger, LlmIntentTrigger, CategoryTrigger,
} from '../index';

type ClassifiedIntent = {
  name: string;
  confidence: number;
  matchedSignals: string[];
  reason?: string;
};

@Injectable()
export class ScenarioMatcher {
  private readonly logger = new Logger(ScenarioMatcher.name);
  private readonly llm: OpenAI;

  constructor(private readonly config: ConfigService) {
    this.llm = new OpenAI({
      baseURL: `${config.get('ai.llm.offline.baseUrl')}/v1`,
      apiKey: 'ollama',
    });
  }

  async findMatching(
    userText: string,
    lang: string,
    ragCategories: string[],
    scenarios: Scenario[],
  ): Promise<Scenario[]> {
    const active = scenarios.filter(s =>
      s.isActive &&
      this._checkLang(s, lang) &&
      this._checkTimeRange(s),
    );

    if (active.length === 0) return [];

    const keywordMatched = new Set<string>();
    const needLlmCheck = new Set<string>();

    for (const scenario of active) {
      const { matched, needLlm } = this._checkTriggers(
        scenario, userText, lang, ragCategories, false,
      );
      if (matched) keywordMatched.add(scenario.id);
      if (needLlm) needLlmCheck.add(scenario.id);
    }

    const llmMatched = new Set<string>();
    if (needLlmCheck.size > 0) {
      const scenariosNeedingLlm = active.filter(s => needLlmCheck.has(s.id));
      const intents = this._collectIntents(scenariosNeedingLlm);

      if (intents.length > 0) {
        const detectedIntents = await this._classifyIntent(userText, lang, intents);
        this.logger.debug(
          `LLM intents detected: ${detectedIntents.map(i => `${i.name}:${i.confidence}`).join(', ')}`,
        );

        for (const scenario of scenariosNeedingLlm) {
          const { matched } = this._checkTriggers(
            scenario, userText, lang, ragCategories, true, detectedIntents,
          );
          if (matched) llmMatched.add(scenario.id);
        }
      }
    }

    const matchedIds = new Set([...keywordMatched, ...llmMatched]);
    const result = active
      .filter(s => matchedIds.has(s.id))
      .sort((a, b) => a.priority - b.priority);

    if (result.length > 0) {
      this.logger.log(
        `Matched ${result.length} scenarios: ${result.map(s => s.name).join(', ')}`,
      );
    }

    return result;
  }

  private _checkTriggers(
    scenario: Scenario,
    userText: string,
    lang: string,
    ragCategories: string[],
    allowLlm: boolean,
    detectedIntents: ClassifiedIntent[] = [],
  ): { matched: boolean; needLlm: boolean } {
    const results: boolean[] = [];
    let needLlm = false;

    for (const trigger of scenario.triggers) {
      switch (trigger.type) {
        case 'keyword':
          results.push(this._matchKeyword(trigger as KeywordTrigger, userText, lang));
          break;

        case 'llm_intent':
          if (allowLlm) {
            results.push(this._matchLlmIntent(trigger as LlmIntentTrigger, detectedIntents, userText));
          } else {
            needLlm = true;
            results.push(false);
          }
          break;

        case 'rag_category': {
          const t = trigger as CategoryTrigger;
          results.push(t.categories.some(c => ragCategories.includes(c)));
          break;
        }

        case 'always':
          results.push(true);
          break;
      }
    }

    const matched = scenario.triggerMode === 'any'
      ? results.some(Boolean)
      : results.every(Boolean);

    return { matched, needLlm };
  }

  private _matchKeyword(trigger: KeywordTrigger, text: string, lang: string): boolean {
    if (trigger.langs && !trigger.langs.includes(lang)) return false;
    const lower = this._normalize(text);
    return trigger.matchAll
      ? trigger.keywords.every(k => this._normalize(k) && lower.includes(this._normalize(k)))
      : trigger.keywords.some(k => this._normalize(k) && lower.includes(this._normalize(k)));
  }

  private _matchLlmIntent(
    trigger: LlmIntentTrigger,
    detectedIntents: ClassifiedIntent[],
    userText: string,
  ): boolean {
    const threshold = this._intentThreshold(trigger);
    return detectedIntents.some(intent =>
      trigger.intentNames.includes(intent.name) &&
      intent.confidence >= threshold &&
      this._passesDomainGuard(userText, intent),
    );
  }

  private _intentThreshold(trigger: LlmIntentTrigger): number {
    if (typeof trigger.minConfidence === 'number' && Number.isFinite(trigger.minConfidence)) {
      return Math.min(Math.max(trigger.minConfidence, 0), 1);
    }
    const configured = Number(
      this.config.get('scenario.llmIntent.minConfidence') ??
      process.env.SCENARIO_LLM_INTENT_MIN_CONFIDENCE,
    );
    return Number.isFinite(configured) ? Math.min(Math.max(configured, 0), 1) : 0.72;
  }

  private _passesDomainGuard(text: string, intent: ClassifiedIntent): boolean {
    const normalized = this._normalize(text);
    const signalText = intent.matchedSignals
      .map(signal => this._normalize(signal))
      .filter(signal => signal && normalized.includes(signal))
      .join(' ');

    if (this._isTravelIntent(intent.name)) {
      return this._hasExplicitTravelSignal(normalized) || this._hasExplicitTravelSignal(signalText);
    }

    if (this._isRoomPriceIntent(intent.name)) {
      return this._hasRoomSignal(normalized, signalText) && this._hasPriceSignal(normalized, signalText);
    }

    if (this._isFxIntent(intent.name)) {
      return this._hasFxSignal(normalized, signalText);
    }

    return true;
  }

  private _isTravelIntent(intent: string): boolean {
    return /(travel|tour|sightseeing|trip|itinerary|excursion)/i.test(intent);
  }

  private _isRoomPriceIntent(intent: string): boolean {
    return /(room.*price|price.*room|room_rate|rate_inquiry|accommodation_price|gia_phong|phong_gia)/i.test(intent);
  }

  private _isFxIntent(intent: string): boolean {
    return /(fx|forex|exchange|currency|rate_conversion|currency_conversion|ty_gia)/i.test(intent);
  }

  private _hasExplicitTravelSignal(normalizedText: string): boolean {
    return /\b(du lich|tour|tham quan|diem den|travel|trip|sightseeing|itinerary|excursion|旅行|観光)\b/i.test(normalizedText);
  }

  private _hasRoomSignal(normalizedText: string, signalText: string): boolean {
    return /\b(phong|room|deluxe|suite|standard|superior|family|twin|double|king|queen)\b/i.test(`${normalizedText} ${signalText}`);
  }

  private _hasPriceSignal(normalizedText: string, signalText: string): boolean {
    return /\b(gia|price|rate|cost|bao nhieu|how much|vnd|usd|thb)\b/i.test(`${normalizedText} ${signalText}`);
  }

  private _hasFxSignal(normalizedText: string, signalText: string): boolean {
    const combined = `${normalizedText} ${signalText}`;
    const currencyCount = (combined.match(/\b(usd|vnd|thb|sgd|jpy|eur|krw|cny|aud|gbp|cad)\b/gi) ?? []).length;
    return /\b(fx|forex|exchange|currency|ty gia|quy doi|doi tien|ngoai te)\b/i.test(combined) || currencyCount >= 2;
  }

  private _checkLang(scenario: Scenario, lang: string): boolean {
    if (!scenario.langs || scenario.langs.length === 0) return true;
    return scenario.langs.includes(lang);
  }

  private _normalize(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s旅行観光]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private _checkTimeRange(scenario: Scenario): boolean {
    if (!scenario.timeRange) return true;
    const { start, end, timezone } = scenario.timeRange;
    const now = new Date().toLocaleTimeString('en-US', {
      hour12: false, timeZone: timezone, hour: '2-digit', minute: '2-digit',
    });
    return now >= start && now <= end;
  }

  private _collectIntents(scenarios: Scenario[]): string[] {
    const intents = new Set<string>();
    for (const s of scenarios) {
      for (const t of s.triggers) {
        if (t.type === 'llm_intent') {
          (t as LlmIntentTrigger).intentNames.forEach(i => intents.add(i));
        }
      }
    }
    return [...intents];
  }

  private async _classifyIntent(
    text: string,
    lang: string,
    intents: string[],
  ): Promise<ClassifiedIntent[]> {
    const model = this.config.get<string>('ai.llm.offline.model');

    const prompt = `Classify the following user message into one or more of these intents for a hotel voice bot.
Return ONLY valid JSON in this exact shape:
{"intents":[{"name":"intent_name","confidence":0.0,"matchedSignals":["short exact words from message"],"reason":"short reason"}]}
Use confidence from 0 to 1. Return an empty intents array if none match.
Only return travel/tour/sightseeing intents when the message explicitly mentions travel, tour, sightseeing, destination, itinerary, trip, du lich, tham quan, or diem den.
Do not infer travel from generic hotel service, room, price, or booking questions.
Do not infer currency/fx from generic price questions unless exchange/currency conversion is explicit or at least two currency codes are present.
Available intents: ${intents.join(', ')}
User message [${lang}]: "${text}"
Response (JSON only):`;

    try {
      const res = await this.llm.chat.completions.create({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        max_tokens: 180,
      });

      const raw = res.choices[0]?.message?.content?.trim() ?? '{"intents":[]}';
      return this._parseClassifiedIntents(raw, intents);
    } catch (err) {
      this.logger.warn(`Intent classification failed: ${err.message}`);
      return [];
    }
  }

  private _parseClassifiedIntents(raw: string, availableIntents: string[]): ClassifiedIntent[] {
    const objectMatch = raw.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      try {
        const parsed = JSON.parse(objectMatch[0]);
        const rows = Array.isArray(parsed?.intents) ? parsed.intents : [];
        return rows
          .map((row: any) => this._normalizeClassifiedIntent(row))
          .filter((row): row is ClassifiedIntent => Boolean(row) && availableIntents.includes(row.name));
      } catch {
        return [];
      }
    }

    const arrayMatch = raw.match(/\[[\s\S]*?\]/);
    if (!arrayMatch) return [];

    try {
      const parsed = JSON.parse(arrayMatch[0]);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map((row: any) => this._normalizeClassifiedIntent(row))
        .filter((row): row is ClassifiedIntent => Boolean(row) && availableIntents.includes(row.name));
    } catch {
      return [];
    }
  }

  private _normalizeClassifiedIntent(row: any): ClassifiedIntent | null {
    if (typeof row === 'string') {
      return {
        name: row,
        confidence: 0.75,
        matchedSignals: [],
      };
    }

    if (!row || typeof row !== 'object' || typeof row.name !== 'string') return null;
    const confidence = Number(row.confidence);
    return {
      name: row.name,
      confidence: Number.isFinite(confidence) ? Math.min(Math.max(confidence, 0), 1) : 0,
      matchedSignals: Array.isArray(row.matchedSignals)
        ? row.matchedSignals.map((signal: any) => String(signal)).filter(Boolean).slice(0, 8)
        : [],
      reason: typeof row.reason === 'string' ? row.reason : undefined,
    };
  }
}
