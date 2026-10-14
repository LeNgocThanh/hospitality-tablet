import { registerAs } from '@nestjs/config';

// ─── AI Services Config ───────────────────────────────────────────────────────

export const aiConfig = registerAs('ai', () => ({
  stt: {
    mode: process.env.STT_MODE || 'offline',          // offline | cloud
    offline: {
      baseUrl: process.env.STT_OFFLINE_URL || 'http://faster-whisper:8000',
      model: process.env.STT_MODEL || 'large-v3',
    },
    cloud: {
      provider: process.env.STT_CLOUD_PROVIDER || 'gemini',
      apiKey: process.env.STT_CLOUD_API_KEY || '',
      model: process.env.STT_CLOUD_MODEL || 'gemini-2.0-flash',
    },
    fallback: {
      enabled: process.env.STT_FALLBACK_ENABLED === 'true',
      gpuUtilThreshold: parseInt(process.env.STT_FALLBACK_GPU_UTIL || '90'),
      latencyMsThreshold: parseInt(process.env.STT_FALLBACK_LATENCY_MS || '3000'),
    },
  },

  tts: {
    mode: process.env.TTS_MODE || 'offline',          // offline | cloud
    offline: {
      baseUrl: process.env.TTS_OFFLINE_URL || 'http://piper-tts:5500',
      defaultVoices: {
        vi: process.env.TTS_VOICE_VI || 'vi_VN-vais1000-medium',
        en: process.env.TTS_VOICE_EN || 'en_US-lessac-medium',
        zh: process.env.TTS_VOICE_ZH || 'zh_CN-huayan-medium',
        ja: process.env.TTS_VOICE_JA || 'ja_JP-kokoro-medium',
        ko: process.env.TTS_VOICE_KO || 'ko_KR-kss-medium',
      },
    },
    cloud: {
      provider: process.env.TTS_CLOUD_PROVIDER || 'azure',
      apiKey: process.env.TTS_CLOUD_API_KEY || '',
      region: process.env.TTS_CLOUD_REGION || 'southeastasia',
    },
  },

  llm: {
    mode: process.env.LLM_MODE || 'offline',          // offline | cloud
    offline: {
      baseUrl: process.env.LLM_OFFLINE_URL || 'http://ollama:11434',
      model: process.env.LLM_MODEL || 'qwen2.5:7b',
      embedModel: process.env.EMBED_MODEL || 'bge-m3',
    },
    cloud: {
      provider: process.env.LLM_CLOUD_PROVIDER || 'gemini',
      apiKey: process.env.LLM_CLOUD_API_KEY || '',
      model: process.env.LLM_CLOUD_MODEL || 'gemini-1.5-flash',
    },
    fallback: {
      enabled: process.env.LLM_FALLBACK_ENABLED === 'true',
      latencyMsThreshold: parseInt(process.env.LLM_FALLBACK_LATENCY_MS || '5000'),
    },
    systemPrompt: process.env.LLM_SYSTEM_PROMPT ||
      'You are a helpful hospitality assistant. Always respond in the same language as the user. Be concise and professional.',
  },

  rag: {
    qdrant: {
      url: process.env.QDRANT_URL || 'http://qdrant:6333',
      collectionName: process.env.QDRANT_COLLECTION || 'hospitality_kb',
      internalCollectionName: process.env.QDRANT_INTERNAL_COLLECTION || `${process.env.QDRANT_COLLECTION || 'hospitality_kb'}_internal`,
      topK: parseInt(process.env.RAG_TOP_K || '4'),
      scoreThreshold: parseFloat(process.env.RAG_SCORE_THRESHOLD || '0.6'),
    },
  },
}));

// ─── App Config ───────────────────────────────────────────────────────────────

export const appConfig = registerAs('app', () => ({
  port: parseInt(process.env.PORT || '3000'),
  nodeEnv: process.env.NODE_ENV || 'development',
}));

// ─── Session Config ───────────────────────────────────────────────────────────

export const sessionConfig = registerAs('session', () => ({
  redisUrl: process.env.REDIS_URL || '',  // kosong = dùng in-memory
  ttlSec:   parseInt(process.env.SESSION_TTL_SEC || '1800'),
}));

// ─── Auth Config ──────────────────────────────────────────────────────────────

export const authConfig = registerAs('auth', () => ({
  jwtSecret:        process.env.JWT_SECRET || 'change-me-in-production',
  jwtExpiresIn:     process.env.JWT_EXPIRES_IN || '24h',
  adminUsername:    process.env.ADMIN_USERNAME || 'admin',
  adminPassword:    process.env.ADMIN_PASSWORD || 'change-me',
  // API keys cho tablet — comma-separated
  // Format: "key1:hotel-id-1,key2:hotel-id-2"
  apiKeys:          process.env.API_KEYS || '',
}));
