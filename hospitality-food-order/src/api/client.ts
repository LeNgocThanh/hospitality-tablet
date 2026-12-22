import axios from 'axios';

const runtimeParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const BASE = runtimeParams.get('apiUrl') || import.meta.env.VITE_API_URL || 'http://localhost:3000';
const API_KEY = runtimeParams.get('apiKey') || runtimeParams.get('xApiKey') || runtimeParams.get('key') || import.meta.env.VITE_API_KEY || '';
let miniAppToken = runtimeParams.get('miniAppToken') || '';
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
    ...(miniAppToken ? {} : API_KEY ? { 'X-API-Key': API_KEY } : {}),
  },
});

// Token bill do backend trả lúc tạo order: dùng để xem/huỷ/thanh toán đúng bill của mình.
let guestToken = '';
export function setGuestToken(token?: string | null) {
  guestToken = token || '';
}

/**
 * QR bàn đã ký (Q25/T2): URL có `hotelId`, `tableCode`, `v`, `sig`, không có API key.
 * Đổi QR lấy token đặt món tại bàn trước khi gửi request đầu tiên.
 */
const TABLE_QR_SIG = runtimeParams.get('sig') || '';
const TABLE_QR_VERSION = Number(runtimeParams.get('v') || 0);
let tableQrError = '';
const tableQrBootstrap: Promise<void> = typeof window !== 'undefined' && !miniAppToken && !API_KEY && TABLE_QR_SIG && RUNTIME_HOTEL_ID && DEFAULT_TABLE_CODE
  ? axios.post<{ token?: string }>(`${BASE}/v1/restaurant/table-sessions`, {
    hotelId: RUNTIME_HOTEL_ID,
    tableCode: DEFAULT_TABLE_CODE,
    v: TABLE_QR_VERSION,
    sig: TABLE_QR_SIG,
  })
    .then(res => {
      if (!res.data?.token) throw new Error('TABLE_QR_INVALID');
      miniAppToken = res.data.token;
      startTokenRefreshTimer();
    })
    .catch(error => {
      tableQrError = error?.response?.data?.message || 'TABLE_QR_INVALID';
    })
  : Promise.resolve();

/** Mã lỗi khi QR bàn không hợp lệ/đã đổi (rỗng nếu ổn hoặc không mở bằng QR bàn). */
export function waitForTableQr() {
  return tableQrBootstrap.then(() => tableQrError);
}

api.interceptors.request.use(async config => {
  await tableQrBootstrap;
  if (miniAppToken) config.headers.set('Authorization', `${MINI_APP_TOKEN_TYPE} ${miniAppToken}`);
  if (guestToken) config.headers.set('X-Guest-Token', guestToken);
  return config;
});

// Mini-app token sống 15 phút: làm mới bằng chính token trước khi hết hạn và khi gặp 401.
let refreshing: Promise<boolean> | null = null;
export function refreshMiniAppToken(): Promise<boolean> {
  if (!miniAppToken) return Promise.resolve(false);
  if (!refreshing) {
    refreshing = axios.post<{ token?: string }>(
      `${BASE}/v1/hotel/mini-apps/${encodeURIComponent(RUNTIME_APP_KEY)}/session-token`,
      { preferredLang: RUNTIME_LANG },
      { headers: { Authorization: `${MINI_APP_TOKEN_TYPE} ${miniAppToken}` } },
    )
      .then(res => {
        if (res.data?.token) miniAppToken = res.data.token;
        return Boolean(res.data?.token);
      })
      .catch(() => false)
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

let refreshTimerStarted = false;
function startTokenRefreshTimer() {
  if (refreshTimerStarted || typeof window === 'undefined') return;
  refreshTimerStarted = true;
  window.setInterval(() => { refreshMiniAppToken(); }, 10 * 60 * 1000);
}

if (miniAppToken) startTokenRefreshTimer();

api.interceptors.response.use(undefined, async error => {
  const original = error?.config;
  if (error?.response?.status === 401 && miniAppToken && original && !original._miniAppRetried) {
    original._miniAppRetried = true;
    if (await refreshMiniAppToken()) return api.request(original);
  }
  return Promise.reject(error);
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
  /** Phí phục vụ / VAT / làm tròn của bill (cấu hình theo khách sạn). */
  serviceChargeTotal?: string;
  vatTotal?: string;
  roundingTotal?: string;
  billingSnapshot?: { serviceChargePercent: number; vatPercent: number; pricesIncludeVat: boolean } | null;
  balance?: { remaining: number; overpaid: number };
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
  /** Chuỗi VietQR (EMVCo); app tự vẽ QR từ chuỗi này, không có thì dùng `qrImageUrl`. */
  qrPayload?: string;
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
  // Quyền xem/huỷ dựa trên header X-Guest-Token hoặc key gắn phòng/bàn, không qua query.
  order: (id: string) => api.get<FoodOrder>(`/v1/restaurant/orders/${id}`),
  diningSession: (id: string) => api.get<DiningSession>(`/v1/restaurant/dining-sessions/${id}`),
  diningSessionVietqr: (id: string) => api.get<VietqrPaymentRequest>(`/v1/restaurant/dining-sessions/${id}/vietqr`),
  cancelOrder: (id: string, payload: { reason?: string }) =>
    api.post<FoodOrder>(`/v1/restaurant/orders/${id}/cancel`, payload),
  createOrder: (payload: {
    tableCode?: string;
    guestName?: string;
    guestPhone?: string;
    roomNumber?: string;
    source?: 'table' | 'online' | 'tablet';
    note?: string;
    metadata?: { fulfillmentType?: string; menuIds?: string[] };
    items: Array<{ itemId: string; menuId?: string; quantity: number; note?: string; options?: Record<string, any> }>;
  }) => api.post<FoodOrder & { guestAccessToken?: string }>('/v1/restaurant/orders', payload),
};
