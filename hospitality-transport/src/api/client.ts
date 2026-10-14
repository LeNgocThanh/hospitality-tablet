import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const BASE = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
const API_KEY = runtimeParams.get('apiKey') || runtimeParams.get('xApiKey') || runtimeParams.get('key') || import.meta.env.VITE_API_KEY || '';
const MINI_APP_TOKEN = runtimeParams.get('miniAppToken') || '';
const MINI_APP_TOKEN_TYPE = runtimeParams.get('miniAppTokenType') || 'Bearer';
export const RUNTIME_SESSION_ID = runtimeParams.get('sessionId') || '';
export const RUNTIME_LANG = runtimeParams.get('lang') || 'vi';
export const RUNTIME_HOTEL_ID = runtimeParams.get('hotelId') || '';
export const RUNTIME_APP_KEY = runtimeParams.get('appKey') || 'transport';
export const RUNTIME_SOURCE = runtimeParams.get('source') || 'tablet';
export const RUNTIME_SOURCE_TABLET_LABEL = runtimeParams.get('sourceTabletLabel') || runtimeParams.get('apiKeyLabel') || '';
export const RUNTIME_TABLE_CODE = runtimeParams.get('tableCode') || runtimeParams.get('table') || '';
export const DEFAULT_ROOM_NUMBER = runtimeParams.get('roomNumber') || import.meta.env.VITE_ROOM_NUMBER || '';

export const api = axios.create({
  baseURL: BASE,
  headers: {
    ...(MINI_APP_TOKEN ? { Authorization: `${MINI_APP_TOKEN_TYPE} ${MINI_APP_TOKEN}` } : API_KEY ? { 'X-API-Key': API_KEY } : {}),
  },
});

export interface TransportRequest {
  id: string;
  requestCode: string;
  requestType: string;
  status: string;
  paymentStatus?: string;
  guestName?: string;
  guestPhone?: string;
  contactMethod?: string;
  roomNumber?: string;
  pickupLocation?: string;
  dropoffLocation?: string;
  pickupTime?: string;
  flightNumber?: string;
  flightTime?: string;
  passengerCount?: number;
  luggageCount?: number;
  vehiclePreference?: string;
  durationText?: string;
  guestPrice?: string;
  currency: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const transportApi = {
  catalog: () => api.get<{ partners: any[] }>('/v1/transport/catalog'),
  createRequest: (data: any) => api.post<TransportRequest>('/v1/transport/requests', data),
  getRequest: (id: string, sessionId?: string) => api.get<TransportRequest>(`/v1/transport/requests/${id}`, { params: { sessionId } }),
  cancelRequest: (id: string, data: { sessionId?: string; reason?: string }) =>
    api.patch<TransportRequest>(`/v1/transport/requests/${id}/cancel`, data),
};
