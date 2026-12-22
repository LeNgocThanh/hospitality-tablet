import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

const TOKEN_KEY = 'hospitality_staff_mobile_token';

export type Actor = {
  type?: 'env_admin' | 'user';
  userId?: string;
  username?: string;
  email?: string;
  phone?: string;
  displayName?: string;
  permissions?: string[];
  hotelIds?: string[];
};

export type Hotel = {
  slug: string;
  name: string;
};

export type InboxItem = {
  id: string;
  sourceId: string;
  type: 'service_submission' | 'food_order' | 'laundry_order' | 'transport_request' | 'maintenance_ticket' | 'lost_found_case';
  title: string;
  summary?: string;
  status: string;
  statusGroup?: 'active' | 'ended';
  department?: string;
  departments?: string[];
  sourceApiKeyLabel?: string;
  sessionId?: string;
  createdAt?: string;
  updatedAt?: string;
  sla?: {
    state?: 'ok' | 'warning' | 'overdue';
    dueAt?: string;
    minutesLeft?: number;
  };
  raw?: Record<string, any>;
};

export type LostFoundStorageLocation = {
  id: string;
  code: string;
  name?: string | Record<string, string>;
  locationText?: string;
  managerName?: string;
  enabled?: boolean;
};

export type InboxResponse = {
  hotelId: string;
  items: InboxItem[];
};

export type StaffAvailability = {
  hotelId: string;
  userId: string;
  departmentKey: string;
  status: string;
  effective?: {
    onTime?: string | null;
    offTime?: string | null;
    timezone?: string;
    offSoonMinutes?: number;
  };
};

export type StaffAttendanceSettings = {
  enabled: boolean;
  latitude?: number;
  longitude?: number;
  allowedRadiusMeters: number;
  maxAccuracyMeters: number;
  requireCheckInPhoto: boolean;
  requireCheckOutPhoto: boolean;
  timezone: string;
};

export type StaffAttendanceRecord = {
  id: string;
  hotelId: string;
  userId: string;
  departmentKey: string;
  type: 'check_in' | 'check_out';
  status: 'valid' | 'rejected' | 'pending_review' | 'manual';
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  distanceMeters?: number;
  photoUrl?: string;
  note?: string;
  createdAt: string;
};

export type StaffAttendanceToday = {
  settings: StaffAttendanceSettings;
  records: StaffAttendanceRecord[];
  lastCheckIn?: StaffAttendanceRecord | null;
  lastCheckOut?: StaffAttendanceRecord | null;
};

export type StaffAttendanceHistory = {
  settings: StaffAttendanceSettings;
  items: StaffAttendanceRecord[];
  limit: number;
  days: number;
};

export type AppNotification = {
  id: string;
  hotelId?: string;
  sourceType?: string | null;
  sourceId?: string | null;
  title: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'unread' | 'read' | 'archived';
  actionUrl?: string | null;
  payload?: Record<string, any>;
  createdAt: string;
};

export type InternalRagQueryResponse = {
  success: boolean;
  hotelId: string;
  chunks: Array<{
    content: string;
    score?: number;
    category?: string;
    lang?: string;
    documentId?: string;
    relatedPeople?: string[];
  }>;
  contextText: string;
  answer?: string;
  usedRag?: boolean;
  provider?: string;
};

export const tokenStore = {
  get: () => AsyncStorage.getItem(TOKEN_KEY),
  set: (token: string) => AsyncStorage.setItem(TOKEN_KEY, token),
  clear: () => AsyncStorage.removeItem(TOKEN_KEY),
};

export const api = axios.create({ baseURL: API_URL, timeout: 15000 });

api.interceptors.request.use(async config => {
  const token = await tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export const authApi = {
  health: () => api.get('/v1/health'),
  login: (identifier: string, password: string) =>
    api.post<{ accessToken: string; refreshToken?: string; actor?: Actor }>('/v1/auth/login', { identifier, password }),
  me: () => api.get<Actor>('/v1/auth/me'),
};

export const hotelApi = {
  list: () => api.get<Hotel[]>('/v1/admin/hotels'),
};

export type RestaurantTableBoardRow = {
  id: string;
  tableCode: string;
  label?: string;
  area?: string;
  seats?: number;
  session: null | {
    id: string;
    sessionCode: string;
    status: string;
    paymentStatus: string;
    confirmed: boolean;
    openedAt: string;
    lastActivityAt: string;
    total: string;
    currency: string;
    balance: { remaining: number; overpaid: number };
    draftOrders: number;
    idleWarnedAt?: string | null;
  };
};

export type DiningBillPayment = {
  id: string;
  kind: 'payment' | 'refund' | 'adjustment';
  amount: string;
  method: string;
  reference?: string;
  note?: string;
  actor?: string;
  createdAt: string;
  metadata?: Record<string, any>;
};

export type DiningBill = {
  id: string;
  sessionCode: string;
  status: string;
  paymentStatus: string;
  tableCode?: string;
  currency: string;
  subtotal: string;
  discountTotal: string;
  serviceChargeTotal: string;
  vatTotal: string;
  roundingTotal: string;
  total: string;
  paidTotal: string;
  billingSnapshot?: { serviceChargePercent?: number; vatPercent?: number; pricesIncludeVat?: boolean } | null;
  balance: { remaining: number; overpaid: number };
  orders: Array<{ id: string; orderCode: string; status: string; total: string; items: Array<{ id: string; quantity: number; lineTotal?: string; itemSnapshot?: Record<string, any> }> }>;
  payments: DiningBillPayment[];
};

export type DiningBillVietqr = {
  enabled: boolean;
  paid?: boolean;
  qrPayload?: string;
  qrImageUrl?: string;
  amount?: number;
  transferContent?: string;
  bankCode?: string;
  accountNo?: string;
  accountName?: string;
};

export type DiningPaymentMethodInput = 'cash' | 'card' | 'bank_transfer' | 'other';

export const staffApi = {
  restaurantTables: (params: { hotelSlug?: string }) =>
    api.get<{ hotelId: string; tables: RestaurantTableBoardRow[] }>('/v1/staff/me/restaurant/tables', { params }),
  openRestaurantTable: (id: string, data: { hotelSlug?: string }) =>
    api.post(`/v1/staff/me/restaurant/tables/${id}/open`, data),
  closeDiningSession: (id: string, data: { hotelSlug?: string; note?: string }) =>
    api.post(`/v1/staff/me/restaurant/dining-sessions/${id}/close`, data),
  diningBill: (id: string, params: { hotelSlug?: string }) =>
    api.get<DiningBill>(`/v1/staff/me/restaurant/dining-sessions/${id}`, { params }),
  diningBillVietqr: (id: string, params: { hotelSlug?: string }) =>
    api.get<DiningBillVietqr>(`/v1/staff/me/restaurant/dining-sessions/${id}/vietqr`, { params }),
  recordDiningPayment: (id: string, data: { hotelSlug?: string; amount: number; method: DiningPaymentMethodInput; reference?: string; note?: string }) =>
    api.post<{ success: boolean; session: DiningBill }>(`/v1/staff/me/restaurant/dining-sessions/${id}/payments`, data),
  voidDiningPayment: (id: string, paymentId: string, data: { hotelSlug?: string; reason: string }) =>
    api.post<{ success: boolean; session: DiningBill }>(`/v1/staff/me/restaurant/dining-sessions/${id}/payments/${paymentId}/void`, data),
  inbox: (params?: { hotelSlug?: string; department?: string; statusGroup?: string; limit?: number }) =>
    api.get<InboxResponse>('/v1/staff/me/inbox', { params }),
  availability: (params?: { hotelSlug?: string; department?: string }) =>
    api.get<StaffAvailability>('/v1/staff/me/availability', { params }),
  attendanceToday: (params?: { hotelSlug?: string; department?: string }) =>
    api.get<StaffAttendanceToday>('/v1/staff/me/attendance/today', { params }),
  attendanceHistory: (params?: { hotelSlug?: string; department?: string; limit?: number; days?: number }) =>
    api.get<StaffAttendanceHistory>('/v1/staff/me/attendance/history', { params }),
  attendanceCheck: (
    type: 'check-in' | 'check-out',
    data: {
      hotelSlug?: string;
      department?: string;
      latitude: number;
      longitude: number;
      accuracyMeters?: number;
      note?: string;
      file?: { uri: string; name: string; type: string };
    },
  ) => {
    const form = new FormData();
    if (data.hotelSlug) form.append('hotelSlug', data.hotelSlug);
    if (data.department) form.append('department', data.department);
    form.append('latitude', String(data.latitude));
    form.append('longitude', String(data.longitude));
    form.append('accuracyMeters', String(data.accuracyMeters ?? 0));
    if (data.note) form.append('note', data.note);
    if (data.file) form.append('file', data.file as any);
    return api.post(`/v1/staff/me/attendance/${type}`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  takeWork: (item: InboxItem, hotelSlug?: string) => {
    if (item.type === 'service_submission') {
      return api.patch(`/v1/staff/me/service-submissions/${item.sourceId}/assignment`, {
        hotelSlug,
        note: 'Nhân viên nhận việc từ mobile app',
      });
    }
    if (item.type === 'food_order') {
      return api.patch(`/v1/staff/me/food-orders/${item.sourceId}/status`, { hotelSlug, status: 'preparing', note: 'Nhân viên nhận việc từ mobile app' });
    }
    if (item.type === 'laundry_order') {
      // Nhận việc = nhận yêu cầu, đi lấy đồ (trạng thái chỉ đi tiến nên không nhảy thẳng sang đang giặt).
      return api.patch(`/v1/staff/me/laundry-orders/${item.sourceId}/status`, { hotelSlug, status: 'accepted', note: 'Nhân viên nhận việc từ mobile app' });
    }
    if (item.type === 'transport_request') {
      return api.patch(`/v1/staff/me/transport-requests/${item.sourceId}/status`, { hotelSlug, status: 'searching_partner', note: 'Nhân viên nhận việc từ mobile app' });
    }
    if (item.type === 'maintenance_ticket') {
      return api.patch(`/v1/staff/me/maintenance-tickets/${item.sourceId}/status`, { hotelSlug, status: 'inspection_started', note: 'Nhân viên nhận việc từ mobile app' });
    }
    return api.patch(`/v1/staff/me/lost-found-cases/${item.sourceId}/status`, { hotelSlug, status: 'searching', note: 'Nhân viên nhận việc từ mobile app' });
  },
  updateStatus: (item: InboxItem, data: { hotelSlug?: string; status: string; note?: string; attachments?: Array<Record<string, any>> }) => {
    if (item.type === 'service_submission') {
      return api.patch(`/v1/staff/me/service-submissions/${item.sourceId}/status`, data);
    }
    if (item.type === 'food_order') {
      return api.patch(`/v1/staff/me/food-orders/${item.sourceId}/status`, data);
    }
    if (item.type === 'laundry_order') {
      return api.patch(`/v1/staff/me/laundry-orders/${item.sourceId}/status`, data);
    }
    if (item.type === 'transport_request') {
      return api.patch(`/v1/staff/me/transport-requests/${item.sourceId}/status`, data);
    }
    if (item.type === 'maintenance_ticket') {
      return api.patch(`/v1/staff/me/maintenance-tickets/${item.sourceId}/status`, data);
    }
    return api.patch(`/v1/staff/me/lost-found-cases/${item.sourceId}/status`, data);
  },
  lostFoundStorageLocations: (params?: { hotelSlug?: string }) =>
    api.get<LostFoundStorageLocation[]>('/v1/staff/me/lost-found/storage-locations', { params }),
  storeLostFoundCase: (id: string, data: { hotelSlug?: string; storageLocationId: string; storageSlot?: string; note?: string; attachments?: Array<Record<string, any>> }) =>
    api.post(`/v1/staff/me/lost-found-cases/${id}/storage/store`, data),
  releaseLostFoundCase: (id: string, data: { hotelSlug?: string; note?: string; attachments?: Array<Record<string, any>> }) =>
    api.post(`/v1/staff/me/lost-found-cases/${id}/storage/release`, data),
  uploadMaintenanceMedia: (file: { uri: string; name: string; type: string }, data: { hotelSlug?: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' }) => {
    const form = new FormData();
    form.append('file', file as any);
    if (data.hotelSlug) form.append('hotelSlug', data.hotelSlug);
    if (data.resourceType) form.append('resourceType', data.resourceType);
    return api.post<Record<string, any>>('/v1/staff/me/maintenance/media/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  uploadLostFoundMedia: (file: { uri: string; name: string; type: string }, data: { hotelSlug?: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' }) => {
    const form = new FormData();
    form.append('file', file as any);
    if (data.hotelSlug) form.append('hotelSlug', data.hotelSlug);
    if (data.resourceType) form.append('resourceType', data.resourceType);
    return api.post<Record<string, any>>('/v1/staff/me/lost-found/media/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  addMaintenanceWorkLog: (id: string, data: { hotelSlug?: string; stage?: string; note?: string; attachments?: Array<Record<string, any>>; nextStatus?: string }) =>
    api.patch(`/v1/staff/me/maintenance-tickets/${id}/worklog`, data),
};

export const notificationApi = {
  unreadCount: (hotelId: string) => api.get<{ count: number }>('/v1/notifications/unread-count', { params: { hotelId } }),
  list: (params: { hotelId: string; status?: string; limit?: number }) =>
    api.get<{ items: AppNotification[] }>('/v1/notifications', { params }),
  markRead: (id: string) => api.patch<AppNotification>(`/v1/notifications/${id}/read`),
  markAllRead: (hotelId: string) => api.post<{ updated: number }>('/v1/notifications/mark-all-read', { hotelId }),
};

export const internalRagApi = {
  answer: (data: { hotelId: string; query: string; lang?: string; department?: string }) =>
    api.post<InternalRagQueryResponse>('/v1/internal-rag/answer', data),
};

api.isUnauthorized = (error: unknown) => axios.isAxiosError(error) && error.response?.status === 401;
api.errorMessage = (error: unknown) => {
  if (!axios.isAxiosError(error)) return 'Lỗi không xác định.';
  if (error.code === 'ECONNABORTED') return `Kết nối tới ${API_URL} quá lâu. Vui lòng kiểm tra mạng/Wi-Fi.`;
  if (!error.response) return `Không kết nối được API ${API_URL}. Hãy kiểm tra điện thoại và máy backend cùng mạng LAN.`;
  const message = error.response.data?.message;
  if (Array.isArray(message)) return message.join(', ');
  if (typeof message === 'string') return message;
  return `API trả lỗi ${error.response.status}.`;
};

declare module 'axios' {
  export interface AxiosInstance {
    isUnauthorized(error: unknown): boolean;
    errorMessage(error: unknown): string;
  }
}
