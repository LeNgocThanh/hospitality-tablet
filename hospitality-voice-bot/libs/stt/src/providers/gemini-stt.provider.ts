import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { SttResult, SupportedLang } from '@app/shared';
import { ISttProvider } from '../interfaces/stt-provider.interface';

@Injectable()
export class GeminiSttProvider implements ISttProvider {
  readonly providerName = 'gemini-cloud';
  private readonly logger = new Logger(GeminiSttProvider.name);
  private readonly client: GoogleGenerativeAI;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('ai.stt.cloud.apiKey', '');
    this.model = this.config.get<string>('ai.stt.cloud.model', 'gemini-2.0-flash');
    this.client = new GoogleGenerativeAI(apiKey);
  }

  async transcribe(audioBuffer: Buffer, mimeType = 'audio/wav'): Promise<SttResult> {
    const start = Date.now();
    const genModel: any = this.client.getGenerativeModel({ model: this.model });
    const prompt = [
      'Transcribe the attached audio faithfully.',
      'Return only the transcript text, no markdown, no explanation.',
      'Detect the spoken language from the audio.',
    ].join(' ');

    const result = await genModel.generateContent([
      { text: prompt },
      {
        inlineData: {
          data: audioBuffer.toString('base64'),
          mimeType,
        },
      },
    ]);

    const text = result.response.text().trim();
    const durationMs = Date.now() - start;
    const lang = this._detectLang(text);

    this.logger.debug(`Gemini STT: "${text.slice(0, 60)}..." lang=${lang} ${durationMs}ms`);

    return {
      text,
      lang,
      durationMs,
    };
  }

  async isAvailable(): Promise<boolean> {
    if (!this.config.get<string>('ai.stt.cloud.apiKey')) return false;
    try {
      const genModel: any = this.client.getGenerativeModel({ model: this.model });
      await genModel.generateContent('hi');
      return true;
    } catch {
      return false;
    }
  }

  private _detectLang(text: string): SupportedLang {
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\uac00-\ud7af]/.test(text)) return 'ko';
    if (/[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữự]/i.test(text)) return 'vi';
    return 'en';
  }
}
