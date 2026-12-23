import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const BASE = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
// Không đọc API key trên URL (link có key là lộ key). Tablet truyền `miniAppToken`; `VITE_API_KEY` chỉ dùng khi dev.
const API_KEY = import.meta.env.VITE_API_KEY || '';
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
  subtotal?: string;
  /** Giặt nhanh: phụ phí % trên giá thường. */
  express?: boolean;
  expressSurcharge?: string;
  serviceChargeTotal?: string;
  vatTotal?: string;
  total: string;
  /** Tính từ sổ giao dịch (đợt 2b). */
  paidTotal?: string;
  roomChargeOpen?: string;
  adjustmentTotal?: string;
  currency: string;
  /** Khung lấy đồ đã chọn (nhãn) và hạn trả do khách sạn tính. */
  pickupTime?: string;
  promisedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  metadata?: Record<string, any>;
  /** Giá mới sau kiểm đồ, chờ khách đồng ý (đợt 2c). */
  pendingRevision?: {
    lines?: Array<{ lineId?: string; itemSnapshot?: Record<string, any>; quantity: number; lineTotal: number; condition?: LaundryCondition | null }>;
    totals?: { total: number };
    previousTotal?: number;
    note?: string;
    expiresAt?: string;
    rejectedAt?: string;
  } | null;
  /** Trả về lúc tạo order; gửi lại qua header `X-Guest-Token` để xem/huỷ/thanh toán order này. */
  guestAccessToken?: string;
  lines?: Array<{
    id: string;
    itemSnapshot?: Record<string, any>;
    quantity: number;
    lineTotal: string;
    condition?: LaundryCondition | null;
  }>;
}

export interface LaundryCondition {
  tags?: string[];
  note?: string;
  photos?: Array<{ url: string; type?: string }>;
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

function guestHeaders(guestToken?: string) {
  return guestToken ? { 'X-Guest-Token': guestToken } : {};
}

export interface LaundryPickupSlot {
  start: string;
  end: string;
  label: string;
}

export interface LaundryOrdering {
  express: { enabled: boolean; surchargePercent: number; turnaroundHours: number };
  cutoffTime: string;
  returnTime: string;
  timeZone: string;
  pickupSlots: LaundryPickupSlot[];
  /** Phí phục vụ/VAT (Q36). */
  billing?: { serviceChargePercent: number; vatPercent: number; pricesIncludeVat: boolean };
  /** Ghi vào phòng chỉ có khi thiết bị gắn phòng. */
  roomCharge?: { available: boolean };
  /** Phạm vi khách sạn được tự điều chỉnh giá sau kiểm đồ; 0 = không dùng. */
  priceAdjust?: { percent: number; amount: number };
}

export const laundryApi = {
  catalog: () => api.get<{ categories: LaundryCategory[]; items: LaundryItem[]; prices: LaundryPrice[]; ordering?: LaundryOrdering }>('/v1/laundry/catalog'),
  createOrder: (data: any) => api.post<LaundryOrder>('/v1/laundry/orders', data),
  // Quyền xem/huỷ dựa trên header X-Guest-Token hoặc key gắn phòng, không qua sessionId.
  getOrder: (id: string, guestToken?: string) =>
    api.get<LaundryOrder>(`/v1/laundry/orders/${id}`, { headers: guestHeaders(guestToken) }),
  getVietqr: (id: string, guestToken?: string) =>
    api.get<LaundryVietqrPayment>(`/v1/laundry/orders/${id}/vietqr`, { headers: guestHeaders(guestToken) }),
  cancelOrder: (id: string, data: { reason?: string }, guestToken?: string) =>
    api.patch<LaundryOrder>(`/v1/laundry/orders/${id}/cancel`, data, { headers: guestHeaders(guestToken) }),
  acceptRevision: (id: string, guestToken?: string) =>
    api.post<LaundryOrder>(`/v1/laundry/orders/${id}/revision/accept`, {}, { headers: guestHeaders(guestToken) }),
  rejectRevision: (id: string, data: { reason?: string }, guestToken?: string) =>
    api.post<LaundryOrder>(`/v1/laundry/orders/${id}/revision/reject`, data, { headers: guestHeaders(guestToken) }),
};
