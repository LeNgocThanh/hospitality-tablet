export type LocalizedText = string | Record<string, string>;

export interface Hotel {
  id: string;
  slug: string;
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  supportedLangs: string[];
  isActive: boolean;
  settings: {
    saveConversations?: boolean;
    botOperationMode?: 'ai_full' | 'human_full' | 'hybrid_forms_auto' | 'ai_suggest_human_approve';
    attendance?: {
      enabled?: boolean;
      latitude?: number;
      longitude?: number;
      allowedRadiusMeters?: number;
      maxAccuracyMeters?: number;
      requireCheckInPhoto?: boolean;
      requireCheckOutPhoto?: boolean;
      timezone?: string;
    };
    ragScoreThreshold?: number;
    ttsSpeed?: number;
    llmSystemPrompt?: string;
    timezone?: string;
    weatherLocation?: string;
    weatherSummary?: string;
    weatherNote?: string;
    fxRates?: Record<string, number>;
    liveApis?: LiveApiRule[];
    [key: string]: any;
  };
  createdAt: string;
}

export interface LiveApiRule {
  id: string;
  name: string;
  kind: 'time' | 'date' | 'weather' | 'fx_rate' | 'service_hours' | 'service_price' | 'custom';
  enabled: boolean;
  priority: number;
  source: 'live_api' | 'hotel_config' | 'fixed';
  provider?: string;
  config?: Record<string, any>;
  fallbackTo?: string[];
  defaultValue?: string;
  noDataMessage?: LocalizedText;
  applyAllHotels?: boolean;
  targetHotelIds?: string[];
}

export interface ServiceField {
  key: string;
  label: LocalizedText;
  type: 'text' | 'number' | 'select' | 'date' | 'time' | 'textarea' | 'phone' | 'email';
  role?: 'guest_name' | 'room_number' | 'guest_phone' | 'service_date' | 'service_time' | 'guest_note' | 'quantity';
  required?: boolean;
  placeholder?: LocalizedText;
  defaultValue?: any;
  options?: Array<{ label: LocalizedText; value: string } | string>;
  validation?: Record<string, any>;
  order?: number;
  helpText?: LocalizedText;
}

export interface ServiceRegistry {
  id: string;
  hotelId: string;
  serviceKey: string;
  catalogKey?: string;
  statusWorkflowKey?: string;
  departmentKey?: string;
  departmentKeys?: string[];
  name: LocalizedText;
  description?: LocalizedText;
  enabled: boolean;
  priority: number;
  triggers: string[];
  cta?: Record<string, any>;
  formSchema: ServiceField[];
  endpoint?: Record<string, any>;
  fallbackText?: LocalizedText;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCatalog {
  id: string;
  serviceKey: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  groupKey: string;
  enabled: boolean;
  priority: number;
  defaultTriggers: string[];
  defaultCta: Record<string, any>;
  defaultFormSchema: ServiceField[];
  defaultMetadata: Record<string, any>;
  statusDomain: string;
  statusWorkflowKey?: string;
  departmentKey?: string;
  departmentKeys?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentCatalog {
  id: string;
  departmentKey: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  color?: string;
  enabled: boolean;
  priority: number;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface MiniAppCatalog {
  id: string;
  appKey: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  route?: string;
  url?: string;
  launchMode?: 'iframe' | 'micro_frontend' | 'external';
  openMode?: 'modal' | 'full_screen' | 'new_tab' | 'inline';
  supportsIframe?: boolean;
  allowedOrigins?: string[];
  groupKey: string;
  enabled: boolean;
  priority: number;
  triggerKeywords?: string[];
  intentKeys?: string[];
  routingPriority?: number;
  statusDomain: string;
  statusWorkflowKey?: string;
  departmentKey?: string;
  departmentKeys?: string[];
  fallbackText?: LocalizedText;
  assignmentMode?: string;
  defaultAssigneePolicy?: Record<string, any>;
  terminalStatuses?: string[];
  cancelableStatuses?: string[];
  paymentStatuses?: string[];
  sla?: Record<string, any>;
  notificationRules?: Record<string, any>;
  escalationRules?: Record<string, any>;
  permissions?: Record<string, any>;
  requiredScopes?: Record<string, any>;
  contextSchema?: Record<string, any>;
  eventSchema?: Record<string, any>;
  inboxMapping?: Record<string, any>;
  payment?: Record<string, any>;
  ui?: Record<string, any>;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface HotelDepartment {
  id: string;
  hotelId: string;
  departmentKey: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  color?: string;
  enabled: boolean;
  priority: number;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface StatusCatalog {
  id: string;
  domain: string;
  value: string;
  label: LocalizedText;
  group: 'active' | 'ended' | 'error' | string;
  terminal: boolean;
  priority: number;
  color?: string;
  icon?: string;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export type ServiceSubmissionStatus =
  | 'draft'
  | 'submitted'
  | 'acknowledged'
  | 'processing'
  | 'completed'
  | 'sent'
  | 'failed'
  | 'cancelled';

export interface ServiceSubmission {
  id: string;
  hotelId: string;
  serviceId: string;
  service?: ServiceRegistry;
  conversationId?: string;
  lifecycleId?: string;
  sessionId?: string;
  sourceApiKeyId?: string;
  sourceApiKeyLabel?: string;
  sourceApiKeyType?: string;
  status: ServiceSubmissionStatus;
  payload: Record<string, any>;
  response?: Record<string, any>;
  internalNote?: string;
  assignedUserId?: string;
  assignedUserName?: string;
  assignedDepartmentKey?: string;
  assignedBy?: Record<string, any>;
  assignedAt?: string;
  error?: string;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceSubmissionEvent {
  id: string;
  submissionId: string;
  submission?: ServiceSubmission;
  eventType: string;
  payload: Record<string, any>;
  createdAt: string;
}

export interface FoodCategory {
  id: string;
  hotelId: string;
  key: string;
  name: LocalizedText;
  description?: LocalizedText;
  priority: number;
  enabled: boolean;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface FoodItem {
  id: string;
  hotelId: string;
  sku: string;
  type: 'item' | 'combo';
  name: LocalizedText;
  description?: LocalizedText;
  categoryId?: string;
  price: string;
  currency: string;
  media: Array<{ type: 'image' | 'video'; url: string; title?: LocalizedText; publicId?: string; resourceType?: string; originalName?: string }>;
  tags: string[];
  comboItems: Array<{ itemId: string; quantity: number; groupKey?: string; required?: boolean }>;
  options?: Record<string, any>;
  enabled: boolean;
  available: boolean;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface FoodMenu {
  id: string;
  hotelId: string;
  key: string;
  name: LocalizedText;
  description?: LocalizedText;
  enabled: boolean;
  isDefault: boolean;
  serviceWindow?: string;
  schedule?: Record<string, any>;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface FoodMenuEntry {
  id: string;
  hotelId: string;
  menuId: string;
  itemId: string;
  item?: FoodItem;
  priority: number;
  priceOverride?: string;
  tags: string[];
  enabled: boolean;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantTable {
  id: string;
  hotelId: string;
  tableCode: string;
  label: string;
  area?: string;
  seats?: number;
  status: 'active' | 'inactive' | 'maintenance';
  /** Version của QR in trên bàn; đổi QR thì tăng lên và QR cũ hết hiệu lực. */
  qrVersion?: number;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export type FoodOrderStatus = 'draft' | 'submitted' | 'accepted' | 'preparing' | 'ready' | 'served' | 'completed' | 'cancelled';
export type FoodOrderPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'refunded' | 'voided';
export type FoodOrderPaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'room_charge' | 'qr' | 'other';
export type DiningSessionStatus = 'open' | 'payment_pending' | 'paid' | 'completed' | 'cancelled';
export type DiningPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'refunded' | 'voided';

export interface FoodOrder {
  id: string;
  hotelId: string;
  orderCode: string;
  source: 'table' | 'online' | 'tablet' | 'voicebot' | 'staff';
  tableId?: string;
  tableCode?: string;
  guestName?: string;
  guestPhone?: string;
  roomNumber?: string;
  diningSessionId?: string;
  status: FoodOrderStatus;
  paymentStatus: FoodOrderPaymentStatus;
  paymentMethod?: FoodOrderPaymentMethod;
  paymentReference?: string;
  paymentNote?: string;
  subtotal: string;
  discountTotal: string;
  total: string;
  currency: string;
  note?: string;
  metadata?: Record<string, any>;
  items?: Array<{
    id: string;
    itemId: string;
    itemSnapshot: Record<string, any>;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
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
  updatedAt: string;
}

export interface DiningSession {
  id: string;
  hotelId: string;
  sessionCode: string;
  status: DiningSessionStatus;
  paymentStatus: DiningPaymentStatus;
  source: FoodOrder['source'];
  tableCode?: string;
  roomNumber?: string;
  guestName?: string;
  guestPhone?: string;
  sourceApiKeyId?: string;
  sourceSessionId?: string;
  subtotal: string;
  discountTotal: string;
  /** Phí phục vụ, VAT, làm tròn ở cấp bill (Q29). */
  serviceChargeTotal?: string;
  vatTotal?: string;
  roundingTotal?: string;
  total: string;
  /** Thu + điều chỉnh − hoàn. */
  paidTotal: string;
  currency: string;
  billingSnapshot?: {
    serviceChargePercent: number;
    vatPercent: number;
    pricesIncludeVat: boolean;
    vatOnServiceCharge: boolean;
    roundingUnit: number;
  } | null;
  /** Còn phải trả / tiền thừa (chỉ có ở API chi tiết bill). */
  balance?: { remaining: number; overpaid: number };
  metadata?: Record<string, any>;
  orders?: FoodOrder[];
  payments?: Array<{
    id: string;
    /** payment: thu; refund: hoàn (số âm); adjustment: điều chỉnh tolerance. */
    kind?: 'payment' | 'refund' | 'adjustment';
    amount: string;
    currency: string;
    method: FoodOrderPaymentMethod;
    metadata?: Record<string, any>;
    reference?: string;
    note?: string;
    actor?: string;
    createdAt: string;
  }>;
  events?: Array<{
    id: string;
    event: string;
    payload?: Record<string, any>;
    actor?: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface ApiKey {
  id: string;
  key: string;
  label: string;
  type?: 'tablet' | 'staff_device' | 'integration' | 'readonly';
  scopes?: string[];
  department?: string;
  context?: {
    locationType?: 'room' | 'table' | 'lobby' | 'public';
    roomNumber?: string;
    tableCode?: string;
    displayLabel?: string;
  };
  hotelId: string;
  isActive: boolean;
  lastUsedAt?: string;
  requestCount: number;
  createdAt: string;
}

export interface Conversation {
  id: string;
  hotelId: string;
  sessionId: string;
  lang: string;
  userText?: string;
  botText?: string;
  hadAudio: boolean;
  ragHit: boolean;
  ragChunks: number;
  sttDurationMs?: number;
  llmDurationMs?: number;
  ttsDurationMs?: number;
  totalDurationMs: number;
  llmProvider: string;
  ttsProvider: string;
  hadError: boolean;
  errorMessage?: string;
  meta?: Record<string, any>;
  createdAt: string;
}

export interface ConversationSurvey {
  id: string;
  hotelId: string;
  sessionId: string;
  score?: number;
  label?: string;
  comment?: string;
  meta?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationLifecycle {
  id: string;
  hotelId: string;
  sessionId: string;
  firstUserText?: string;
  lang: string;
  status: 'active' | 'idle' | 'closed' | 'reopened';
  turns: number;
  startedAt: string;
  lastActivityAt: string;
  idleSinceAt?: string;
  closedAt?: string;
  closeReason?: 'inactivity' | 'app_closed' | 'user_done' | 'handoff' | 'manual' | 'unknown';
  summary?: Record<string, any>;
  surveyStatus?: 'pending' | 'sent' | 'submitted' | 'skipped';
  surveySentAt?: string;
  surveyRespondedAt?: string;
  context?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
  survey?: ConversationSurvey | null;
}

export interface Stats {
  period: { from: string; to: string };
  summary: {
    total: number;
    errors: number;
    rag_hits: number;
    avg_duration_ms: number;
    avg_stt_ms: number;
    avg_tts_ms: number;
  };
  byLang: { lang: string; count: number }[];
  byDay: { date: string; count: number; avg_ms: number }[];
  byProvider: { provider: string; count: number }[];
  ragHitRate: number;
}

export interface Webhook {
  id: string;
  hotelId: string;
  url: string;
  secret: string;
  events: string[];
  isActive: boolean;
  failureCount: number;
  lastTriggeredAt?: string;
  lastErrorAt?: string;
  lastError?: string;
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  event: string;
  success: boolean;
  statusCode?: number;
  durationMs?: number;
  attempt: number;
  createdAt: string;
}

export interface HealthStatus {
  stt:     { provider: string; available: boolean };
  tts:     { provider: string; available: boolean };
  llm:     { provider: string; available: boolean };
  rag:     { qdrant: boolean; ollama: boolean };
  session: { provider: string };
}

export type TriggerType = 'keyword' | 'llm_intent' | 'rag_category' | 'always' | 'idle_timeout';
export type ActionType  = 'rag_search' | 'llm_generate' | 'inject_template' | 'append_cta' | 'set_variable' | 'webhook_call' | 'open_service_form';

export interface ScenarioTrigger {
  type:         TriggerType;
  keywords?:    string[];
  langs?:       string[];
  matchAll?:    boolean;
  intentNames?: string[];
  minConfidence?: number;
  categories?:  string[];
}

export interface CtaItem {
  type:  'video' | 'link' | 'booking' | 'phone' | 'map';
  icon?: string;
  label: Record<string, string>;
  url:   string;
}

export interface ScenarioAction {
  type:          ActionType;
  categories?:   string[];
  topK?:         number;
  systemPrompt?: string;
  temperature?:  number;
  maxTokens?:    number;
  position?:     'before_response' | 'after_response' | 'replace_response';
  templates?:    Record<string, string>;
  ctas?:         CtaItem[];
  variables?:    Record<string, string>;
  webhookId?:    string;
  url?:          string;
  method?:       'GET' | 'POST';
  serviceKey?:  string;
}

export interface Scenario {
  id:               string;
  hotelId:          string;
  name:             string;
  description?:     string;
  isActive:         boolean;
  priority:         number;
  triggers:         ScenarioTrigger[];
  triggerMode:      'any' | 'all';
  actions:          ScenarioAction[];
  langs?:           string[];
  timeRange?:       { start: string; end: string; timezone: string } | null;
  stopOnMatch:      boolean;
  matchCount:       number;
  lastMatchedAt?:   string;
  createdAt:        string;
  updatedAt:        string;
}

export interface ScenarioVersion {
  id: string;
  scenarioId: string;
  hotelId: string;
  scenarioName: string;
  versionNo: number;
  source: 'create' | 'update' | 'delete' | 'import' | 'rollback' | 'manual';
  snapshot: Record<string, any>;
  createdAt: string;
}

