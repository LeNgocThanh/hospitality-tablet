import { Logger } from '@nestjs/common';
import { TtsResult, SupportedLang } from '@app/shared';
import { ITtsProvider } from '../interfaces/tts-provider.interface';

export class FallbackTtsProvider implements ITtsProvider {
  readonly providerName: string;
  private readonly logger = new Logger(FallbackTtsProvider.name);

  private failCount    = 0;
  private lastFailTime = 0;
  private readonly CIRCUIT_OPEN_MS = 60_000;
  private readonly MAX_FAILS       = 3;

  constructor(
    private readonly primary:  ITtsProvider,
    private readonly fallback: ITtsProvider,
  ) {
    this.providerName = `${primary.providerName}→${fallback.providerName}`;
  }

  async synthesize(text: string, lang: SupportedLang, speed = 1.0): Promise<TtsResult> {
    if (this._isCircuitOpen()) {
      this.logger.warn(`TTS circuit open — using ${this.fallback.providerName}`);
      return this.fallback.synthesize(text, lang, speed);
    }

    try {
      const result   = await this.primary.synthesize(text, lang, speed);
      this.failCount = 0;
      return result;
    } catch (err) {
      this.logger.warn(`Primary TTS failed: ${err.message} → fallback to ${this.fallback.providerName}`);
      this.failCount++;
      this.lastFailTime = Date.now();
      return this.fallback.synthesize(text, lang, speed);
    }
  }

  async isAvailable(): Promise<boolean> {
    const [p, f] = await Promise.all([
      this.primary.isAvailable(),
      this.fallback.isAvailable(),
    ]);
    return p || f;
  }

  private _isCircuitOpen(): boolean {
    if (this.failCount < this.MAX_FAILS) return false;
    if (Date.now() - this.lastFailTime > this.CIRCUIT_OPEN_MS) {
      this.failCount = 0;
      return false;
    }
    return true;
  }
}
