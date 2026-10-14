/**
 * Scenario Engine Types
 *
 * Luồng xử lý:
 * 1. User gửi câu hỏi
 * 2. ScenarioEngine.match() → tìm kịch bản phù hợp (theo priority)
 * 3. Nếu match → chạy actions theo thứ tự
 * 4. Actions có thể: RAG search, LLM generate, inject template, append CTA
 * 5. Kết quả cuối inject vào LLM prompt hoặc trả thẳng
 */

// ─── Trigger — điều kiện để kích hoạt kịch bản ────────────────────────────────

export interface KeywordTrigger {
  type:     'keyword';
  keywords: string[];       // ['du lịch', 'tour', 'travel', 'tham quan']
  langs?:   string[];       // chỉ match ngôn ngữ này, null = tất cả
  matchAll?: boolean;       // true = phải có tất cả keyword, false = có 1 là đủ
}

export interface LlmIntentTrigger {
  type:        'llm_intent';
  intentNames: string[];    // ['travel_inquiry', 'tour_booking']
  minConfidence?: number;   // override default confidence threshold
  // Bot sẽ gọi LLM classify nếu keyword không match
}

export interface CategoryTrigger {
  type:       'rag_category';
  categories: string[];    // chỉ chạy khi RAG trả về chunks từ category này
}

export interface AlwaysTrigger {
  type: 'always';          // luôn chạy (dùng cho scenario mặc định)
}

export type ScenarioTrigger =
  | KeywordTrigger
  | LlmIntentTrigger
  | CategoryTrigger
  | AlwaysTrigger;

// ─── Action — hành động khi kịch bản được kích hoạt ──────────────────────────

export interface RagSearchAction {
  type:       'rag_search';
  categories?: string[];   // giới hạn tìm trong category nào, null = tất cả
  topK?:       number;     // override RAG_TOP_K
}

export interface LlmGenerateAction {
  type:          'llm_generate';
  systemPrompt?: string;   // override system prompt cho action này
  temperature?:  number;
  maxTokens?:    number;
}

export interface InjectTemplateAction {
  type:     'inject_template';
  position: 'before_response' | 'after_response' | 'replace_response';
  // Template hỗ trợ variables:
  // {{user_text}}  — câu hỏi gốc
  // {{bot_text}}   — câu trả lời LLM
  // {{lang}}       — ngôn ngữ detect
  // {{hotel_name}} — tên khách sạn
  templates: Record<string, string>;  // key = lang code, value = template
  // Ví dụ:
  // {
  //   "vi": "{{bot_text}}\n\n🎬 Xem thêm video du lịch: {{cta_url}}",
  //   "en": "{{bot_text}}\n\n🎬 Watch travel videos: {{cta_url}}"
  // }
}

export interface AppendCtaAction {
  type:    'append_cta';
  ctas:    CtaItem[];
}

export interface CtaItem {
  label:    Record<string, string>;  // { vi: 'Xem video', en: 'Watch video' }
  url:      string;
  icon?:    string;                  // emoji hoặc URL icon
  type:     'video' | 'link' | 'booking' | 'phone' | 'map';
}

export interface SetVariableAction {
  type:      'set_variable';
  variables: Record<string, string>;  // inject vào context cho actions sau
  // Ví dụ: { "cta_url": "https://youtube.com/..." }
}

export interface WebhookCallAction {
  type:    'webhook_call';
  url?:    string;
  webhookId?: string;
  method?: 'GET' | 'POST';
  // Gọi external API, kết quả inject vào context
}

export interface OpenServiceFormAction {
  type: 'open_service_form';
  serviceKey: string;
  label?: Record<string, string>;
}

export type ScenarioAction =
  | RagSearchAction
  | LlmGenerateAction
  | InjectTemplateAction
  | AppendCtaAction
  | SetVariableAction
  | WebhookCallAction
  | OpenServiceFormAction;

// ─── Scenario — kịch bản hoàn chỉnh ──────────────────────────────────────────

export interface ScenarioConfig {
  id:          string;
  hotelId:     string;
  name:        string;           // 'Du lịch & Tour'
  description?: string;
  isActive:    boolean;
  priority:    number;           // số nhỏ hơn = ưu tiên cao hơn (1 > 2 > 3)

  // Khi nào kích hoạt
  triggers:    ScenarioTrigger[];
  triggerMode: 'any' | 'all';   // any = 1 trigger match là đủ

  // Làm gì khi kích hoạt
  actions:     ScenarioAction[];

  // Giới hạn
  langs?:      string[];         // chỉ áp dụng cho ngôn ngữ này
  timeRange?: {                  // chỉ hoạt động trong khung giờ
    start: string;               // '08:00'
    end:   string;               // '22:00'
    timezone: string;            // 'Asia/Ho_Chi_Minh'
  };

  // Sau khi match xong
  stopOnMatch: boolean;          // true = không chạy scenario có priority thấp hơn
}

// ─── Context truyền giữa các actions ─────────────────────────────────────────

export interface ScenarioContext {
  userText:    string;
  lang:        string;
  scenarioLang?: string;
  hotelId:     string;
  sessionId:   string;
  ragChunks:   any[];
  llmResponse: string;
  variables:   Record<string, string>;
  ctas:        CtaItem[];
  finalText:   string;
  matchedScenarios: string[];
}
