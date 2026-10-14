import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { LlmMessage, LlmResult, SupportedLang } from '@app/shared';
import { ILlmProvider } from '../interfaces/llm-provider.interface';

@Injectable()
export class OllamaProvider implements ILlmProvider {
  readonly providerName = 'ollama-offline';
  private readonly logger = new Logger(OllamaProvider.name);
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    const baseUrl = this.config.get<string>('ai.llm.offline.baseUrl');
    this.model    = this.config.get<string>('ai.llm.offline.model');

    // Ollama expose OpenAI-compatible API tại /v1
    this.client = new OpenAI({
      baseURL: `${baseUrl}/v1`,
      apiKey: 'ollama',   // Ollama không cần key thật
    });
  }

  async chat(messages: LlmMessage[]): Promise<LlmResult> {
    const start = Date.now();

    const completion = await this.client.chat.completions.create({
      model: this.model,
      messages,
      temperature: 0.7,
      max_tokens: 512,
    });

    const text    = completion.choices[0]?.message?.content?.trim() ?? '';
    const durationMs = Date.now() - start;

    // Detect ngôn ngữ từ response (đơn giản — Whisper đã detect trước rồi)
    const lang = this._detectLang(text);

    this.logger.debug(`LLM: ${text.slice(0, 60)}... ${durationMs}ms`);

    return {
      text,
      lang,
      usedRag: false,   // sẽ được set bởi LlmService
      tokensUsed: completion.usage?.total_tokens,
      provider: 'ollama',
      model: this.model,
    };
  }

  async isAvailable(): Promise<boolean> {
    try {
      const res = await this.client.models.list();
      return res.data.length > 0;
    } catch {
      return false;
    }
  }

  private _detectLang(text: string): SupportedLang {
    // Heuristic đơn giản — trong thực tế Whisper đã detect từ input rồi
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\uac00-\ud7af]/.test(text)) return 'ko';
    if (/[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắặẹẻẽếềệ]/i.test(text)) return 'vi';
    return 'en';
  }
}
