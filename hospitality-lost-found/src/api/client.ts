import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();

export const API_URL = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
export const API_KEY = runtimeParams.get('apiKey') || runtimeParams.get('xApiKey') || runtimeParams.get('key') || import.meta.env.VITE_API_KEY || '';
const MINI_APP_TOKEN = runtimeParams.get('miniAppToken') || '';
const MINI_APP_TOKEN_TYPE = runtimeParams.get('miniAppTokenType') || 'Bearer';
export const RUNTIME_SESSION_ID = runtimeParams.get('sessionId') || import.meta.env.VITE_SESSION_ID || '';
export const RUNTIME_LANG = runtimeParams.get('lang') || import.meta.env.VITE_LANG || 'vi';
export const RUNTIME_HOTEL_ID = runtimeParams.get('hotelId') || '';
export const RUNTIME_APP_KEY = runtimeParams.get('appKey') || 'lost_found';
export const RUNTIME_SOURCE = runtimeParams.get('source') || 'tablet';
export const RUNTIME_SOURCE_TABLET_LABEL = runtimeParams.get('sourceTabletLabel') || runtimeParams.get('apiKeyLabel') || '';
export const DEFAULT_ROOM_NUMBER = runtimeParams.get('roomNumber') || import.meta.env.VITE_ROOM_NUMBER || '';

export type LostFoundMedia = {
  type: 'image' | 'video';
  url: string;
  publicId?: string;
  resourceType?: 'image' | 'video' | 'raw' | 'auto' | string;
  format?: string;
  bytes?: number;
  originalName?: string;
};

export type LostFoundCase = {
  id: string;
  hotelId: string;
  caseCode: string;
  type: 'lost_report' | 'found_item';
  status: string;
  guestName?: string;
  guestPhone?: string;
  guestEmail?: string;
  roomNumber?: string;
  locationType?: string;
  locationText?: string;
  itemCategory?: string;
  itemName?: string;
  description?: string;
  lostAt?: string;
  foundAt?: string;
  attachments?: LostFoundMedia[];
  storageStatus?: string;
  storageCode?: string;
  storageSlot?: string;
  storageNote?: string;
  storedAt?: string;
  releasedAt?: string;
  metadata?: Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
};

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    ...(MINI_APP_TOKEN ? { Authorization: `${MINI_APP_TOKEN_TYPE} ${MINI_APP_TOKEN}` } : API_KEY ? { 'X-API-Key': API_KEY } : {}),
  },
});

api.interceptors.request.use(config => {
  if (MINI_APP_TOKEN) config.headers.Authorization = `${MINI_APP_TOKEN_TYPE} ${MINI_APP_TOKEN}`;
  else if (API_KEY) config.headers['X-API-Key'] = API_KEY;
  return config;
});

export const lostFoundApi = {
  uploadMedia: (file: File, resourceType?: 'image' | 'video' | 'raw' | 'auto') => {
    const form = new FormData();
    form.append('file', file);
    if (resourceType) form.append('resourceType', resourceType);
    return api.post<LostFoundMedia>('/v1/lost-found/media/upload', form);
  },
  deleteMedia: (data: { publicId: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' | string }) =>
    api.post<{ success: boolean; result: string }>('/v1/lost-found/media/delete', data),
  createCase: (data: Partial<LostFoundCase> & { sessionId?: string }) =>
    api.post<LostFoundCase>('/v1/lost-found/cases', data),
  recentCases: (sessionId?: string) =>
    api.get<LostFoundCase[]>('/v1/lost-found/cases/recent', { params: { sessionId } }),
  getCase: (id: string, sessionId?: string) =>
    api.get<LostFoundCase>(`/v1/lost-found/cases/${id}`, { params: { sessionId } }),
  cancelCase: (id: string, data: { sessionId?: string; reason?: string }) =>
    api.patch<LostFoundCase>(`/v1/lost-found/cases/${id}/cancel`, data),
};
