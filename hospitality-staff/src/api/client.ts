import axios from 'axios';
import { io, type Socket } from 'socket.io-client';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export type Actor = {
  type?: 'env_admin' | 'user';
  userId?: string;
  username?: string;
  email?: string;
  role?: string;
  permissions?: string[];
  hotelIds?: string[];
  departments?: Record<string, string[]>;
};

export type Hotel = {
  slug: string;
  name: string;
};

export type UserProfile = {
  user?: {
    id: string;
    username?: string | null;
    email?: string | null;
    phone?: string | null;
    displayName?: string | null;
  };
  profile?: {
    avatarUrl?: string | null;
    telegramChatId?: string | null;
    telegramUsername?: string | null;
    zaloUserId?: string | null;
    zaloPhone?: string | null;
    facebookId?: string | null;
    facebookMessengerId?: string | null;
    facebookProfileUrl?: string | null;
    preferredNotifyChannel?: string | null;
    notificationEnabled?: boolean;
  };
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
  handoverAlert?: {
    status?: StaffAvailabilityStatus;
    departmentKey?: string;
    minutesBeforeOff?: number;
    message?: string;
  };
  raw?: Record<string, any>;
};

export type LostFoundStorageLocation = {
  id: string;
  code: string;
  name?: string | Record<string, string>;
  locationText?: string;
  departmentKey?: string;
  managerName?: string;
  enabled?: boolean;
};

export type MiniAppCatalog = {
  id: string;
  appKey: string;
  name: string | Record<string, string>;
  description?: string | Record<string, string>;
  icon?: string;
  route?: string;
  url?: string;
  launchMode?: string;
  openMode?: string;
  supportsIframe?: boolean;
  groupKey?: string;
  triggerKeywords?: string[];
  intentKeys?: string[];
  routingPriority?: number;
  statusDomain?: string;
  statusWorkflowKey?: string;
  departmentKeys?: string[];
  terminalStatuses?: string[];
  cancelableStatuses?: string[];
  paymentStatuses?: string[];
  ui?: Record<string, any>;
  metadata?: Record<string, any>;
  enabled?: boolean;
};

export type TransportPartner = {
  id: string;
  name: string;
  contactName?: string;
  phone?: string;
  zalo?: string;
  whatsapp?: string;
  vehicleTags?: string[];
  note?: string;
  enabled?: boolean;
};

export type InboxResponse = {
  hotelId: string;
  actor: Record<string, any>;
  filters: {
    department?: string;
    departments?: string[];
    allowedDepartments?: string[];
    statusGroup?: string;
    limit?: number;
  };
  items: InboxItem[];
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

export type ConversationMessage = {
  id: string;
  hotelId: string;
  sessionId: string;
  lang: string;
  userText?: string | null;
  botText?: string | null;
  llmProvider?: string | null;
  meta?: Record<string, any>;
  createdAt: string;
};

export type HandoffSession = {
  sessionId: string;
  lang: string;
  status: string;
  lastActivityAt?: string;
  summary?: Record<string, any>;
  context?: Record<string, any>;
  latestConversation?: ConversationMessage;
};

export type StaffAvailabilityStatus = 'upcoming_on' | 'idle' | 'available' | 'busy' | 'off_soon' | 'offwork';

export type StaffAvailability = {
  hotelId: string;
  userId: string;
  departmentKey: string;
  status: StaffAvailabilityStatus;
  source: string;
  effective?: {
    onTime?: string | null;
    offTime?: string | null;
    timezone?: string;
    offSoonMinutes?: number;
  };
  setting?: Record<string, any> | null;
  override?: Record<string, any> | null;
  pendingOverride?: Record<string, any> | null;
  user?: Record<string, any> | null;
  membership?: Record<string, any> | null;
};

export type StatusCatalogItem = {
  id: string;
  domain: string;
  value: string;
  label?: Record<string, string> | string;
  group?: string;
  terminal?: boolean;
  priority?: number;
  color?: string | null;
  icon?: string | null;
  metadata?: Record<string, any>;
  updatedAt?: string;
};

export type StatusCatalogResponse = {
  hotelId: string;
  domain?: string | null;
  updatedAt?: string | null;
  items: StatusCatalogItem[];
};

export type InternalRagChunk = {
  content: string;
  score?: number;
  category?: string;
  lang?: string;
  documentId?: string;
  relatedPeople?: string[];
};

export type InternalRagQueryResponse = {
  success: boolean;
  hotelId: string;
  chunks: InternalRagChunk[];
  contextText: string;
  answer?: string;
  usedRag?: boolean;
  provider?: string;
};

export const api = axios.create({ baseURL: API_URL });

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
  auth: { token?: string },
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

api.interceptors.request.use(config => {
  const token = localStorage.getItem('staff_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 401) {
      localStorage.removeItem('staff_token');
      localStorage.removeItem('staff_refresh_token');
    }
    return Promise.reject(error);
  },
);

export const authApi = {
  login: (identifier: string, password: string) =>
    api.post<{ accessToken: string; refreshToken?: string; actor?: Actor }>('/v1/auth/login', { identifier, password }),
  me: () => api.get<Actor>('/v1/auth/me'),
  profile: () => api.get<UserProfile>('/v1/auth/profile'),
  updateProfile: (data: { displayName?: string; email?: string | null; phone?: string | null; avatarUrl?: string | null; telegramChatId?: string | null; telegramUsername?: string | null; zaloUserId?: string | null; zaloPhone?: string | null; facebookId?: string | null; facebookMessengerId?: string | null; facebookProfileUrl?: string | null; preferredNotifyChannel?: string | null; notificationEnabled?: boolean }) =>
    api.patch<UserProfile>('/v1/auth/profile', data),
  changePassword: (data: { currentPassword: string; newPassword: string }) =>
    api.patch('/v1/auth/profile/password', data),
};

export const hotelApi = {
  list: () => api.get<Hotel[]>('/v1/admin/hotels'),
};

export interface DiningBillPayment {
  id: string;
  kind: 'payment' | 'refund' | 'adjustment';
  amount: string;
  method: string;
  reference?: string;
  note?: string;
  actor?: string;
  createdAt: string;
  metadata?: Record<string, any>;
}

export interface DiningBillOrderItem {
  id: string;
  quantity: number;
  unitPrice?: string;
  lineTotal?: string;
  itemSnapshot?: { name?: string | Record<string, string> } & Record<string, any>;
  options?: Record<string, any>;
}

export interface DiningBill {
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
  orders: Array<{ id: string; orderCode: string; status: string; total: string; items: DiningBillOrderItem[] }>;
  payments: DiningBillPayment[];
}

export interface DiningBillVietqr {
  enabled: boolean;
  paid?: boolean;
  qrPayload?: string;
  qrImageUrl?: string;
  amount?: number;
  transferContent?: string;
  bankCode?: string;
  accountNo?: string;
  accountName?: string;
  transactionStatus?: string;
}

export interface RestaurantTableBoardRow {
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
}

export const staffApi = {
  inbox: (params?: { hotelSlug?: string; department?: string; statusGroup?: string; limit?: number }) =>
    api.get<InboxResponse>('/v1/staff/me/inbox', { params }),
  miniApps: (params?: { hotelSlug?: string }) =>
    api.get<{ hotelId: string; items: MiniAppCatalog[] }>('/v1/staff/me/mini-app-catalogs', { params }),
  statusCatalogs: (params?: { hotelSlug?: string; domain?: string }) =>
    api.get<StatusCatalogResponse>('/v1/staff/me/status-catalogs', { params }),
  availability: (params?: { hotelSlug?: string; department?: string }) =>
    api.get<StaffAvailability>('/v1/staff/me/availability', { params }),
  updateAvailabilityStatus: (data: { hotelSlug?: string; department?: string; status?: StaffAvailabilityStatus; overrideOnTime?: string; overrideOffTime?: string; expiresAt?: string; reason?: string }) =>
    api.patch<StaffAvailability>('/v1/staff/me/availability/status', data),
  cancelOffworkRequest: (requestId: string, data: { hotelSlug?: string; department?: string; reason?: string }) =>
    api.patch<StaffAvailability>(`/v1/staff/me/availability/offwork-requests/${requestId}/cancel`, data),
  listOffworkApprovals: (hotelSlug: string, department?: string) =>
    api.get<StaffAvailability[]>(`/v1/admin/hotels/${hotelSlug}/staff-availability`, { params: { department } }),
  decideOffworkRequest: (hotelSlug: string, userId: string, requestId: string, data: { department?: string; decision: 'approved' | 'rejected'; managerNote?: string }) =>
    api.patch<StaffAvailability>(`/v1/admin/hotels/${hotelSlug}/staff-availability/${userId}/offwork-requests/${requestId}`, data),
  updateAvailabilitySettings: (data: { hotelSlug?: string; department?: string; defaultOnTime?: string; defaultOffTime?: string; workDays?: number[]; timezone?: string; offSoonMinutes?: number; autoStatusEnabled?: boolean }) =>
    api.patch<StaffAvailability>('/v1/staff/me/availability/settings', data),
  updateServiceStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/service-submissions/${id}/status`, data),
  quickReportService: (id: string, data: { hotelSlug?: string; text: string; autoApply?: boolean }) =>
    api.post(`/v1/staff/me/service-submissions/${id}/quick-report`, data),
  quickReportLaundry: (id: string, data: { hotelSlug?: string; text: string; autoApply?: boolean }) =>
    api.post(`/v1/staff/me/laundry-orders/${id}/quick-report`, data),
  assignService: (id: string, data: { hotelSlug?: string; assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }) =>
    api.patch(`/v1/staff/me/service-submissions/${id}/assignment`, data),
  handoverService: (id: string, data: { hotelSlug?: string; target?: 'next_shift' | 'department_pool' | 'general_pool'; assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }) =>
    api.patch(`/v1/staff/me/service-submissions/${id}/handover`, data),
  handoffConversations: (params?: { hotelSlug?: string; page?: number; limit?: number }) =>
    api.get<{ items: HandoffSession[]; total: number; page: number; limit: number; pages: number }>('/v1/staff/me/conversations/handoff', { params }),
  allConversations: (params?: { hotelSlug?: string; page?: number; limit?: number }) =>
    api.get<{ items: HandoffSession[]; total: number; page: number; limit: number; pages: number }>('/v1/staff/me/conversations', { params }),
  conversationMessages: (sessionId: string, params?: { hotelSlug?: string; limit?: number }) =>
    api.get<{ items: ConversationMessage[]; total: number; page: number; limit: number; pages: number }>(`/v1/staff/me/conversations/${sessionId}/messages`, { params }),
  streamConversations: (params: { hotelSlug: string; sessionId?: string }, onMessage: (message: ConversationMessage) => void) => {
    const search = new URLSearchParams({ hotelSlug: params.hotelSlug });
    if (params.sessionId) search.set('sessionId', params.sessionId);
    const token = localStorage.getItem('staff_token') ?? '';
    const fallback = () => streamSse(`${API_URL}/v1/staff/me/conversations/stream?${search.toString()}`, token ? { Authorization: `Bearer ${token}` } : {}, onMessage);
    return streamConversationSocket({ hotelId: params.hotelSlug, sessionId: params.sessionId }, { token }, onMessage, fallback);
  },
  decideAiDraft: (sessionId: string, draftId: string, data: { hotelSlug?: string; decision: 'approved' | 'edited' | 'rejected'; text?: string; lang?: string }) =>
    api.patch(`/v1/staff/me/conversations/${sessionId}/drafts/${draftId}`, data),
  updateConversationBotMode: (sessionId: string, data: { hotelSlug?: string; mode: 'ai_full' | 'human_full' | 'hybrid_forms_auto' | 'ai_suggest_human_approve' | 'inherit'; note?: string }) =>
    api.patch(`/v1/staff/me/conversations/${sessionId}/bot-mode`, data),
  sendConversationMessage: (sessionId: string, data: { hotelSlug?: string; text: string }) =>
    api.post(`/v1/staff/me/conversations/${sessionId}/messages`, data),
  updateFoodOrderStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/food-orders/${id}/status`, data),
  restaurantTables: (params: { hotelSlug?: string }) =>
    api.get<{ hotelId: string; tables: RestaurantTableBoardRow[] }>('/v1/staff/me/restaurant/tables', { params }),
  openRestaurantTable: (id: string, data: { hotelSlug?: string }) =>
    api.post(`/v1/staff/me/restaurant/tables/${id}/open`, data),
  diningBill: (id: string, params: { hotelSlug?: string }) =>
    api.get<DiningBill>(`/v1/staff/me/restaurant/dining-sessions/${id}`, { params }),
  diningBillVietqr: (id: string, params: { hotelSlug?: string }) =>
    api.get<DiningBillVietqr>(`/v1/staff/me/restaurant/dining-sessions/${id}/vietqr`, { params }),
  recordDiningPayment: (id: string, data: { hotelSlug?: string; amount: number; method: 'cash' | 'card' | 'bank_transfer' | 'other'; reference?: string; note?: string }) =>
    api.post<{ success: boolean; session: DiningBill }>(`/v1/staff/me/restaurant/dining-sessions/${id}/payments`, data),
  voidDiningPayment: (id: string, paymentId: string, data: { hotelSlug?: string; reason: string }) =>
    api.post<{ success: boolean; session: DiningBill }>(`/v1/staff/me/restaurant/dining-sessions/${id}/payments/${paymentId}/void`, data),
  closeDiningSession: (id: string, data: { hotelSlug?: string; note?: string }) =>
    api.post(`/v1/staff/me/restaurant/dining-sessions/${id}/close`, data),
  updateLaundryOrderStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/laundry-orders/${id}/status`, data),
  // Đợt 2c: kiểm đồ, ảnh tình trạng, báo sự cố
  laundryCatalog: (params: { hotelSlug?: string }) =>
    api.get<{ categories: any[]; items: any[]; prices: any[] }>('/v1/staff/me/laundry/catalog', { params }),
  getLaundryOrder: (id: string, params: { hotelSlug?: string }) =>
    api.get<Record<string, any>>(`/v1/staff/me/laundry/orders/${id}`, { params }),
  inspectLaundryOrder: (id: string, data: { lines: any[]; note?: string }, params: { hotelSlug?: string }) =>
    api.post<{ outcome: 'applied' | 'pending_guest'; total: number; order: Record<string, any> }>(`/v1/staff/me/laundry/orders/${id}/inspection`, data, { params }),
  reportLaundryIncident: (id: string, data: { lineId?: string; type: string; affectedQuantity?: number; description?: string; photos?: any[] }, params: { hotelSlug?: string }) =>
    api.post(`/v1/staff/me/laundry/orders/${id}/incidents`, data, { params }),
  uploadLaundryMedia: (file: File, params: { hotelSlug?: string }) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<Record<string, any>>('/v1/staff/me/laundry/media/upload', form, { params });
  },
  updateTransportRequestStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/transport-requests/${id}/status`, data),
  transportPartners: (params?: { hotelSlug?: string }) =>
    api.get<{ hotelId: string; partners: TransportPartner[] }>('/v1/staff/me/transport/partners', { params }),
  updateTransportRequest: (id: string, data: { hotelSlug?: string; partnerId?: string; driverName?: string; driverPhone?: string; vehiclePlate?: string; partnerPrice?: string; guestPrice?: string; internalNote?: string }) =>
    api.patch(`/v1/staff/me/transport-requests/${id}`, data),
  updateMaintenanceTicketStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/maintenance-tickets/${id}/status`, data),
  updateLostFoundCaseStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string; attachments?: Array<Record<string, any>> }) =>
    api.patch(`/v1/staff/me/lost-found-cases/${id}/status`, data),
  lostFoundStorageLocations: (params?: { hotelSlug?: string }) =>
    api.get<LostFoundStorageLocation[]>('/v1/staff/me/lost-found/storage-locations', { params }),
  storeLostFoundCase: (id: string, data: { hotelSlug?: string; storageLocationId: string; storageSlot?: string; note?: string; attachments?: Array<Record<string, any>> }) =>
    api.post(`/v1/staff/me/lost-found-cases/${id}/storage/store`, data),
  releaseLostFoundCase: (id: string, data: { hotelSlug?: string; note?: string; releasedByName?: string; attachments?: Array<Record<string, any>> }) =>
    api.post(`/v1/staff/me/lost-found-cases/${id}/storage/release`, data),
  uploadLostFoundMedia: (file: File, data: { hotelSlug?: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' }) => {
    const form = new FormData();
    form.append('file', file);
    if (data.hotelSlug) form.append('hotelSlug', data.hotelSlug);
    if (data.resourceType) form.append('resourceType', data.resourceType);
    return api.post<Record<string, any>>('/v1/staff/me/lost-found/media/upload', form);
  },
  addMaintenanceWorkLog: (id: string, data: { hotelSlug?: string; stage?: string; note?: string; attachments?: Array<Record<string, any>>; materials?: Array<Record<string, any>>; laborItems?: Array<Record<string, any>>; cost?: Record<string, any>; approval?: Record<string, any>; nextStatus?: string; payload?: Record<string, any> }) =>
    api.patch(`/v1/staff/me/maintenance-tickets/${id}/worklog`, data),
  getMaintenanceTicket: (id: string, params?: { hotelSlug?: string }) =>
    api.get<Record<string, any>>(`/v1/staff/me/maintenance-tickets/${id}`, { params }),
  uploadMaintenanceMedia: (file: File, data: { hotelSlug?: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' }) => {
    const form = new FormData();
    form.append('file', file);
    if (data.hotelSlug) form.append('hotelSlug', data.hotelSlug);
    if (data.resourceType) form.append('resourceType', data.resourceType);
    return api.post<Record<string, any>>('/v1/staff/me/maintenance/media/upload', form);
  },
};

export const internalRagApi = {
  query: (data: { hotelId: string; query: string; lang?: string; department?: string }) =>
    api.post<InternalRagQueryResponse>('/v1/internal-rag/query', data),
  answer: (data: { hotelId: string; query: string; lang?: string; department?: string }) =>
    api.post<InternalRagQueryResponse>('/v1/internal-rag/answer', data),
};

export const notificationApi = {
  unreadCount: (hotelId: string) => api.get<{ count: number }>('/v1/notifications/unread-count', { params: { hotelId } }),
  list: (params: { hotelId: string; status?: string; limit?: number }) =>
    api.get<{ items: AppNotification[] }>('/v1/notifications', { params }),
  markRead: (id: string) => api.patch<AppNotification>(`/v1/notifications/${id}/read`),
  archive: (id: string) => api.patch<AppNotification>(`/v1/notifications/${id}/archive`),
  markAllRead: (hotelId: string) => api.post<{ updated: number }>('/v1/notifications/mark-all-read', { hotelId }),
};
