import { Injectable, Logger } from '@nestjs/common';
import { SttResult } from '@app/shared';
import { ISttProvider } from '../interfaces/stt-provider.interface';

@Injectable()
export class FallbackSttProvider implements ISttProvider {
  readonly providerName: string;
  private readonly logger = new Logger(FallbackSttProvider.name);

  constructor(
    private readonly primary: ISttProvider,
    private readonly fallback: ISttProvider,
  ) {
    this.providerName = `${primary.providerName}→${fallback.providerName}`;
  }

  async transcribe(audioBuffer: Buffer, mimeType?: string): Promise<SttResult> {
    try {
      return await this.primary.transcribe(audioBuffer, mimeType);
    } catch (error) {
      this.logger.warn(`Primary STT failed, falling back: ${error.message}`);
      return await this.fallback.transcribe(audioBuffer, mimeType);
    }
  }

  async isAvailable(): Promise<boolean> {
    return (await this.primary.isAvailable()) || (await this.fallback.isAvailable());
  }
}
