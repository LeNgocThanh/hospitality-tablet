import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SttService } from './stt.service';
import { WhisperProvider } from './providers/whisper.provider';
import { GeminiSttProvider } from './providers/gemini-stt.provider';
import { FallbackSttProvider } from './providers/fallback-stt.provider';
import { STT_PROVIDER } from './interfaces/stt-provider.interface';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: STT_PROVIDER,
      useFactory: (config: ConfigService) => {
        const mode = config.get<string>('ai.stt.mode', 'offline');
        const cloudProvider = config.get<string>('ai.stt.cloud.provider', 'gemini');
        const cloudApiKey = config.get<string>('ai.stt.cloud.apiKey', '');
        const fallbackEnabled = config.get<boolean>('ai.stt.fallback.enabled', false);

        const offline = new WhisperProvider(config);
        const cloud = cloudApiKey && cloudProvider === 'gemini' ? new GeminiSttProvider(config) : null;

        if (mode === 'cloud' && cloud) {
          return cloud;
        }

        if (mode === 'fallback' && cloud) {
          return new FallbackSttProvider(offline, cloud);
        }

        if (fallbackEnabled && cloud) {
          return new FallbackSttProvider(offline, cloud);
        }

        return offline;
      },
      inject: [ConfigService],
    },
    SttService,
  ],
  exports: [SttService],
})
export class SttModule {}
