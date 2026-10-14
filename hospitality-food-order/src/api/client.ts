import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const BASE = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
const API_KEY = runtimeParams.get('apiKey') || runtimeParams.get('xApiKey') || runtimeParams.get('key') || import.meta.env.VITE_API_KEY || '';
const MINI_APP_TOKEN = runtimeParams.get('miniAppToken') || '';
const MINI_APP_TOKEN_TYPE = runtimeParams.get('miniAppTokenType') || 'Bearer';
export const RUNTIME_SOURCE = runtimeParams.get('source') || '';
export const RUNTIME_HOTEL_ID = runtimeParams.get('hotelId') || import.meta.env.VITE_HOTEL_ID || '';
export const RUNTIME_SESSION_ID = runtimeParams.get('sessionId') || '';
export const RUNTIME_LANG = runtimeParams.get('lang') || 'vi';
export const RUNTIME_APP_KEY = runtimeParams.get('appKey') || 'food_order';
export const RUNTIME_SOURCE_TABLET_LABEL = runtimeParams.get('sourceTabletLabel') || runtimeParams.get('apiKeyLabel') || '';

export const DEFAULT_TABLE_CODE = runtimeParams.get('tableCode')
  || runtimeParams.get('table')
  || (RUNTIME_SOURCE === 'tablet' ? '' : import.meta.env.VITE_TABLE_CODE || '');
export const DEFAULT_ROOM_NUMBER = runtimeParams.get('roomNumber') || import.meta.env.VITE_ROOM_NUMBER || '';

export const api = axios.create({
  baseURL: BASE,
  headers: {
    ...(MINI_APP_TOKEN ? { Authorization: `${MINI_APP_TOKEN_TYPE} ${MINI_APP_TOKEN}` } : API_KEY ? { 'X-API-Key': API_KEY } : {}),
  },
});

export type LocalizedText = string | Record<string, string>;
export type ApiKeyRoomContext = {
  locationType?: 'room' | 'table' | 'lobby' | 'public';
  roomNumber?: string;
  tableCode?: string;
  displayLabel?: string;
};

export interface FoodItem {
  id: string;
  sku: string;
  type: 'item' | 'combo';
  name: LocalizedText;
  description?: LocalizedText;
  categoryId?: string;
  price: string;
  currency: string;
  media?: Array<{ type: 'image' | 'video'; url: string; title?: LocalizedText }>;
  tags?: string[];
  comboItems?: Array<{
    itemId: string;
    quantity: number;
    groupKey?: string;
    required?: boolean;
    itemSnapshot?: Pick<FoodItem, 'id' | 'sku' | 'type' | 'name' | 'price' | 'currency' | 'tags' | 'media'> | null;
    lineTotal?: string;
  }>;
  options?: Record<string, any>;
  metadata?: Record<string, any>;
  available: boolean;
  enabled: boolean;
}

export interface FoodMenuEntry {
  id: string;
  itemId: string;
  item: FoodItem;
  priority: number;
  priceOverride?: string;
  tags?: string[];
  enabled: boolean;
}

export interface FoodMenu {
  id: string;
  key: string;
  name: LocalizedText;
  description?: LocalizedText;
  serviceWindow?: string;
  isDefault?: boolean;
  entries?: FoodMenuEntry[];
}

export interface FoodPromotion {
  id: string;
  code: string;
  name: LocalizedText;
  description?: string;
  media?: Array<{ type: 'image' | 'video'; url: string; title?: LocalizedText; publicId?: string; resourceType?: string; originalName?: string }>;
  isActiveNow?: boolean;
  autoApply?: boolean;
  discountType: 'percent' | 'fixed';
  discountValue: string;
  maxDiscount?: string;
  minSubtotal?: string;
  startsAt?: string;
  endsAt?: string;
  schedule?: Record<string, any>;
  priority?: number;
}

export interface RestaurantTable {
  id: string;
  tableCode: string;
  label: string;
  area?: string;
  seats?: number;
  status: string;
}

export interface FoodOrder {
  id: string;
  orderCode: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentReference?: string;
  tableCode?: string;
  roomNumber?: string;
  diningSessionId?: string;
  guestName?: string;
  note?: string;
  metadata?: Record<string, any>;
  subtotal?: string;
  discountTotal?: string;
  total: string;
  currency: string;
  items?: Array<{
    id: string;
    itemId: string;
    itemSnapshot?: Record<string, any>;
    quantity: number;
    unitPrice?: string;
    lineTotal?: string;
    note?: string;
    options?: Record<string, any>;
  }>;
  statusLogs?: Array<{
    id: string;
    fromStatus: string;
    toStatus: string;
    actor?: string;
    note?: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt?: string;
}

export interface DiningSession {
  id: string;
  sessionCode: string;
  status: string;
  paymentStatus: string;
  source?: string;
  tableCode?: string;
  roomNumber?: string;
  guestName?: string;
  guestPhone?: string;
  subtotal?: string;
  discountTotal?: string;
  total: string;
  paidTotal?: string;
  currency: string;
  orders?: FoodOrder[];
  payments?: Array<{
    id: string;
    amount: string;
    currency: string;
    method: string;
    reference?: string;
    note?: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt?: string;
}

export interface VietqrPaymentRequest {
  enabled: boolean;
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

export const restaurantApi = {
  context: () => api.get<{ hotelId?: string; apiKeyId?: string; apiKeyLabel?: string; apiKeyType?: string; context?: ApiKeyRoomContext }>('/v1/hotel/context'),
  menu: () => api.get<FoodMenu | null>('/v1/restaurant/menu'),
  menus: () => api.get<FoodMenu[]>('/v1/restaurant/menus'),
  promotions: () => api.get<FoodPromotion[]>('/v1/restaurant/promotions'),
  table: (tableCode: string) => api.get<RestaurantTable | null>(`/v1/restaurant/tables/${tableCode}`),
  order: (id: string, params?: { sessionId?: string; tableCode?: string }) =>
    api.get<FoodOrder>(`/v1/restaurant/orders/${id}`, { params }),
  diningSession: (id: string, params?: { sessionId?: string; tableCode?: string }) =>
    api.get<DiningSession>(`/v1/restaurant/dining-sessions/${id}`, { params }),
  diningSessionVietqr: (id: string, params?: { sessionId?: string; tableCode?: string }) =>
    api.get<VietqrPaymentRequest>(`/v1/restaurant/dining-sessions/${id}/vietqr`, { params }),
  cancelOrder: (id: string, payload: { reason?: string; sessionId?: string; tableCode?: string }) =>
    api.post<FoodOrder>(`/v1/restaurant/orders/${id}/cancel`, payload),
  createOrder: (payload: {
    tableCode?: string;
    guestName?: string;
    guestPhone?: string;
    roomNumber?: string;
    source?: 'table' | 'online' | 'tablet';
    note?: string;
    metadata?: Record<string, any>;
    items: Array<{ itemId: string; menuId?: string; quantity: number; note?: string; options?: Record<string, any> }>;
  }) => api.post<FoodOrder>('/v1/restaurant/orders', payload),
};
