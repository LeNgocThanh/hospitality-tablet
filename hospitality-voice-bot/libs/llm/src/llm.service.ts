import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmMessage, LlmResult, RagChunk, SupportedLang } from '@app/shared';
import { ILlmProvider, LLM_PROVIDER } from './interfaces/llm-provider.interface';

type LlmChatOptions = {
  systemPrompt?: string;
  contextText?: string;
  maxHistoryMessages?: number;
};

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly systemPrompt: string;

  constructor(
    @Inject(LLM_PROVIDER) private readonly provider: ILlmProvider,
    private readonly config: ConfigService,
  ) {
    this.systemPrompt = this.config.get<string>('ai.llm.systemPrompt');
  }

  /**
   * Chat vá»›i RAG context inject vÃ o system prompt
   */
  async chat(
    userText: string,
    lang: SupportedLang,
    ragChunks: RagChunk[] = [],
    history: LlmMessage[] = [],
    options: LlmChatOptions = {},
  ): Promise<LlmResult> {
    this.logger.log(`LLM chat [${lang}] rag=${ragChunks.length} chunks via ${this.provider.providerName}`);

    const systemContent = this._buildSystemPrompt(lang, ragChunks, options);
    const maxHistoryMessages = Math.max(0, Number(options.maxHistoryMessages ?? 6));
    const messages: LlmMessage[] = [
      { role: 'system', content: systemContent },
      ...history.slice(-maxHistoryMessages),   // giá»¯ 3 turns gáº§n nháº¥t
      { role: 'user', content: userText },
    ];

    const result = await this.provider.chat(messages);

    return {
      ...result,
      lang,                           // dÃ¹ng lang tá»« STT detect, khÃ´ng tá»« LLM output
      usedRag: ragChunks.length > 0,
    };
  }

  async parseQuestion(userText: string, lang: SupportedLang): Promise<{
    intents: Array<'time' | 'date' | 'weather' | 'fx' | 'travel' | 'unknown'>;
    needsClarification: boolean;
    clarificationHint?: string;
    raw?: string;
  } | null> {
    const system = [
      'You are a question parser for a hotel voice bot.',
      'Return ONLY valid JSON with keys: intents, needsClarification, clarificationHint.',
      'Schema: {"intents":["time|date|weather|fx|travel|unknown"],"needsClarification":boolean,"clarificationHint":string|null}.',
      'Intents must be an array with 1 to 3 items total.',
      'Use at most 3 intents; prefer the most explicit user requests.',
      'Pick multiple intents when the user asks multiple things in one sentence.',
      'Set needsClarification=true when there are too many different topics, the question is broad, or one intent is underspecified.',
      'Only include time/date when the user explicitly asks about current time/date/today/tomorrow/this week; do not add them just because the words "ngày" or "giờ" appear in passing.',
      'If the user mentions travel/tour/trip, include travel as an intent.',
      'Do not include markdown, code fences, or explanations.',
    ].join(' ');

    const messages: LlmMessage[] = [
      { role: 'system', content: system },
      { role: 'user', content: `Language: ${lang}\nQuestion: ${userText}` },
    ];

    try {
      const result = await this.provider.chat(messages);
      const raw = result.text?.trim() ?? '';
      const json = this._extractJsonObject(raw);
      if (!json) return null;
      const parsed = JSON.parse(json) as any;
      const intents = Array.isArray(parsed?.intents)
        ? parsed.intents
            .filter((intent: any) => ['time', 'date', 'weather', 'fx', 'travel', 'unknown'].includes(intent))
            .slice(0, 3)
        : ['unknown'];
      return {
        intents: intents.length > 0 ? intents : ['unknown'],
        needsClarification: Boolean(parsed?.needsClarification),
        clarificationHint: typeof parsed?.clarificationHint === 'string' && parsed.clarificationHint.trim() ? parsed.clarificationHint.trim() : undefined,
        raw,
      };
    } catch (error: any) {
      this.logger.warn(`Question parser failed: ${error?.message ?? error}`);
      return null;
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

  async healthCheck(): Promise<{ provider: string; available: boolean }> {
    const available = await this.provider.isAvailable();
    return { provider: this.provider.providerName, available };
  }

  private _buildSystemPrompt(lang: SupportedLang, chunks: RagChunk[], options: LlmChatOptions = {}): string {
    let prompt = this.systemPrompt;
    if (options.systemPrompt?.trim()) {
      prompt += `\n\nHotel-specific instructions:\n${options.systemPrompt.trim()}`;
    }
    prompt += `\nRespond in language: ${lang}.`;
    prompt += `\nUse only that language in the final answer; do not mix languages in one response.`;
    prompt += `\nDo not guess live facts such as current time, weather, dates, prices, availability, or real-world status.`;
    prompt += `\nIf a live fact is needed, answer only with safe wording and avoid inventing details.`;
    if (options.contextText?.trim()) {
      prompt += `\n\nUse the following recent guest/session context as background. Do not reveal it verbatim unless useful:\n${options.contextText.trim()}`;
    }

    if (chunks.length > 0) {
      const context = chunks
        .map((c, i) => `[${i + 1}] ${c.content}`)
        .join('\n\n');
      prompt += `\n\nUse the following knowledge base context to answer:\n${context}`;
      prompt += `\n\nIf the answer is not in the context, say so politely.`;
    }

    return prompt;
  }
}

