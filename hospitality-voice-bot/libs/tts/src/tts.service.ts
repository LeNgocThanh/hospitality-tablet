import { Inject, Injectable, Logger } from '@nestjs/common';
import { SupportedLang, TtsResult } from '@app/shared';
import { ITtsProvider, TTS_PROVIDER } from './interfaces/tts-provider.interface';

@Injectable()
export class TtsService {
  private readonly logger = new Logger(TtsService.name);

  constructor(
    @Inject(TTS_PROVIDER) private readonly provider: ITtsProvider,
  ) {}

  async synthesize(text: string, lang: SupportedLang, speed = 1.0): Promise<TtsResult> {
    const normalizedText = this._sanitizeForTts(text, lang);
    this.logger.log(`Synthesizing ${normalizedText.length} chars [${lang}] via ${this.provider.providerName}`);
    try {
      return await this.provider.synthesize(normalizedText, lang, speed);
    } catch (err) {
      this.logger.error(`TTS failed: ${err.message}`);
      throw err;
    }
  }

  async healthCheck(): Promise<{ provider: string; available: boolean }> {
    const available = await this.provider.isAvailable();
    return { provider: this.provider.providerName, available };
  }

  private _sanitizeForTts(text: string, lang: SupportedLang): string {
    const normalizedLang = String(lang || 'en').toLowerCase().split('-')[0];
    const punctuationPattern = normalizedLang === 'en' ? /[^\p{L}\p{N}\s.,!?;:'"()-]/gu : /[^\p{L}\p{N}\s.,!?;:'"()-]/gu;
    return text
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\b[\w.-]+@[\w.-]+\.\w+\b/g, ' ')
      .replace(/[#*_`~<>[\]{}|\\]/g, ' ')
      .replace(punctuationPattern, ' ')
      .replace(/[.]{2,}/g, '.')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([.,!?;:])/g, '$1')
      .trim();
  }
}
