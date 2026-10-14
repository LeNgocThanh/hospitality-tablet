import { TtsResult, SupportedLang } from '@app/shared';

export interface ITtsProvider {
  synthesize(text: string, lang: SupportedLang, speed?: number): Promise<TtsResult>;
  isAvailable(): Promise<boolean>;
  readonly providerName: string;
}

export const TTS_PROVIDER = 'TTS_PROVIDER';
