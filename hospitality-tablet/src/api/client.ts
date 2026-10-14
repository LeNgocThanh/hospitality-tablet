import axios from 'axios';

import { io, type Socket } from 'socket.io-client';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
export const API_KEY = import.meta.env.VITE_API_KEY ?? '';
export const HOTEL_ID = import.meta.env.VITE_HOTEL_ID ?? 'hotel-demo-01';
export const CTA_AUTO_OPEN_SEC = Number(import.meta.env.VITE_CTA_AUTO_OPEN_SEC ?? 2);
export const BOT_AVATAR_URL = import.meta.env.VITE_BOT_AVATAR_URL ?? '';
export const TABLE_CODE = import.meta.env.VITE_TABLE_CODE ?? '';

export type ApiKeyRoomContext = {
  locationType?: 'room' | 'table' | 'lobby' | 'public';
  roomNumber?: string;
  tableCode?: string;
  displayLabel?: string;
};

export type MiniAppLaunchMode = 'iframe' | 'micro_frontend' | 'external';
export type MiniAppOpenMode = 'modal' | 'full_screen' | 'new_tab' | 'inline';

export type MiniAppCatalog = {
  id: string;
  appKey: string;
  name: string | Record<string, string>;
  description?: string | Record<string, string>;
  icon?: string;
  route?: string;
  url?: string;
  launchMode?: MiniAppLaunchMode;
  openMode?: MiniAppOpenMode;
  supportsIframe?: boolean;
  allowedOrigins?: string[];
  groupKey?: string;
  triggerKeywords?: string[];
  intentKeys?: string[];
  routingPriority?: number;
  statusDomain?: string;
  statusWorkflowKey?: string;
  departmentKeys?: string[];
  fallbackText?: string | Record<string, string>;
  assignmentMode?: string;
  defaultAssigneePolicy?: Record<string, any>;
  terminalStatuses?: string[];
  cancelableStatuses?: string[];
  paymentStatuses?: string[];
  sla?: Record<string, any>;
  notificationRules?: Record<string, any>;
  escalationRules?: Record<string, any>;
  permissions?: Record<string, any>;
  requiredScopes?: Record<string, any>;
  contextSchema?: Record<string, any>;
  eventSchema?: Record<string, any>;
  inboxMapping?: Record<string, any>;
  payment?: Record<string, any>;
  ui?: Record<string, any>;
  metadata?: Record<string, any>;
};

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'X-API-Key': API_KEY },
});

export interface ChatResponse {
  text:      string;
  audioB64:  string;
  lang:      string;
  sessionId: string;
  meta:      {
    usedRag:         boolean;
    ragChunks:       number;
    llmProvider:     string;
    totalDurationMs: number;
    sttDurationMs?:  number;
    userText?:       string;
    ctas?: Array<{
      type: 'video' | 'link' | 'booking' | 'phone' | 'map';
      label?: Record<string, string>;
      url: string;
      icon?: string;
    }>;
  };
}

export interface ConversationMessage {
  id: string;
  hotelId: string;
  sessionId: string;
  lang: string;
  userText?: string | null;
  botText?: string | null;
  llmProvider?: string | null;
  meta?: Record<string, any>;
  createdAt: string;
}

export type SignageContent = {
  id: string;
  hotelId: string;
  title: Record<string, string>;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  thumbnailUrl?: string | null;
  durationSeconds: number;
  priority: number;
  enabled: boolean;
  cta?: {
    type?: 'none' | 'url' | 'service' | 'mini_app';
    label?: Record<string, string>;
    url?: string;
    serviceKey?: string;
    appKey?: string;
    icon?: string;
  } | null;
};

function streamSse(url: string, headers: Record<string, string>, onMessage: (data: any) => void) {
  const controller = new AbortController();
  const decoder = new TextDecoder();
  let buffer = '';
  const read = async () => {
    while (!controller.signal.aborted) {
      try {
        const response = await fetch(url, { headers, signal: controller.signal });
        if (!response.ok || !response.body) throw new Error('SSE unavailable');
        const reader = response.body.getReader();
        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() ?? '';
          chunks.forEach(chunk => {
            const data = chunk.split('\n')
              .filter(line => line.startsWith('data:'))
              .map(line => line.slice(5).trim())
              .join('\n');
            if (!data) return;
            try {
              onMessage(JSON.parse(data));
            } catch {}
          });
        }
      } catch {}
      if (!controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, 3000));
    }
  };
  read();
  return () => controller.abort();
}

function streamConversationSocket(
  payload: { hotelId: string; sessionId?: string },
  auth: { apiKey?: string; token?: string },
  onMessage: (data: any) => void,
  fallback: () => () => void,
) {
  let fallbackStarted = false;
  let fallbackUnsubscribe: (() => void) | undefined;
  const socket: Socket = io(`${API_URL}/conversation-realtime`, {
    auth,
    reconnectionAttempts: 3,
    transports: ['websocket', 'polling'],
  });
  const startFallback = () => {
    if (fallbackStarted) return;
    fallbackStarted = true;
    fallbackUnsubscribe = fallback();
    socket.disconnect();
  };
  socket.on('connect', () => {
    socket.emit('conversation.subscribe', payload, (response: any) => {
      if (!response?.ok) startFallback();
    });
  });
  socket.on('conversation.event', event => {
    if (event?.type === 'conversation' && event.data) onMessage(event.data);
  });
  socket.on('connect_error', startFallback);
  socket.on('error', startFallback);
  return () => {
    socket.disconnect();
    fallbackUnsubscribe?.();
  };
}

export const chatApi = {
  // Text chat
  sendText: (text: string, sessionId: string, lang?: string) =>
    api.post<ChatResponse>('/v1/chat', {
      text, sessionId, hotelId: HOTEL_ID, preferredLang: lang,
    }),

  // Audio upload
  sendAudio: (audioBlob: Blob, sessionId: string) => {
    const form = new FormData();
    form.append('file', audioBlob, 'audio.wav');
    form.append('sessionId', sessionId);
    form.append('hotelId', HOTEL_ID);
    return api.post<ChatResponse>('/v1/chat/audio', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  clearSession: (sessionId: string) =>
    api.delete(`/v1/session/${sessionId}`),

  markIdle: (sessionId: string) =>
    api.post(`/v1/session/${sessionId}/idle`),

  closeSession: (sessionId: string, reason = 'manual') =>
    api.post(`/v1/session/${sessionId}/close`, { reason }),

  submitSurvey: (sessionId: string, payload: { score?: number; label?: string; comment?: string }) =>
    api.post(`/v1/session/${sessionId}/survey`, payload),
};

export const hotelApi = {
  profile: () => api.get<{ id: string; slug: string; name: string; supportedLangs: string[]; routingPriorities?: Record<string, number> }>('/v1/hotel/profile'),
  context: () => api.get<{ hotelId?: string; apiKeyId?: string; apiKeyLabel?: string; apiKeyType?: string; context?: ApiKeyRoomContext }>('/v1/hotel/context'),
  miniApps: () => api.get<MiniAppCatalog[]>('/v1/hotel/mini-apps'),
  miniAppSessionToken: (appKey: string, payload: { sessionId?: string; preferredLang?: string; context?: Record<string, any> }) =>
    api.post<{
      token: string;
      tokenType: string;
      expiresInSec: number;
      appKey: string;
      hotelId?: string;
      sessionId?: string;
      preferredLang?: string;
      context?: Record<string, any>;
    }>(`/v1/hotel/mini-apps/${appKey}/session-token`, payload),
  services: () => api.get('/v1/hotel/services'),
  service: (serviceKey: string) => api.get(`/v1/hotel/services/${serviceKey}`),
  openService: (serviceKey: string, payload: { sessionId?: string; userText?: string; trigger?: string }) =>
    api.post(`/v1/hotel/services/${serviceKey}/open`, payload),
  submitService: (serviceKey: string, payload: { payload?: Record<string, any>; sessionId?: string }) =>
    api.post(`/v1/hotel/services/${serviceKey}/submit`, payload),
  myActiveServiceSubmissions: (sessionId?: string) =>
    api.get('/v1/hotel/service-submissions/my-active', { params: { sessionId } }),
  myRecentServiceSubmissions: (sessionId?: string, endedDays = 2) =>
    api.get('/v1/hotel/service-submissions/my-recent', { params: { sessionId, endedDays } }),
  myRecentActivities: (params: { sessionId?: string; tableCode?: string; endedDays?: number }) =>
    api.get('/v1/hotel/activities/my-recent', { params }),
  mySessionConversations: (sessionId: string, limit = 100) =>
    api.get<{ items: ConversationMessage[]; total: number; page: number; limit: number; pages: number }>('/v1/hotel/conversations/my-session', { params: { sessionId, limit } }),
  signage: () =>
    api.get<{ settings: { idleTimeoutSeconds: number }; items: SignageContent[] }>('/v1/hotel/signage'),
  logSignageEvent: (id: string, payload: { event: 'signage_shown' | 'signage_dismissed' | 'signage_cta_clicked'; sessionId?: string; lang?: string; dismissReason?: string; visibleDurationMs?: number }) =>
    api.post(`/v1/hotel/signage/${id}/events`, payload),
  streamMySessionConversations: (sessionId: string, onMessage: (message: ConversationMessage) => void) => {
    const params = new URLSearchParams({ sessionId });
    const fallback = () => streamSse(`${API_URL}/v1/hotel/conversations/my-session/stream?${params.toString()}`, { 'X-API-Key': API_KEY }, onMessage);
    return streamConversationSocket({ hotelId: HOTEL_ID, sessionId }, { apiKey: API_KEY }, onMessage, fallback);
  },
  cancelServiceSubmission: (id: string, reason?: string) =>
    api.patch(`/v1/hotel/service-submissions/${id}/cancel`, { reason }),
  cancelLaundryOrder: (id: string, payload: { sessionId?: string; reason?: string }) =>
    api.patch(`/v1/hotel/laundry-orders/${id}/cancel`, payload),
  cancelTransportRequest: (id: string, payload: { sessionId?: string; reason?: string }) =>
    api.patch(`/v1/hotel/transport-requests/${id}/cancel`, payload),
  cancelLostFoundCase: (id: string, payload: { sessionId?: string; reason?: string }) =>
    api.patch(`/v1/lost-found/cases/${id}/cancel`, payload),
};

