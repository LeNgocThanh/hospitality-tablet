import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import OpenAI from 'openai';
import { WebhookService } from '@app/webhook';
import {
  ScenarioAction, ScenarioContext,
  RagSearchAction, LlmGenerateAction,
  InjectTemplateAction, AppendCtaAction,
  SetVariableAction, WebhookCallAction,
  OpenServiceFormAction,
} from '../scenario.types';
import { Scenario } from '../entities/scenario.entity';

@Injectable()
export class ScenarioExecutor {
  private readonly logger = new Logger(ScenarioExecutor.name);
  private readonly llm:    OpenAI;
  private readonly qdrantUrl:    string;
  private readonly ollamaUrl:    string;
  private readonly embedModel:   string;
  private readonly llmModel:     string;
  private readonly collection:   string;

  constructor(
    private readonly config: ConfigService,
    private readonly webhooks?: WebhookService,
  ) {
    this.ollamaUrl  = config.get('ai.llm.offline.baseUrl');
    this.embedModel = config.get('ai.llm.offline.embedModel');
    this.llmModel   = config.get('ai.llm.offline.model');
    this.qdrantUrl  = config.get('ai.rag.qdrant.url');
    this.collection = config.get('ai.rag.qdrant.collectionName');

    this.llm = new OpenAI({
      baseURL: `${this.ollamaUrl}/v1`,
      apiKey:  'ollama',
    });
  }

  /**
   * Cháº¡y táº¥t cáº£ matched scenarios theo priority
   * Má»—i scenario cháº¡y actions tuáº§n tá»±, káº¿t quáº£ truyá»n qua context
   */
  async execute(
    scenarios: Scenario[],
    ctx:       ScenarioContext,
  ): Promise<ScenarioContext> {
    let current = { ...ctx };

    for (const scenario of scenarios) {
      this.logger.log(`Executing scenario: "${scenario.name}" (priority=${scenario.priority})`);
      current = { ...current, scenarioLang: scenario.langs?.[0] ?? current.lang };
      current.matchedScenarios.push(scenario.name);

      // Cháº¡y tá»«ng action tuáº§n tá»±
      for (const action of scenario.actions) {
        current = await this._runAction(action, current, scenario);
      }

      // Náº¿u stopOnMatch â†’ khÃ´ng cháº¡y scenario tiáº¿p theo
      if (scenario.stopOnMatch) {
        this.logger.debug(`stopOnMatch=true â€” stopping after "${scenario.name}"`);
        break;
      }
    }

    return current;
  }

  // â”€â”€â”€ Action runners â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private async _runAction(
    action:   ScenarioAction,
    ctx:      ScenarioContext,
    scenario: Scenario,
  ): Promise<ScenarioContext> {
    switch (action.type) {
      case 'rag_search':    return this._ragSearch(action as RagSearchAction, ctx);
      case 'llm_generate':  return this._llmGenerate(action as LlmGenerateAction, ctx);
      case 'inject_template': return this._injectTemplate(action as InjectTemplateAction, ctx);
      case 'append_cta':    return this._appendCta(action as AppendCtaAction, ctx);
      case 'set_variable':  return this._setVariable(action as SetVariableAction, ctx);
      case 'webhook_call':  return this._webhookCall(action as WebhookCallAction, ctx);
      case 'open_service_form': return this._openServiceForm(action as OpenServiceFormAction, ctx);
      default: return ctx;
    }
  }

  // â”€â”€ RAG search vá»›i filter category â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private async _ragSearch(action: RagSearchAction, ctx: ScenarioContext): Promise<ScenarioContext> {
    try {
      const vector = await this._embed(ctx.userText);
      const filter: any = {
        must: [{ key: 'hotel_id', match: { value: ctx.hotelId } }],
      };

      // Filter theo category náº¿u action chá»‰ Ä‘á»‹nh
      if (action.categories?.length) {
        filter.must.push({
          should: action.categories.map(c => ({ key: 'category', match: { value: c } })),
        });
      }

      const res = await axios.post(
        `${this.qdrantUrl}/collections/${this.collection}/points/search`,
        {
          vector, limit: action.topK ?? 4,
          score_threshold: 0.5,
          filter, with_payload: true,
        },
      );

      const chunks = (res.data.result ?? []).map((r: any) => ({
        content:    r.payload.content,
        score:      r.score,
        category:   r.payload.category,
        lang:       r.payload.lang,
        documentId: r.payload.document_id,
      }));

      this.logger.debug(`RAG search (scenario): ${chunks.length} chunks from ${action.categories?.join(',') ?? 'all'}`);
      return { ...ctx, ragChunks: [...ctx.ragChunks, ...chunks] };
    } catch (err) {
      this.logger.warn(`Scenario RAG search failed: ${err.message}`);
      return ctx;
    }
  }

  // â”€â”€ LLM generate vá»›i custom system prompt â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private async _llmGenerate(action: LlmGenerateAction, ctx: ScenarioContext): Promise<ScenarioContext> {
    const context = ctx.ragChunks.map((c, i) => `[${i + 1}] ${c.content}`).join('\n\n');
    const targetLang = ctx.lang;
    const inputText = ctx.userText;

    const systemPrompt = this._interpolate(
      action.systemPrompt ??
        `You are a helpful hospitality assistant. Respond in language: ${targetLang}.` +
        ` Use only that language. Do not mix languages in one response. Do not include English if the target language is not English.` +
        (context ? `\n\nContext:\n${context}` : ''),
      ctx,
    );

    const res = await this.llm.chat.completions.create({
      model:       this.llmModel,
      temperature: action.temperature ?? 0.7,
      max_tokens:  action.maxTokens  ?? 512,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: inputText },
      ],
    });

    let text = res.choices[0]?.message?.content?.trim() ?? '';
    text = await this._enforceSingleLanguage(text, targetLang);
    return { ...ctx, llmResponse: text, finalText: text };
  }

  // â”€â”€ Inject template â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private _injectTemplate(action: InjectTemplateAction, ctx: ScenarioContext): ScenarioContext {
    const template = action.templates[ctx.lang] ?? action.templates[ctx.scenarioLang ?? ''] ?? action.templates['en'] ?? '';
    const rendered = this._interpolate(template, {
      ...ctx,
      variables: {
        ...ctx.variables,
        bot_text: ctx.finalText || ctx.llmResponse,
      },
    });

    let finalText: string;
    switch (action.position) {
      case 'before_response':  finalText = `${rendered}\n\n${ctx.finalText}`; break;
      case 'after_response':   finalText = `${ctx.finalText}\n\n${rendered}`; break;
      case 'replace_response': finalText = rendered; break;
      default:                 finalText = ctx.finalText;
    }

    return { ...ctx, finalText };
  }

  // â”€â”€ Append CTA buttons â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private _appendCta(action: AppendCtaAction, ctx: ScenarioContext): ScenarioContext {
    // Interpolate URL trong CTA
    const ctas = action.ctas.map(cta => ({
      ...cta,
      url: this._interpolate(cta.url, ctx),
    }));
    return { ...ctx, ctas: [...ctx.ctas, ...ctas] };
  }

  private _openServiceForm(action: OpenServiceFormAction, ctx: ScenarioContext): ScenarioContext {
    const label = action.label ?? {};
    return {
      ...ctx,
      ctas: [
        ...ctx.ctas,
        {
          type: 'booking',
          icon: '🧩',
          label,
          url: `service://${action.serviceKey}`,
        },
      ],
    };
  }

  private async _enforceSingleLanguage(text: string, lang: string): Promise<string> {
    if (!text.trim()) return text;
    if (lang === 'en') return text;
    const mixedEnglishHints = /[A-Za-z]{4,}/.test(text) && /[^\x00-\x7F]/.test(text);
    if (!mixedEnglishHints) return text;

    try {
      const res = await this.llm.chat.completions.create({
        model: this.llmModel,
        temperature: 0.1,
        max_tokens: 512,
        messages: [
          {
            role: 'system',
            content: `Rewrite the text into ${lang} only. Preserve meaning. Do not add new information. Do not mix languages. Return only the rewritten text.`,
          },
          { role: 'user', content: text },
        ],
      });
      return res.choices[0]?.message?.content?.trim() ?? text;
    } catch {
      return text;
    }
  }

  // â”€â”€ Set variables â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private _setVariable(action: SetVariableAction, ctx: ScenarioContext): ScenarioContext {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(action.variables)) {
      vars[k] = this._interpolate(v, ctx);
    }
    return { ...ctx, variables: { ...ctx.variables, ...vars } };
  }

  // â”€â”€ Webhook call â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  private async _webhookCall(action: WebhookCallAction, ctx: ScenarioContext): Promise<ScenarioContext> {
    try {
      const registryWebhook = action.webhookId
        ? await this.webhooks?.findActive(action.webhookId, ctx.hotelId)
        : null;
      const urlTemplate = registryWebhook?.url ?? action.url;
      if (!urlTemplate) return ctx;
      const url = this._interpolate(urlTemplate, ctx);
      const res = await axios({ method: action.method ?? 'POST', url, data: ctx, timeout: 5000 });
      // Merge response variables vÃ o context
      if (res.data && typeof res.data === 'object') {
        return { ...ctx, variables: { ...ctx.variables, ...res.data } };
      }
    } catch (err) {
      this.logger.warn(`Scenario webhook call failed: ${err.message}`);
    }
    return ctx;
  }

  // â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  /** Interpolate {{variable}} trong template string */
  private _interpolate(template: string, ctx: Partial<ScenarioContext> & { variables?: Record<string, string> }): string {
    const vars: Record<string, string> = {
      user_text:  ctx.userText ?? '',
      bot_text:   ctx.finalText ?? ctx.llmResponse ?? '',
      lang:       ctx.lang ?? '',
      hotel_id:   ctx.hotelId ?? '',
      session_id: ctx.sessionId ?? '',
      ...(ctx.variables ?? {}),
    };
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? `{{${key}}}`);
  }

  private async _embed(text: string): Promise<number[]> {
    const res = await axios.post(
      `${this.ollamaUrl}/api/embeddings`,
      { model: this.embedModel, prompt: text },
      { timeout: 15_000 },
    );
    return res.data.embedding;
  }
}

