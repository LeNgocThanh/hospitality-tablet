// ─── Language ────────────────────────────────────────────────────────────────

export type SupportedLang = 'vi' | 'en' | 'zh' | 'ja' | 'ko' | 'fr' | 'de';

// ─── STT ─────────────────────────────────────────────────────────────────────

export interface SttResult {
  text: string;
  lang: SupportedLang;
  confidence?: number;
  durationMs?: number;
}

// ─── LLM ─────────────────────────────────────────────────────────────────────

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmResult {
  text: string;
  lang: SupportedLang;
  usedRag: boolean;
  tokensUsed?: number;
  provider: 'ollama' | 'openai' | 'gemini';
  model?: string;
}

// ─── RAG ─────────────────────────────────────────────────────────────────────

export interface RagChunk {
  content: string;
  score: number;
  category: string;
  lang: SupportedLang;
  documentId: string;
}

export interface RagResult {
  chunks: RagChunk[];
  contextText: string;
}

// ─── TTS ─────────────────────────────────────────────────────────────────────

export interface TtsResult {
  audioB64: string;
  format: 'wav' | 'mp3';
  sampleRate: number;
  voice: string;
  provider: 'piper' | 'azure' | 'elevenlabs';
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

export interface VoiceChatRequest {
  audioB64?: string;          // audio từ client (base64)
  text?: string;              // hoặc text trực tiếp (text chat mode)
  sessionId: string;
  hotelId: string;
  preferredLang?: SupportedLang;
  apiKeyId?: string;
  apiKeyLabel?: string;
  apiKeyType?: string;
  apiKeyScopes?: string[];
  apiKeyContext?: Record<string, any>;
}

export interface VoiceChatResponse {
  text: string;               // text trả lời
  audioB64: string;           // audio TTS (base64 WAV)
  lang: SupportedLang;
  sessionId: string;
  meta: {
    sttDurationMs?: number;
    llmProvider: string;
    llmModel?: string;
    botMode?: BotOperationMode;
    senderType?: 'ai' | 'ai_draft' | 'staff' | 'system';
    handoffRequired?: boolean;
    handoffReason?: string;
    usedRag: boolean;
    ragChunks: number;
    ttsDurationMs?: number;
    totalDurationMs: number;
    userText?: string;
    ctas?: Array<{
      type: 'video' | 'link' | 'booking' | 'phone' | 'map';
      label?: Record<string, string>;
      url: string;
      icon?: string;
    }>;
    matchedScenarios?: string[];
  };
}

export type BotOperationMode = 'ai_full' | 'human_full' | 'hybrid_forms_auto' | 'ai_suggest_human_approve';
