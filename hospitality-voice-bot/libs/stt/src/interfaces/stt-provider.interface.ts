import { SttResult } from '@app/shared';

export interface ISttProvider {
  transcribe(audioBuffer: Buffer, mimeType?: string): Promise<SttResult>;
  isAvailable(): Promise<boolean>;
  readonly providerName: string;
}

export const STT_PROVIDER = 'STT_PROVIDER';
