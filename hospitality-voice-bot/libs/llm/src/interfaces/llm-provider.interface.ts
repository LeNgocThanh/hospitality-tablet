import { LlmMessage, LlmResult } from '@app/shared';

export interface ILlmProvider {
  chat(messages: LlmMessage[]): Promise<LlmResult>;
  isAvailable(): Promise<boolean>;
  readonly providerName: string;
}

export const LLM_PROVIDER = 'LLM_PROVIDER';
