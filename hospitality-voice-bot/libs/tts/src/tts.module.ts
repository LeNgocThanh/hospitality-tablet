import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TtsService } from './tts.service';
import { PiperProvider } from './providers/piper.provider';
import { AzureTtsProvider } from './providers/azure-tts.provider';
import { FallbackTtsProvider } from './providers/fallback-tts.provider';
import { TTS_PROVIDER } from './interfaces/tts-provider.interface';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: TTS_PROVIDER,
      useFactory: (config: ConfigService) => {
        const mode        = config.get<string>('ai.tts.mode', 'offline');
        const cloudApiKey = config.get<string>('ai.tts.cloud.apiKey', '');

        const offline = new PiperProvider(config);

        if (mode === 'cloud' && cloudApiKey) {
          return new AzureTtsProvider(config);
        }

        // Offline primary + Azure fallback (nếu có key)
        if (cloudApiKey) {
          const cloud = new AzureTtsProvider(config);
          return new FallbackTtsProvider(offline, cloud);
        }

        return offline;
      },
      inject: [ConfigService],
    },
    TtsService,
  ],
  exports: [TtsService],
})
export class TtsModule {}
