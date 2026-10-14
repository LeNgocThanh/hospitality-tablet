import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();

export const API_URL = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
export const API_KEY = runtimeParams.get('apiKey') || runtimeParams.get('xApiKey') || runtimeParams.get('key') || import.meta.env.VITE_API_KEY || '';
const MINI_APP_TOKEN = runtimeParams.get('miniAppToken') || '';
const MINI_APP_TOKEN_TYPE = runtimeParams.get('miniAppTokenType') || 'Bearer';
export const RUNTIME_SESSION_ID = runtimeParams.get('sessionId') || import.meta.env.VITE_SESSION_ID || '';
export const RUNTIME_LANG = runtimeParams.get('lang') || import.meta.env.VITE_LANG || 'vi';
export const RUNTIME_HOTEL_ID = runtimeParams.get('hotelId') || '';
export const RUNTIME_APP_KEY = runtimeParams.get('appKey') || 'maintenance';
export const RUNTIME_SOURCE = runtimeParams.get('source') || 'tablet';
export const RUNTIME_SOURCE_TABLET_LABEL = runtimeParams.get('sourceTabletLabel') || runtimeParams.get('apiKeyLabel') || '';
export const RUNTIME_TABLE_CODE = runtimeParams.get('tableCode') || runtimeParams.get('table') || '';
export const DEFAULT_ROOM_NUMBER = runtimeParams.get('roomNumber') || import.meta.env.VITE_ROOM_NUMBER || '';

export type MaintenanceCategory = {
  id: string;
  key: string;
  name: string | Record<string, string>;
  description?: string | Record<string, string>;
  icon?: string;
  priority?: number;
  enabled?: boolean;
};

export type MaintenanceMedia = {
  type: 'image' | 'video';
  url: string;
  publicId?: string;
  resourceType?: 'image' | 'video' | 'raw' | 'auto' | string;
  format?: string;
  bytes?: number;
  originalName?: string;
};

export type MaintenanceTicket = {
  id: string;
  hotelId: string;
  ticketCode: string;
  categoryId?: string;
  title: string | Record<string, string>;
  description?: string;
  severity: 'low' | 'medium' | 'high' | 'urgent';
  locationType: 'room' | 'public_area' | 'restaurant' | 'back_of_house' | 'other';
  roomNumber?: string;
  area?: string;
  assetCode?: string;
  reporterName?: string;
  reporterPhone?: string;
  status: string;
  attachments?: MaintenanceMedia[];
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

export const maintenanceApi = {
  catalog: () => api.get<{ categories: MaintenanceCategory[] }>('/v1/maintenance/catalog'),
  uploadMedia: (file: File, resourceType?: 'image' | 'video' | 'raw' | 'auto') => {
    const form = new FormData();
    form.append('file', file);
    if (resourceType) form.append('resourceType', resourceType);
    return api.post<MaintenanceMedia>('/v1/maintenance/media/upload', form);
  },
  deleteMedia: (data: { publicId: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' | string }) =>
    api.post<{ success: boolean; result: string }>('/v1/maintenance/media/delete', data),
  createTicket: (data: Partial<MaintenanceTicket> & { sessionId?: string }) =>
    api.post<MaintenanceTicket>('/v1/maintenance/tickets', data),
  getTicket: (id: string, sessionId?: string) =>
    api.get<MaintenanceTicket>(`/v1/maintenance/tickets/${id}`, { params: { sessionId } }),
  cancelTicket: (id: string, data: { sessionId?: string; reason?: string }) =>
    api.patch<MaintenanceTicket>(`/v1/maintenance/tickets/${id}/cancel`, data),
};
