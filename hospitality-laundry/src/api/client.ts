import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const BASE = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
const API_KEY = runtimeParams.get('apiKey') || runtimeParams.get('xApiKey') || runtimeParams.get('key') || import.meta.env.VITE_API_KEY || '';
const MINI_APP_TOKEN = runtimeParams.get('miniAppToken') || '';
const MINI_APP_TOKEN_TYPE = runtimeParams.get('miniAppTokenType') || 'Bearer';
export const RUNTIME_SESSION_ID = runtimeParams.get('sessionId') || '';
export const RUNTIME_LANG = runtimeParams.get('lang') || 'vi';
export const RUNTIME_HOTEL_ID = runtimeParams.get('hotelId') || '';
export const RUNTIME_APP_KEY = runtimeParams.get('appKey') || 'laundry';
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

export type LocalizedText = string | Record<string, string>;
export type LaundryServiceType = 'wash' | 'dry_clean' | 'iron' | 'wash_iron' | 'express';

export interface LaundryCategory {
  id: string;
  key: string;
  name: LocalizedText;
}

export interface LaundryItem {
  id: string;
  sku: string;
  categoryId?: string;
  name: LocalizedText;
  description?: LocalizedText;
}

export interface LaundryPrice {
  id: string;
  itemId: string;
  serviceType: LaundryServiceType;
  price: string;
  currency: string;
}

export interface LaundryOrder {
  id: string;
  orderCode: string;
  status: string;
  paymentStatus?: string;
  guestName?: string;
  roomNumber?: string;
  total: string;
  currency: string;
  createdAt?: string;
  updatedAt?: string;
  lines?: Array<{
    id: string;
    itemSnapshot?: Record<string, any>;
    quantity: number;
    lineTotal: string;
  }>;
}

export interface LaundryVietqrPayment {
  enabled: boolean;
  paid?: boolean;
  bankCode?: string;
  accountNo?: string;
  accountName?: string;
  amount?: number;
  currency?: string;
  reference?: string;
  transferContent?: string;
  qrImageUrl?: string;
  provider?: string;
  transactionId?: string;
  transactionStatus?: string;
}

export const laundryApi = {
  catalog: () => api.get<{ categories: LaundryCategory[]; items: LaundryItem[]; prices: LaundryPrice[] }>('/v1/laundry/catalog'),
  createOrder: (data: any) => api.post<LaundryOrder>('/v1/laundry/orders', data),
  getOrder: (id: string, sessionId?: string) => api.get<LaundryOrder>(`/v1/laundry/orders/${id}`, { params: { sessionId } }),
  getVietqr: (id: string, sessionId?: string) => api.get<LaundryVietqrPayment>(`/v1/laundry/orders/${id}/vietqr`, { params: { sessionId } }),
  cancelOrder: (id: string, data: { sessionId?: string; reason?: string }) =>
    api.patch<LaundryOrder>(`/v1/laundry/orders/${id}/cancel`, data),
};
