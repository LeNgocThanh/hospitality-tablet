import { Inject, Injectable, Logger } from '@nestjs/common';
import { SttResult } from '@app/shared';
import { ISttProvider, STT_PROVIDER } from './interfaces/stt-provider.interface';

@Injectable()
export class SttService {
  private readonly logger = new Logger(SttService.name);

  constructor(
    @Inject(STT_PROVIDER) private readonly provider: ISttProvider,
  ) {}

  async transcribe(audioBuffer: Buffer, mimeType?: string): Promise<SttResult> {
    this.logger.log(
      `Transcribing ${(audioBuffer.length / 1024).toFixed(1)}KB via ${this.provider.providerName}`,
    );

    try {
      return await this.provider.transcribe(audioBuffer, mimeType);
    } catch (err) {
      this.logger.error(`STT failed: ${err.message}`);
      throw err;
    }
  }

  async healthCheck(): Promise<{ provider: string; available: boolean }> {
    const available = await this.provider.isAvailable();
    return { provider: this.provider.providerName, available };
  }
}
