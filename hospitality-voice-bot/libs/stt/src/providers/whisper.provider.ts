import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import FormData from 'form-data';
import axios from 'axios';
import { SttResult, SupportedLang } from '@app/shared';
import { ISttProvider } from '../interfaces/stt-provider.interface';

@Injectable()
export class WhisperProvider implements ISttProvider {
  readonly providerName = 'whisper-offline';
  private readonly logger = new Logger(WhisperProvider.name);
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = this.config.get<string>('ai.stt.offline.baseUrl');
    this.model   = this.config.get<string>('ai.stt.offline.model');
  }

  async transcribe(audioBuffer: Buffer, mimeType = 'audio/wav'): Promise<SttResult> {
    const start = Date.now();

    const form = new FormData();
    form.append('file', audioBuffer, {
      filename: 'audio.wav',
      contentType: mimeType,
    });
    form.append('model', this.model);
    form.append('response_format', 'verbose_json');  // để lấy language detect

    const response = await axios.post(
      `${this.baseUrl}/v1/audio/transcriptions`,
      form,
      { headers: form.getHeaders(), timeout: 30_000 },
    );

    const data = response.data;
    const durationMs = Date.now() - start;

    this.logger.debug(
      `STT: "${data.text?.slice(0, 50)}..." lang=${data.language} ${durationMs}ms`,
    );

    return {
      text: data.text?.trim() ?? '',
      lang: (data.language ?? 'vi') as SupportedLang,
      confidence: data.segments?.[0]?.avg_logprob
        ? Math.exp(data.segments[0].avg_logprob)
        : undefined,
      durationMs,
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
}
