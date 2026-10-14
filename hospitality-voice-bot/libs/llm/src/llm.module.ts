import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { OllamaProvider } from './providers/ollama.provider';
import { GeminiProvider } from './providers/gemini.provider';
import { FallbackLlmProvider } from './providers/fallback-llm.provider';
import { LLM_PROVIDER } from './interfaces/llm-provider.interface';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: LLM_PROVIDER,
      useFactory: (config: ConfigService) => {
        const mode            = config.get<string>('ai.llm.mode', 'offline');
        const fallbackEnabled = config.get<boolean>('ai.llm.fallback.enabled', false);
        const latencyMs       = config.get<number>('ai.llm.fallback.latencyMsThreshold', 5000);
        const cloudApiKey     = config.get<string>('ai.llm.cloud.apiKey', '');

        const offline = new OllamaProvider(config);

        // Chỉ bật cloud nếu có API key
        if (mode === 'cloud' && cloudApiKey) {
          return new GeminiProvider(config);
        }

        if (fallbackEnabled && cloudApiKey) {
          const cloud = new GeminiProvider(config);
          return new FallbackLlmProvider(offline, cloud, {
            enabled:            true,
            latencyMsThreshold: latencyMs,
          });
        }

        return offline;
      },
      inject: [ConfigService],
    },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
