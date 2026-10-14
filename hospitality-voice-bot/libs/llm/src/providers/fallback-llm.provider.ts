import { Logger } from '@nestjs/common';
import { LlmMessage, LlmResult } from '@app/shared';
import { ILlmProvider } from '../interfaces/llm-provider.interface';

export interface FallbackOptions {
  latencyMsThreshold: number;   // switch nếu offline > Xms
  enabled:            boolean;
}

/**
 * Wrap 2 providers: primary (offline) + fallback (cloud)
 * Logic:
 *  1. Luôn thử primary trước
 *  2. Nếu primary throw lỗi → dùng fallback
 *  3. Nếu primary quá chậm (> threshold) → lần sau dùng fallback tạm thời
 */
export class FallbackLlmProvider implements ILlmProvider {
  readonly providerName: string;
  private readonly logger = new Logger(FallbackLlmProvider.name);

  // Circuit breaker đơn giản
  private failCount      = 0;
  private lastFailTime   = 0;
  private readonly CIRCUIT_OPEN_MS = 60_000;   // 1 phút sau fail → thử lại primary
  private readonly MAX_FAILS       = 3;

  constructor(
    private readonly primary:  ILlmProvider,
    private readonly fallback: ILlmProvider,
    private readonly opts:     FallbackOptions,
  ) {
    this.providerName = `${primary.providerName}→${fallback.providerName}`;
  }

  async chat(messages: LlmMessage[]): Promise<LlmResult> {
    if (!this.opts.enabled) {
      return this.primary.chat(messages);
    }

    // Circuit open → dùng fallback ngay
    if (this._isCircuitOpen()) {
      this.logger.warn(`Circuit open — using fallback: ${this.fallback.providerName}`);
      return this.fallback.chat(messages);
    }

    const start = Date.now();
    try {
      const result    = await this._withTimeout(
        this.primary.chat(messages),
        this.opts.latencyMsThreshold,
      );
      this.failCount  = 0;   // reset on success
      return result;
    } catch (err) {
      const isTimeout = err.message === 'LLM_TIMEOUT';
      this.logger.warn(
        `Primary LLM ${isTimeout ? 'timed out' : 'failed'} (${Date.now() - start}ms) → falling back to ${this.fallback.providerName}`,
      );

      this.failCount++;
      this.lastFailTime = Date.now();

      return this.fallback.chat(messages);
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
    const elapsed = Date.now() - this.lastFailTime;
    if (elapsed > this.CIRCUIT_OPEN_MS) {
      this.failCount = 0;   // half-open: thử lại primary
      return false;
    }
    return true;
  }

  private _withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return Promise.race([
      promise,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error('LLM_TIMEOUT')), ms),
      ),
    ]);
  }
}
