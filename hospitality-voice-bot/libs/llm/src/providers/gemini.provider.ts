import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from '@google/generative-ai';
import { LlmMessage, LlmResult, SupportedLang } from '@app/shared';
import { ILlmProvider } from '../interfaces/llm-provider.interface';

@Injectable()
export class GeminiProvider implements ILlmProvider {
  readonly providerName = 'gemini-cloud';
  private readonly logger = new Logger(GeminiProvider.name);
  private readonly client: GoogleGenerativeAI;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    const apiKey  = this.config.get<string>('ai.llm.cloud.apiKey');
    this.model    = this.config.get<string>('ai.llm.cloud.model');
    this.client   = new GoogleGenerativeAI(apiKey);
  }

  async chat(messages: LlmMessage[]): Promise<LlmResult> {
    const start = Date.now();

    const genModel = this.client.getGenerativeModel({
      model: this.model,
      safetySettings: [
        { category: HarmCategory.HARM_CATEGORY_HARASSMENT,        threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,       threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
        { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
      ],
    });

    // Tách system prompt ra khỏi history
    const systemMsg  = messages.find(m => m.role === 'system');
    const chatMsgs   = messages.filter(m => m.role !== 'system');

    // Gemini dùng "model" thay vì "assistant"
    const history = chatMsgs.slice(0, -1).map(m => ({
      role:  m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const lastMsg = chatMsgs[chatMsgs.length - 1];

    const chat = genModel.startChat({
      history,
      systemInstruction: systemMsg?.content,
    });

    const result   = await chat.sendMessage(lastMsg.content);
    const text     = result.response.text().trim();
    const durationMs = Date.now() - start;

    this.logger.debug(`Gemini: "${text.slice(0, 60)}..." ${durationMs}ms`);

    return {
      text,
      lang:      this._detectLang(text),
      usedRag:   false,
      provider:  'gemini',
    };
  }

  async isAvailable(): Promise<boolean> {
    if (!this.config.get<string>('ai.llm.cloud.apiKey')) return false;
    try {
      const m = this.client.getGenerativeModel({ model: this.model });
      await m.generateContent('hi');
      return true;
    } catch {
      return false;
    }
  }

  private _detectLang(text: string): SupportedLang {
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\uac00-\ud7af]/.test(text)) return 'ko';
    if (/[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắặẹẻẽếềệ]/i.test(text)) return 'vi';
    return 'en';
  }
}
