import axios from 'axios';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export const api = axios.create({ baseURL: BASE });

// Inject JWT token từ localStorage
api.interceptors.request.use(cfg => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('admin_token');
    if (token) cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

// Auto redirect to login on 401
api.interceptors.response.use(
  res => res,
  err => {
    if (err.response?.status === 401 && typeof window !== 'undefined') {
      localStorage.removeItem('admin_token');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  },
);

export type AdminActor = {
  type?: 'env_admin' | 'user';
  userId?: string;
  username?: string;
  email?: string;
  role?: string;
  permissions?: string[];
  hotelIds?: string[];
  departments?: Record<string, string[]>;
};

export type UserProfile = {
  id: string;
  userId: string;
  avatarUrl?: string | null;
  telegramChatId?: string | null;
  telegramUsername?: string | null;
  zaloUserId?: string | null;
  zaloPhone?: string | null;
  facebookId?: string | null;
  facebookMessengerId?: string | null;
  facebookProfileUrl?: string | null;
  preferredNotifyChannel?: string | null;
  notificationEnabled: boolean;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
};

export type AppNotification = {
  id: string;
  hotelId: string;
  userId?: string | null;
  departmentKey?: string | null;
  roleKey?: string | null;
  eventType: string;
  title: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'unread' | 'read' | 'archived';
  sourceType?: string | null;
  sourceId?: string | null;
  actionUrl?: string | null;
  payload?: Record<string, any>;
  readAt?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NotificationRule = {
  id: string;
  hotelId: string;
  name: string;
  enabled: boolean;
  priority: number;
  conditions?: Record<string, any>;
  targets?: Array<Record<string, any>>;
  channels?: string[];
  template?: Record<string, any>;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
};

export type HotelUserMembership = {
  id: string;
  hotelId: string;
  userId: string;
  roleKeys?: string[];
  permissions?: string[];
  departmentKeys?: string[];
  isActive: boolean;
  metadata?: Record<string, any>;
  user?: {
    id: string;
    username?: string | null;
    email?: string | null;
    phone?: string | null;
    displayName?: string;
    isActive?: boolean;
  };
};

export type StaffWorkloadItem = {
  membership: HotelUserMembership;
  user?: HotelUserMembership['user'] | null;
  availability?: {
    status?: string;
    source?: string;
    effective?: Record<string, any>;
  };
  openCount: number;
  tasks?: Array<{
    id: string;
    kind: 'service_submission' | 'food_order' | 'laundry_order' | 'transport_request' | 'maintenance_ticket';
    code?: string;
    title: string;
    status: string;
    note?: string | null;
    departmentKeys?: string[];
    createdAt?: string;
    updatedAt?: string;
    dueAt?: string;
  }>;
  score: number;
  recommended: boolean;
  warning?: string | null;
};

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const authApi = {
  login: (identifier: string, password: string) =>
    api.post<{ accessToken: string; refreshToken?: string; actor?: AdminActor }>('/v1/auth/login', { identifier, password }),
  legacyLogin: (username: string, password: string) =>
    api.post<{ accessToken: string }>('/v1/admin/login', { username, password }),
  me: () => api.get<AdminActor>('/v1/auth/me'),
  legacyMe: () => api.get<AdminActor>('/v1/admin/me'),
  profile: () => api.get<{ user: any; profile: UserProfile }>('/v1/auth/profile'),
  updateProfile: (data: Partial<UserProfile> & { displayName?: string; email?: string | null; phone?: string | null }) =>
    api.patch<{ user: any; profile: UserProfile }>('/v1/auth/profile', data),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post<{ url: string; user: any; profile: UserProfile }>('/v1/auth/profile/avatar', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  changePassword: (data: { currentPassword: string; newPassword: string }) =>
    api.patch('/v1/auth/profile/password', data),
  profileEvents: () => api.get('/v1/auth/profile/events'),
};

// ─── Hotels ───────────────────────────────────────────────────────────────────
export const hotelApi = {
  list:           () => api.get('/v1/admin/hotels'),
  get:            (slug: string) => api.get(`/v1/admin/hotels/${slug}`),
  updateSettings: (slug: string, settings: any) =>
    api.patch(`/v1/admin/hotels/${slug}/settings`, settings),
  listLiveApis:   (slug: string) => api.get(`/v1/admin/hotels/${slug}/live-apis`),
  replaceLiveApis:(slug: string, rules: any[]) => api.put(`/v1/admin/hotels/${slug}/live-apis`, { rules }),
  listServices:   (slug: string) => api.get(`/v1/admin/hotels/${slug}/services`),
  listServiceCatalogs: () => api.get('/v1/admin/service-catalogs'),
  listStatusCatalogs: (domain?: string) => api.get('/v1/admin/status-catalogs', { params: { domain } }),
  listDepartmentCatalogs: () => api.get('/v1/admin/department-catalogs'),
  listMiniAppCatalogs: () => api.get('/v1/admin/mini-app-catalogs'),
  listStaffWorkload: (slug: string, department?: string) =>
    api.get<StaffWorkloadItem[]>(`/v1/admin/hotels/${slug}/staff-workload`, { params: { department } }),
  listStaffAvailability: (slug: string, department?: string) =>
    api.get(`/v1/admin/hotels/${slug}/staff-availability`, { params: { department } }),
  decideStaffOffworkRequest: (slug: string, userId: string, requestId: string, data: { department?: string; decision: 'approved' | 'rejected'; managerNote?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/staff-availability/${userId}/offwork-requests/${requestId}`, data),
  createServiceCatalog: (data: any) => api.post('/v1/admin/service-catalogs', data),
  updateServiceCatalog: (id: string, data: any) => api.put(`/v1/admin/service-catalogs/${id}`, data),
  deleteServiceCatalog: (id: string) => api.delete(`/v1/admin/service-catalogs/${id}`),
  createStatusCatalog: (data: any) => api.post('/v1/admin/status-catalogs', data),
  updateStatusCatalog: (id: string, data: any) => api.put(`/v1/admin/status-catalogs/${id}`, data),
  deleteStatusCatalog: (id: string) => api.delete(`/v1/admin/status-catalogs/${id}`),
  createDepartmentCatalog: (data: any) => api.post('/v1/admin/department-catalogs', data),
  updateDepartmentCatalog: (id: string, data: any) => api.put(`/v1/admin/department-catalogs/${id}`, data),
  deleteDepartmentCatalog: (id: string) => api.delete(`/v1/admin/department-catalogs/${id}`),
  createMiniAppCatalog: (data: any) => api.post('/v1/admin/mini-app-catalogs', data),
  updateMiniAppCatalog: (id: string, data: any) => api.put(`/v1/admin/mini-app-catalogs/${id}`, data),
  deleteMiniAppCatalog: (id: string) => api.delete(`/v1/admin/mini-app-catalogs/${id}`),
  listHotelDepartments: (slug: string) => api.get(`/v1/admin/hotels/${slug}/departments`),
  replaceHotelDepartments: (slug: string, departments: any[]) => api.put(`/v1/admin/hotels/${slug}/departments`, { departments }),
  listHotelUsers: (slug: string) => api.get<HotelUserMembership[]>(`/v1/admin/hotels/${slug}/users`),
  createService:  (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/services`, data),
  updateService:  (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/services/${id}`, data),
  deleteService:  (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/services/${id}`),
  reorderServices:(slug: string, items: { id: string; priority: number }[]) =>
    api.post(`/v1/admin/hotels/${slug}/services/reorder`, { items }),
  serviceSubmissions: (slug: string, serviceId?: string, sessionId?: string, from?: string, to?: string) =>
    api.get(`/v1/admin/hotels/${slug}/service-submissions`, { params: { serviceId, sessionId, from, to } }),
  serviceSubmissionMeta: (hotelSlug?: string) =>
    api.get('/v1/admin/service-submissions/meta', { params: { hotelSlug } }),
  updateServiceSubmissionStatus: (slug: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/service-submissions/${id}/status`, { status, note }),
  assignServiceSubmission: (slug: string, id: string, data: { assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/service-submissions/${id}/assignment`, data),
  bulkAssignServiceSubmissions: (slug: string, data: { submissionIds: string[]; assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/service-submissions/bulk-assign`, data),
  serviceAudit: (params?: {
    hotelSlug?: string; serviceId?: string; status?: string; eventType?: string;
    source?: string; search?: string; from?: string; to?: string; page?: number; limit?: number;
  }) => api.get('/v1/admin/service-audit', { params }),
  serviceOperationsReport: (params?: {
    hotelSlug?: string; from?: string; to?: string; groupBy?: 'day' | 'month' | 'quarter';
    departmentKey?: string; userId?: string; serviceId?: string;
  }) => api.get('/v1/admin/operations/reports/service', { params }),
  adminInsightAsk: (data: { question: string; hotelSlug?: string; from?: string; to?: string; lang?: string }) =>
    api.post('/v1/admin/insights/ask', data),
};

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
  startsAt?: string | null;
  endsAt?: string | null;
  schedule?: {
    days?: number[];
    timeRanges?: Array<{ start?: string; end?: string }>;
  };
  cta?: {
    type?: 'none' | 'url' | 'service' | 'mini_app';
    label?: Record<string, string>;
    url?: string;
    serviceKey?: string;
    appKey?: string;
    icon?: string;
  } | null;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
};

export const signageApi = {
  list: (slug: string) => api.get<SignageContent[]>(`/v1/admin/hotels/${slug}/signage`),
  analyticsSummary: (slug: string, params?: Record<string, any>) =>
    api.get(`/v1/admin/hotels/${slug}/signage/analytics/summary`, { params }),
  analyticsByContent: (slug: string, params?: Record<string, any>) =>
    api.get(`/v1/admin/hotels/${slug}/signage/analytics/by-content`, { params }),
  analyticsByDevice: (slug: string, params?: Record<string, any>) =>
    api.get(`/v1/admin/hotels/${slug}/signage/analytics/by-device`, { params }),
  analyticsEvents: (slug: string, params?: Record<string, any>) =>
    api.get(`/v1/admin/hotels/${slug}/signage/analytics/events`, { params }),
  create: (slug: string, data: Partial<SignageContent>) =>
    api.post<SignageContent>(`/v1/admin/hotels/${slug}/signage`, data),
  update: (slug: string, id: string, data: Partial<SignageContent>) =>
    api.put<SignageContent>(`/v1/admin/hotels/${slug}/signage/${id}`, data),
  delete: (slug: string, id: string) =>
    api.delete(`/v1/admin/hotels/${slug}/signage/${id}`),
  uploadMedia: (slug: string, file: File, resourceType: 'image' | 'video') => {
    const form = new FormData();
    form.append('file', file);
    form.append('resourceType', resourceType);
    return api.post(`/v1/admin/hotels/${slug}/signage/media/upload`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

export const restaurantApi = {
  listCategories: (slug: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/categories`),
  createCategory: (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/restaurant/categories`, data),
  updateCategory: (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/restaurant/categories/${id}`, data),
  deleteCategory: (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/restaurant/categories/${id}`),
  listItems:      (slug: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/items`),
  createItem:     (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/restaurant/items`, data),
  updateItem:     (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/restaurant/items/${id}`, data),
  deleteItem:     (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/restaurant/items/${id}`),
  uploadMedia:    (slug: string, file: File, resourceType: 'image' | 'video') => {
    const form = new FormData();
    form.append('file', file);
    form.append('resourceType', resourceType);
    return api.post(`/v1/admin/hotels/${slug}/restaurant/media/upload`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  deleteMedia:    (slug: string, data: { publicId: string; resourceType?: 'image' | 'video' | 'raw' | 'auto' }) =>
    api.post(`/v1/admin/hotels/${slug}/restaurant/media/delete`, data),
  listMenus:      (slug: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/menus`),
  createMenu:     (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/restaurant/menus`, data),
  updateMenu:     (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/restaurant/menus/${id}`, data),
  deleteMenu:     (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/restaurant/menus/${id}`),
  listMenuEntries:(slug: string, id: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/menus/${id}/entries`),
  replaceMenuEntries: (slug: string, id: string, entries: any[]) =>
    api.put(`/v1/admin/hotels/${slug}/restaurant/menus/${id}/entries`, { entries }),
  listTables:     (slug: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/tables`),
  createTable:    (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/restaurant/tables`, data),
  updateTable:    (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/restaurant/tables/${id}`, data),
  deleteTable:    (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/restaurant/tables/${id}`),
  getTableQrLink: (slug: string, id: string) =>
    api.get<{ hotelId: string; tableCode: string; v: number; sig: string }>(`/v1/admin/hotels/${slug}/restaurant/tables/${id}/qr-link`),
  rotateTableQr:  (slug: string, id: string) =>
    api.post<{ hotelId: string; tableCode: string; v: number; sig: string }>(`/v1/admin/hotels/${slug}/restaurant/tables/${id}/rotate-qr`),
  openTable:      (slug: string, id: string) => api.post(`/v1/admin/hotels/${slug}/restaurant/tables/${id}/open`),
  listPromotions: (slug: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/promotions`),
  createPromotion:(slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/restaurant/promotions`, data),
  updatePromotion:(slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/restaurant/promotions/${id}`, data),
  deletePromotion:(slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/restaurant/promotions/${id}`),
  listOrders:     (slug: string, params?: { status?: string; from?: string; to?: string; station?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/restaurant/orders`, { params }),
  listDiningSessions: (slug: string, params?: { status?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/restaurant/dining-sessions`, { params }),
  getDiningSession: (slug: string, id: string) =>
    api.get(`/v1/admin/hotels/${slug}/restaurant/dining-sessions/${id}`),
  addDiningPayment: (slug: string, id: string, data: { amount?: string | number; method?: string; reference?: string; note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/restaurant/dining-sessions/${id}/payments`, data),
  refundDiningPayment: (slug: string, id: string, data: { amount?: string | number; method?: string; reason: string; voidPaymentId?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/restaurant/dining-sessions/${id}/refunds`, data),
  listPaymentTransactions: (slug: string, params?: { status?: string; needsReview?: boolean; limit?: number }) =>
    api.get(`/v1/admin/hotels/${slug}/restaurant/payment-transactions`, { params }),
  confirmPaymentTransaction: (slug: string, id: string, data: { note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/restaurant/payment-transactions/${id}/confirm`, data),
  resolvePaymentReview: (slug: string, id: string, data: { resolution: 'accepted' | 'refunded_outside' | 'kept_as_tip' | 'assigned' | 'other'; note?: string; diningSessionId?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/restaurant/payment-transactions/${id}/resolve`, data),
  updateDiningSessionStatus: (slug: string, id: string, data: { status: string; note?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/restaurant/dining-sessions/${id}/status`, data),
  getOrder:       (slug: string, id: string) => api.get(`/v1/admin/hotels/${slug}/restaurant/orders/${id}`),
  updateOrderStatus: (slug: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/restaurant/orders/${id}/status`, { status, note }),
  updateOrderPaymentStatus: (slug: string, id: string, data: { paymentStatus: string; paymentMethod?: string; paymentReference?: string; paymentNote?: string; note?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/restaurant/orders/${id}/payment-status`, data),
  reportSummary:  (slug: string, params?: { from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/restaurant/reports/summary`, { params }),
};

/** Khoản ghi vào phòng còn chờ thu (đợt 2b), lễ tân thu lúc checkout. */
export const roomChargesApi = {
  list: (slug: string, params?: { roomNumber?: string }) => api.get(`/v1/admin/hotels/${slug}/room-charges`, { params }),
  settle: (slug: string, roomNumber: string, data: { method: string; reference?: string; note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/room-charges/${encodeURIComponent(roomNumber)}/settle`, data),
};

export const laundryApi = {
  listCategories: (slug: string) => api.get(`/v1/admin/hotels/${slug}/laundry/categories`),
  createCategory: (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/laundry/categories`, data),
  updateCategory: (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/laundry/categories/${id}`, data),
  deleteCategory: (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/laundry/categories/${id}`),
  listItems:      (slug: string) => api.get(`/v1/admin/hotels/${slug}/laundry/items`),
  createItem:     (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/laundry/items`, data),
  updateItem:     (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/laundry/items/${id}`, data),
  deleteItem:     (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/laundry/items/${id}`),
  listPrices:     (slug: string) => api.get(`/v1/admin/hotels/${slug}/laundry/prices`),
  createPrice:    (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/laundry/prices`, data),
  updatePrice:    (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/laundry/prices/${id}`, data),
  deletePrice:    (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/laundry/prices/${id}`),
  listOrders:     (slug: string, params?: { status?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/laundry/orders`, { params }),
  getOrder:       (slug: string, id: string) => api.get(`/v1/admin/hotels/${slug}/laundry/orders/${id}`),
  updateOrderStatus: (slug: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/laundry/orders/${id}/status`, { status, note }),
  listBills:      (slug: string, params?: { paymentStatus?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/laundry/bills`, { params }),
  listPaymentTransactions: (slug: string, params?: { status?: string; limit?: number }) =>
    api.get(`/v1/admin/hotels/${slug}/laundry/payment-transactions`, { params }),
  confirmPaymentTransaction: (slug: string, id: string, data: { note?: string; acceptShortfall?: boolean }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/payment-transactions/${id}/confirm`, data),
  // Đợt 2b: thu/hoàn/ghi phòng ghi vào sổ giao dịch; trạng thái thanh toán tính từ sổ.
  recordPayment: (slug: string, id: string, data: { amount?: number; method: string; reference?: string; note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${id}/payments`, data),
  refundPayment: (slug: string, id: string, data: { amount?: number; voidPaymentId?: string; method?: string; reason: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${id}/refunds`, data),
  chargeToRoom: (slug: string, id: string, data: { verifyRoom?: boolean; note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${id}/room-charge`, data),
  voidRoomCharge: (slug: string, id: string, data: { reason: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${id}/room-charge/void`, data),
  writeOff: (slug: string, id: string, data: { reason: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${id}/write-off`, data),
  reportSummary:  (slug: string, params?: { from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/laundry/reports/summary`, { params }),
  // Đợt 2d: QR khách ngoài
  getPublicQr: (slug: string) => api.get<{ hotelId: string; v: number; sig: string; enabled: boolean }>(`/v1/admin/hotels/${slug}/laundry/public-qr`),
  rotatePublicQr: (slug: string) => api.post<{ hotelId: string; v: number; sig: string; enabled: boolean }>(`/v1/admin/hotels/${slug}/laundry/public-qr/rotate`),
  // Đợt 2c: kiểm đồ, ảnh tình trạng, sự cố/bồi thường
  inspectOrder: (slug: string, id: string, data: { lines: any[]; note?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${id}/inspection`, data),
  uploadMedia: (slug: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post(`/v1/admin/hotels/${slug}/laundry/media/upload`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  listIncidents: (slug: string, params?: { orderId?: string; status?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/laundry/incidents`, { params }),
  createIncident: (slug: string, orderId: string, data: { lineId?: string; type: string; affectedQuantity?: number; description?: string; photos?: any[] }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/orders/${orderId}/incidents`, data),
  updateIncident: (slug: string, id: string, data: { status?: string; note?: string; photos?: any[] }) =>
    api.patch(`/v1/admin/hotels/${slug}/laundry/incidents/${id}`, data),
  resolveIncident: (slug: string, id: string, data: { note: string; compensationMode?: 'waive' | 'payout'; compensationAmount?: number; method?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/laundry/incidents/${id}/resolve`, data),
};

export const transportApi = {
  listPartners: (slug: string) => api.get(`/v1/admin/hotels/${slug}/transport/partners`),
  createPartner: (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/transport/partners`, data),
  updatePartner: (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/transport/partners/${id}`, data),
  deletePartner: (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/transport/partners/${id}`),
  listRequests: (slug: string, params?: { status?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/transport/requests`, { params }),
  getRequest: (slug: string, id: string) => api.get(`/v1/admin/hotels/${slug}/transport/requests/${id}`),
  updateRequest: (slug: string, id: string, data: any) =>
    api.patch(`/v1/admin/hotels/${slug}/transport/requests/${id}`, data),
  updateStatus: (slug: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/transport/requests/${id}/status`, { status, note }),
  updatePaymentStatus: (slug: string, id: string, data: { paymentStatus: string; method?: string; reference?: string; note?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/transport/requests/${id}/payment-status`, data),
  reportSummary: (slug: string, params?: { from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/transport/reports/summary`, { params }),
};

export const lostFoundApi = {
  listCases: (slug: string, params?: { status?: string; type?: string; from?: string; to?: string; q?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/lost-found/cases`, { params }),
  createCase: (slug: string, data: any) =>
    api.post(`/v1/admin/hotels/${slug}/lost-found/cases`, data),
  getCase: (slug: string, id: string) =>
    api.get(`/v1/admin/hotels/${slug}/lost-found/cases/${id}`),
  updateCase: (slug: string, id: string, data: any) =>
    api.patch(`/v1/admin/hotels/${slug}/lost-found/cases/${id}`, data),
  updateStatus: (slug: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/lost-found/cases/${id}/status`, { status, note }),
  createTask: (slug: string, id: string, data: any) =>
    api.post(`/v1/admin/hotels/${slug}/lost-found/cases/${id}/tasks`, data),
  updateTaskStatus: (slug: string, id: string, taskId: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/lost-found/cases/${id}/tasks/${taskId}/status`, { status, note }),
  listStorageLocations: (slug: string) =>
    api.get(`/v1/admin/hotels/${slug}/lost-found/storage-locations`, { params: { includeDisabled: true } }),
  createStorageLocation: (slug: string, data: any) =>
    api.post(`/v1/admin/hotels/${slug}/lost-found/storage-locations`, data),
  updateStorageLocation: (slug: string, id: string, data: any) =>
    api.patch(`/v1/admin/hotels/${slug}/lost-found/storage-locations/${id}`, data),
  deleteStorageLocation: (slug: string, id: string) =>
    api.delete(`/v1/admin/hotels/${slug}/lost-found/storage-locations/${id}`),
  storeCase: (slug: string, id: string, data: any) =>
    api.post(`/v1/admin/hotels/${slug}/lost-found/cases/${id}/storage/store`, data),
  releaseCase: (slug: string, id: string, data: any) =>
    api.post(`/v1/admin/hotels/${slug}/lost-found/cases/${id}/storage/release`, data),
  uploadMedia: (slug: string, file: File, resourceType?: 'image' | 'video' | 'raw' | 'auto') => {
    const form = new FormData();
    form.append('file', file);
    if (resourceType) form.append('resourceType', resourceType);
    return api.post(`/v1/admin/hotels/${slug}/lost-found/media/upload`, form);
  },
};

export const maintenanceApi = {
  listCategories: (slug: string) => api.get(`/v1/admin/hotels/${slug}/maintenance/categories`),
  createCategory: (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/maintenance/categories`, data),
  updateCategory: (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/maintenance/categories/${id}`, data),
  deleteCategory: (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/maintenance/categories/${id}`),
  listTickets: (slug: string, params?: { status?: string; severity?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/maintenance/tickets`, { params }),
  createTicket: (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/maintenance/tickets`, data),
  getTicket: (slug: string, id: string) => api.get(`/v1/admin/hotels/${slug}/maintenance/tickets/${id}`),
  updateTicketStatus: (slug: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/admin/hotels/${slug}/maintenance/tickets/${id}/status`, { status, note }),
  assignTicket: (slug: string, id: string, data: { assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/maintenance/tickets/${id}/assignment`, data),
  addWorkLog: (slug: string, id: string, data: { stage?: string; note?: string; attachments?: Array<Record<string, any>>; materials?: Array<Record<string, any>>; laborItems?: Array<Record<string, any>>; cost?: Record<string, any>; approval?: Record<string, any>; checklist?: Record<string, any>; nextStatus?: string; payload?: Record<string, any> }) =>
    api.post(`/v1/admin/hotels/${slug}/maintenance/tickets/${id}/worklogs`, data),
  uploadMedia: (slug: string, file: File, resourceType?: 'image' | 'video' | 'raw' | 'auto') => {
    const form = new FormData();
    form.append('file', file);
    if (resourceType) form.append('resourceType', resourceType);
    return api.post(`/v1/admin/hotels/${slug}/maintenance/media/upload`, form);
  },
  deleteMedia: (slug: string, data: { publicId: string; resourceType?: string }) =>
    api.post(`/v1/admin/hotels/${slug}/maintenance/media/delete`, data),
  reportSummary: (slug: string, params?: { from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/maintenance/reports/summary`, { params }),
  listKnowledgeCases: (slug: string, params?: { status?: string; categoryId?: string; sourceTicketId?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases`, { params }),
  getKnowledgeCase: (slug: string, id: string) =>
    api.get(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases/${id}`),
  updateKnowledgeCase: (slug: string, id: string, data: any) =>
    api.put(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases/${id}`, data),
  updateKnowledgeCaseStatus: (slug: string, id: string, status: string) =>
    api.patch(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases/${id}/status`, { status }),
  deleteKnowledgeCase: (slug: string, id: string) =>
    api.delete(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases/${id}`),
  publishKnowledgeCase: (slug: string, id: string, data: { targetType: string; targetId?: string; payloadSnapshot?: Record<string, any> }) =>
    api.post(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases/${id}/publish`, data),
  listKnowledgePublications: (slug: string, id: string) =>
    api.get(`/v1/admin/hotels/${slug}/maintenance/knowledge-cases/${id}/publications`),
  createKnowledgeCaseFromTicket: (slug: string, ticketId: string) =>
    api.post(`/v1/admin/hotels/${slug}/maintenance/tickets/${ticketId}/knowledge-case`),
};

export const expenseApi = {
  listRecords: (slug: string, params?: { status?: string; sourceType?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/expenses`, { params }),
  listApprovals: (slug: string, params?: { status?: string; sourceType?: string; from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/expense-approvals`, { params }),
  decideApproval: (slug: string, id: string, data: { decision: 'approved' | 'rejected'; note?: string }) =>
    api.patch(`/v1/admin/hotels/${slug}/expense-approvals/${id}/decision`, data),
  reportSummary: (slug: string, params?: { from?: string; to?: string }) =>
    api.get(`/v1/admin/hotels/${slug}/expenses/reports/summary`, { params }),
};

// ─── API Keys ─────────────────────────────────────────────────────────────────
export const apiKeyApi = {
  list:   (slug: string) => api.get(`/v1/admin/hotels/${slug}/api-keys`),
  create: (slug: string, label: string, type = 'tablet', scopes?: string[], department?: string, context?: Record<string, any>) =>
    api.post(`/v1/admin/hotels/${slug}/api-keys`, { label, type, scopes, department, context }),
  update: (id: string, data: { label?: string; type?: string; scopes?: string[]; department?: string; context?: Record<string, any> }) =>
    api.put(`/v1/admin/api-keys/${id}`, data),
  revoke: (id: string) => api.delete(`/v1/admin/api-keys/${id}`),
};

export const staffApi = {
  meInbox: (params?: { hotelSlug?: string; department?: string; statusGroup?: string; limit?: number }) =>
    api.get('/v1/staff/me/inbox', { params }),
  meUpdateServiceStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/service-submissions/${id}/status`, data),
  meAssignServiceSubmission: (id: string, data: { hotelSlug?: string; assignedUserId?: string; assignedUserName?: string; assignedDepartmentKey?: string; note?: string }) =>
    api.patch(`/v1/staff/me/service-submissions/${id}/assignment`, data),
  meUpdateFoodOrderStatus: (id: string, data: { hotelSlug?: string; status: string; note?: string }) =>
    api.patch(`/v1/staff/me/food-orders/${id}/status`, data),
  meUpdateFoodOrderPaymentStatus: (id: string, data: { hotelSlug?: string; paymentStatus: string; paymentMethod?: string; paymentReference?: string; paymentNote?: string; note?: string }) =>
    api.patch(`/v1/staff/me/food-orders/${id}/payment-status`, data),
  inbox: (apiKey: string, params?: { department?: string; statusGroup?: string; limit?: number }) =>
    api.get('/v1/staff/inbox', { params, headers: { 'X-API-Key': apiKey } }),
  updateServiceStatus: (apiKey: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/staff/service-submissions/${id}/status`, { status, note }, { headers: { 'X-API-Key': apiKey } }),
  updateFoodOrderStatus: (apiKey: string, id: string, status: string, note?: string) =>
    api.patch(`/v1/staff/food-orders/${id}/status`, { status, note }, { headers: { 'X-API-Key': apiKey } }),
  updateFoodOrderPaymentStatus: (apiKey: string, id: string, data: { paymentStatus: string; paymentMethod?: string; paymentReference?: string; paymentNote?: string; note?: string }) =>
    api.patch(`/v1/staff/food-orders/${id}/payment-status`, data, { headers: { 'X-API-Key': apiKey } }),
};

// ─── Analytics ────────────────────────────────────────────────────────────────
export const analyticsApi = {
  stats:         (slug: string, from?: string, to?: string) =>
    api.get(`/v1/admin/hotels/${slug}/stats`, { params: { from, to } }),
  conversations: (slug: string, page = 1, limit = 20) =>
    api.get(`/v1/admin/hotels/${slug}/conversations`, { params: { page, limit } }),
  lifecycle:     (slug: string, page = 1, limit = 20) =>
    api.get(`/v1/admin/hotels/${slug}/lifecycle`, { params: { page, limit } }),
  errors:        (slug: string) => api.get(`/v1/admin/hotels/${slug}/errors`),
};

// ─── Webhooks ─────────────────────────────────────────────────────────────────
export const webhookApi = {
  list:          (slug: string) => api.get(`/v1/admin/hotels/${slug}/webhooks`),
  create:        (slug: string, data: any) =>
    api.post(`/v1/admin/hotels/${slug}/webhooks`, data),
  delete:        (id: string) => api.delete(`/v1/admin/webhooks/${id}`),
  rotateSecret:  (id: string) => api.post(`/v1/admin/webhooks/${id}/rotate-secret`),
  deliveries:    (id: string) => api.get(`/v1/admin/webhooks/${id}/deliveries`),
};

// ─── Health ───────────────────────────────────────────────────────────────────
export const healthApi = {
  check: () => api.get('/v1/health'),
};

// ─── Scenarios ────────────────────────────────────────────────────────────────
export const scenarioApi = {
  list:               (slug: string) => api.get(`/v1/admin/hotels/${slug}/scenarios`),
  create:             (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/scenarios`, data),
  cloneOne:           (slug: string, id: string, targetSlug: string) =>
                        api.post(`/v1/admin/hotels/${slug}/scenarios/${id}/clone`, { targetSlug }),
  cloneMany:          (slug: string, ids: string[], targetSlug: string) =>
                        api.post(`/v1/admin/hotels/${slug}/scenarios/clone`, { ids, targetSlug }),
  update:             (slug: string, id: string, data: any) => api.put(`/v1/admin/hotels/${slug}/scenarios/${id}`, data),
  delete:             (slug: string, id: string) => api.delete(`/v1/admin/hotels/${slug}/scenarios/${id}`),
  toggle:             (slug: string, id: string) => api.patch(`/v1/admin/hotels/${slug}/scenarios/${id}/toggle`),
  versions:           (slug: string, id: string) => api.get(`/v1/admin/hotels/${slug}/scenarios/${id}/versions`),
  rollback:           (slug: string, id: string, versionId: string) =>
                        api.post(`/v1/admin/hotels/${slug}/scenarios/${id}/versions/${versionId}/rollback`),
  reorder:            (slug: string, items: { id: string; priority: number }[]) =>
                        api.post(`/v1/admin/hotels/${slug}/scenarios/reorder`, { items }),
  getTemplates:       (slug: string) => api.get(`/v1/admin/hotels/${slug}/scenarios/templates`),
  createFromTemplate: (slug: string, templateId: string) =>
                        api.post(`/v1/admin/hotels/${slug}/scenarios/templates/${templateId}`),
};

// ─── Test Scenario ────────────────────────────────────────────────────────────
export const testApi = {
  chat: (slug: string, apiKey: string, text: string, lang?: string) =>
    api.post('/v1/chat', {
      text,
      sessionId:     `admin-test-${Date.now()}`,
      hotelId:       slug,
      preferredLang: lang,
    }, {
      headers: { 'X-API-Key': apiKey },
    }),

  health: () => api.get('/v1/health'),
};

// ─── Scenario Export/Import ───────────────────────────────────────────────────
export const scenarioIoApi = {
  exportAll: (slug: string) =>
    api.get(`/v1/admin/hotels/${slug}/scenarios/export`, { responseType: 'text' }),
  exportOne: (slug: string, id: string) =>
    api.get(`/v1/admin/hotels/${slug}/scenarios/${id}/export`, { responseType: 'text' }),
  importText: (slug: string, yaml: string) =>
    api.post(`/v1/admin/hotels/${slug}/scenarios/import/text`, { yaml }),
  importFile: (slug: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post(`/v1/admin/hotels/${slug}/scenarios/import`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

// ─── Scenario Export/Import ────────────────────────────────────────────────
export const scenarioExportApi = {
  exportAll: (slug: string) =>
    api.get(`/v1/admin/hotels/${slug}/scenarios/export`, { responseType: 'text' }),

  exportOne: (slug: string, id: string) =>
    api.get(`/v1/admin/hotels/${slug}/scenarios/${id}/export`, { responseType: 'text' }),

  importFile: (slug: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.post(`/v1/admin/hotels/${slug}/scenarios/import`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  importText: (slug: string, yaml: string) =>
    api.post(`/v1/admin/hotels/${slug}/scenarios/import/text`, { yaml }),
};

// ─── RAG Knowledge Base ───────────────────────────────────────────────────────
export const ragApi = {
  // Upload file (PDF/DOCX/TXT/MD)
  uploadFile: (hotelId: string, file: File, meta: {
    lang: string; category: string; documentId?: string; hotelIds?: string[];
  }) => {
    const form = new FormData();
    form.append('file', file);
    form.append('hotelId', hotelId);
    for (const targetHotelId of meta.hotelIds ?? []) form.append('hotelIds', targetHotelId);
    form.append('lang', meta.lang);
    form.append('category', meta.category);
    if (meta.documentId) form.append('documentId', meta.documentId);
    return api.post('/v1/rag/ingest/file', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  // Ingest text chunks trực tiếp
  ingestText: (data: {
    hotelId: string; hotelIds?: string[]; lang: string; category: string;
    documentId: string; filename?: string; chunks: string[];
  }) => api.post('/v1/rag/ingest', data),

  listDocuments: (hotelId: string) =>
    api.get('/v1/rag/documents', { params: { hotelId } }),

  quality: (params: { hotelId?: string; documentId?: string; minChars?: number; maxChars?: number }) =>
    api.get('/v1/rag/quality', { params }),

  // Xóa document
  getDocument: (documentId: string) =>
    api.get(`/v1/rag/document/${documentId}`),

  updateDocument: (documentId: string, data: {
    hotelId: string; lang: string; category: string; filename: string; chunks: string[];
  }) => api.put(`/v1/rag/document/${documentId}`, data),

  cloneDocument: (documentId: string, targetHotelIds: string[]) =>
    api.post(`/v1/rag/document/${documentId}/clone`, { targetHotelIds }),

  deleteDocument: (documentId: string, hotelId?: string) =>
    api.delete(`/v1/rag/document/${documentId}`, { params: { hotelId } }),

  // Search test
  searchTest: (hotelId: string, query: string, lang: string, apiKey: string) =>
    api.post('/v1/chat', {
      text: query, sessionId: `rag-test-${Date.now()}`,
      hotelId, preferredLang: lang,
    }, {
      headers: { 'X-API-Key': apiKey },
    }),
};

export const internalRagApi = {
  uploadFile: (hotelId: string, file: File, meta: {
    lang: string; category: string; documentId?: string; hotelIds?: string[];
    hotelScope?: 'all' | 'specific'; departmentScope?: 'all' | 'specific'; department?: string; serviceKey?: string;
  }) => {
    const form = new FormData();
    form.append('file', file);
    form.append('hotelId', hotelId);
    for (const targetHotelId of meta.hotelIds ?? []) form.append('hotelIds', targetHotelId);
    form.append('lang', meta.lang);
    form.append('category', meta.category);
    if (meta.documentId) form.append('documentId', meta.documentId);
    if (meta.hotelScope) form.append('hotelScope', meta.hotelScope);
    if (meta.departmentScope) form.append('departmentScope', meta.departmentScope);
    if (meta.department) form.append('department', meta.department);
    if (meta.serviceKey) form.append('serviceKey', meta.serviceKey);
    return api.post('/v1/internal-rag/ingest/file', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  ingestText: (data: {
    hotelId: string; hotelIds?: string[]; lang: string; category: string;
    documentId: string; filename?: string; chunks: string[];
    hotelScope?: 'all' | 'specific'; departmentScope?: 'all' | 'specific'; department?: string; serviceKey?: string;
  }) => api.post('/v1/internal-rag/ingest', data),

  listDocuments: (hotelId: string) =>
    api.get('/v1/internal-rag/documents', { params: { hotelId } }),

  quality: (params: { hotelId?: string; documentId?: string; minChars?: number; maxChars?: number }) =>
    api.get('/v1/internal-rag/quality', { params }),

  getDocument: (documentId: string) =>
    api.get(`/v1/internal-rag/document/${documentId}`),

  updateDocument: (documentId: string, data: {
    hotelId: string; lang: string; category: string; filename: string; chunks: string[];
    hotelScope?: 'all' | 'specific'; departmentScope?: 'all' | 'specific'; department?: string; serviceKey?: string;
  }) => api.put(`/v1/internal-rag/document/${documentId}`, data),

  deleteDocument: (documentId: string, hotelId?: string) =>
    api.delete(`/v1/internal-rag/document/${documentId}`, { params: { hotelId } }),

  query: (data: { hotelId: string; query: string; lang?: string; department?: string }) =>
    api.post('/v1/internal-rag/query', data),
};

// ─── Conversations ────────────────────────────────────────────────────────────
export const conversationApi = {
  list: (slug: string, params: {
    page?: number; limit?: number;
    lang?: string; from?: string; to?: string;
    search?: string; ragHit?: boolean; hadError?: boolean;
    sessionId?: string;
  }) => api.get(`/v1/admin/hotels/${slug}/conversations`, { params }),

  errors: (slug: string) => api.get(`/v1/admin/hotels/${slug}/errors`),

  stats:  (slug: string, from?: string, to?: string) =>
    api.get(`/v1/admin/hotels/${slug}/stats`, { params: { from, to } }),

  lifecycle: (slug: string, page = 1, limit = 20) =>
    api.get(`/v1/admin/hotels/${slug}/lifecycle`, { params: { page, limit } }),

  surveys: (slug: string, page = 1, limit = 20) =>
    api.get(`/v1/admin/hotels/${slug}/surveys`, { params: { page, limit } }),

  replayTest: (slug: string, sessionId: string) =>
    api.post(`/v1/admin/hotels/${slug}/sessions/${sessionId}/replay-test`),
};

export const routingTestApi = {
  analyze: (hotelSlug: string) =>
    api.get('/v1/admin/routing-tests/analyze', { params: { hotelSlug } }),
  dryRun: (data: { hotelSlug: string; text: string; lang?: string }) =>
    api.post('/v1/admin/routing-tests/dry-run', data),
};

export type BotTestCase = {
  id: string;
  hotelId: string;
  name?: string | null;
  source: string;
  sourceId?: string | null;
  lang: string;
  question: string;
  expectedSource?: string | null;
  expectedAnswer?: string | null;
  expectedKeywords?: string[];
  metadata?: Record<string, any>;
  enabled: boolean;
  lastStatus?: string | null;
  lastResult?: Record<string, any> | null;
  lastRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export const botQualityApi = {
  listCases: (slug: string, params?: { enabled?: string; source?: string; search?: string }) =>
    api.get<BotTestCase[]>(`/v1/admin/hotels/${slug}/bot-test-cases`, { params }),
  createCase: (slug: string, data: Partial<BotTestCase>) =>
    api.post<BotTestCase>(`/v1/admin/hotels/${slug}/bot-test-cases`, data),
  updateCase: (slug: string, id: string, data: Partial<BotTestCase>) =>
    api.patch<BotTestCase>(`/v1/admin/hotels/${slug}/bot-test-cases/${id}`, data),
  deleteCase: (slug: string, id: string) =>
    api.delete(`/v1/admin/hotels/${slug}/bot-test-cases/${id}`),
  runCase: (slug: string, id: string) =>
    api.post(`/v1/admin/hotels/${slug}/bot-test-cases/${id}/run`),
};

export const notificationApi = {
  list: (params?: { hotelId?: string; status?: string; priority?: string; page?: number; limit?: number }) =>
    api.get<{ items: AppNotification[]; total: number; page: number; limit: number; pages: number }>('/v1/notifications', { params }),
  unreadCount: (hotelId?: string) =>
    api.get<{ count: number }>('/v1/notifications/unread-count', { params: { hotelId } }),
  rules: (hotelId: string) =>
    api.get<NotificationRule[]>('/v1/notifications/rules', { params: { hotelId } }),
  createRule: (data: Partial<NotificationRule>) =>
    api.post<NotificationRule>('/v1/notifications/rules', data),
  updateRule: (id: string, data: Partial<NotificationRule>) =>
    api.patch<NotificationRule>(`/v1/notifications/rules/${id}`, data),
  deleteRule: (id: string) =>
    api.delete<{ deleted: boolean }>(`/v1/notifications/rules/${id}`),
  markRead: (id: string) =>
    api.patch<AppNotification>(`/v1/notifications/${id}/read`),
  archive: (id: string) =>
    api.patch<AppNotification>(`/v1/notifications/${id}/archive`),
  markAllRead: (hotelId?: string) =>
    api.post<{ updated: number }>('/v1/notifications/mark-all-read', { hotelId }),
};
