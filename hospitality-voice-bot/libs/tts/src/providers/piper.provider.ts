import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { TtsResult, SupportedLang } from '@app/shared';
import { ITtsProvider } from '../interfaces/tts-provider.interface';

@Injectable()
export class PiperProvider implements ITtsProvider {
  readonly providerName = 'piper-offline';
  private readonly logger = new Logger(PiperProvider.name);
  private readonly baseUrl: string;
  private readonly defaultVoices: Record<string, string>;

  constructor(private readonly config: ConfigService) {
    this.baseUrl      = this.config.get<string>('ai.tts.offline.baseUrl');
    this.defaultVoices = this.config.get('ai.tts.offline.defaultVoices');
  }

  async synthesize(text: string, lang: SupportedLang, speed = 1.0): Promise<TtsResult> {
    const start = Date.now();
    const voice = this._resolveVoice(lang);

    const response = await axios.post(
      `${this.baseUrl}/synthesize/b64`,
      { text, lang: this._normalizeLang(lang), voice, speed },
      { timeout: 30_000 },
    );

    const durationMs = Date.now() - start;
    this.logger.debug(`TTS: ${text.slice(0, 40)}... lang=${lang} voice=${voice} ${durationMs}ms`);

    return {
      audioB64:   response.data.audio_b64,
      format:     'wav',
      sampleRate: response.data.sample_rate ?? 22050,
      voice:      response.data.voice ?? voice,
      provider:   'piper',
    };
  }

  async isAvailable(): Promise<boolean> {
    try {
      await axios.get(`${this.baseUrl}/health`, { timeout: 3_000 });
      return true;
    } catch {
      return false;
    }
  }

  private _resolveVoice(lang: SupportedLang): string {
    const normalized = this._normalizeLang(lang);
    const mapped = this.defaultVoices[normalized];
    if (mapped && mapped.trim()) return mapped.trim();

    const fallback = this.defaultVoices.en?.trim();
    this.logger.warn(`No Piper voice mapped for lang=${normalized}; falling back to ${fallback ?? 'default English voice'}`);
    return fallback ?? 'en_US-lessac-medium';
  }

  private _normalizeLang(lang: SupportedLang): string {
    return String(lang || 'en').toLowerCase().split('-')[0];
  }
}
