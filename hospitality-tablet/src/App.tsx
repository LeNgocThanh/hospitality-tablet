import { useState, useRef, useEffect } from 'react';
import { chatApi, hotelApi, HOTEL_ID, CTA_AUTO_OPEN_SEC, BOT_AVATAR_URL, TABLE_CODE, API_URL, type ApiKeyRoomContext, type ConversationMessage, type MiniAppCatalog, type SignageContent } from './api/client';
import { useMemo } from 'react';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { ChevronDown, Languages, Mic, MicOff, Send, Trash2, Volume2, Loader2, Wifi, WifiOff } from 'lucide-react';

interface Message {
  id:        string;
  role:      'user' | 'bot' | 'staff';
  text:      string;
  lang?:     string;
  audioB64?: string;
  meta?:     {
    usedRag: boolean;
    totalDurationMs: number;
    llmProvider: string;
    ctas?: CtaItem[];
  };
  ts:        Date;
}

interface CtaItem {
  type: 'video' | 'link' | 'booking' | 'phone' | 'map';
  label?: Record<string, string>;
  url: string;
  icon?: string;
}

interface ServiceField {
  key: string;
  label: string | Record<string, string>;
  type: 'text' | 'number' | 'select' | 'date' | 'time' | 'textarea' | 'phone' | 'email';
  required?: boolean;
  placeholder?: string | Record<string, string>;
  defaultValue?: any;
  options?: Array<{ label: string | Record<string, string>; value: string } | string>;
  helpText?: string | Record<string, string>;
}

interface ServiceRegistry {
  id: string;
  serviceKey: string;
  name: string | Record<string, string>;
  description?: string | Record<string, string>;
  enabled: boolean;
  priority?: number;
  triggers?: string[];
  formSchema: ServiceField[];
  /** `type: 'mini_app'` + `appKey`: dịch vụ mở thẳng mini-app (ví dụ Giặt là, Q37). */
  cta?: { label?: Record<string, string>; icon?: string; type?: string; appKey?: string };
  fallbackText?: string | Record<string, string>;
}

interface ServiceSubmission {
  id: string;
  serviceId: string;
  service?: ServiceRegistry;
  sessionId?: string;
  status: 'draft' | 'submitted' | 'acknowledged' | 'processing' | 'completed' | 'sent' | 'failed' | 'cancelled';
  payload?: Record<string, any>;
  internalNote?: string;
  submittedAt?: string;
  createdAt?: string;
}

interface GuestActivity {
  id: string;
  sourceId: string;
  type: 'service_submission' | 'food_order' | 'laundry_order' | 'transport_request' | string;
  category?: string;
  title: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentReference?: string;
  statusGroup: 'active' | 'ended';
  summary?: string;
  note?: string;
  items?: FoodOrderActivityItem[];
  totalAmount?: number;
  currency?: string;
  sourceApiKeyLabel?: string;
  sessionId?: string;
  submittedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  canCancel?: boolean;
  raw?: ServiceSubmission | Record<string, any>;
}

interface FoodOrderActivityItem {
  id: string;
  itemId: string;
  itemSnapshot?: Record<string, any>;
  quantity: number;
  unitPrice?: string;
  lineTotal?: string;
  note?: string;
  options?: Record<string, any>;
}

const FALLBACK_MINI_APPS: MiniAppCatalog[] = [
  {
    id: 'fallback:lost_found',
    appKey: 'lost_found',
    name: { vi: 'Thất lạc / Tìm thấy', en: 'Lost & Found', zh: '失物招领', ja: '忘れ物', ko: '분실물' },
    description: { vi: 'Báo mất đồ hoặc ghi nhận đồ tìm thấy.', en: 'Report lost or found items.' },
    icon: '🧳',
    url: import.meta.env.VITE_LOST_FOUND_APP_URL || 'http://localhost:5179',
    launchMode: 'iframe',
    allowedOrigins: ['http://localhost:5179'],
    groupKey: 'guest_service',
    triggerKeywords: ['mất đồ', 'thất lạc', 'nhặt được', 'lost item', 'lost and found', 'found item'],
    routingPriority: 1,
    statusDomain: 'lost_found_case',
    statusWorkflowKey: 'lost_found_case',
  },
];

function withFallbackMiniApps(apps: MiniAppCatalog[]) {
  const appKeys = new Set(apps.map(app => app.appKey));
  return [...apps, ...FALLBACK_MINI_APPS.filter(app => !appKeys.has(app.appKey))];
}

function toEmbedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');

    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const videoId = parsed.searchParams.get('v');
      if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`;
    }

    if (host === 'youtu.be') {
      const videoId = parsed.pathname.split('/').filter(Boolean)[0];
      if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`;
    }

    return url;
  } catch {
    return url;
  }
}

function toSignageVideoUrl(url: string): { url: string; embedded: boolean } {
  const embeddedUrl = toEmbedUrl(url);
  if (embeddedUrl === url) return { url, embedded: false };
  try {
    const parsed = new URL(embeddedUrl);
    parsed.searchParams.set('autoplay', '1');
    parsed.searchParams.set('mute', '1');
    parsed.searchParams.set('playsinline', '1');
    return { url: parsed.toString(), embedded: true };
  } catch {
    return { url: embeddedUrl, embedded: true };
  }
}

function genSessionId() {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function playAudio(b64: string) {
  const blob  = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'audio/wav' });
  const url   = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.play().catch(() => {});
  audio.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
  return audio;
}

function isVideoAvatar(url: string) {
  return /\.(mp4|webm|ogg)(\?.*)?$/i.test(url);
}

function pickLocalizedLabel(label: Record<string, string> | undefined, lang?: string) {
  if (!label) return '';
  const normalizedLang = lang?.toLowerCase();
  const baseLang = normalizedLang?.split('-')[0];
  return (
    label[normalizedLang ?? ''] ??
    label[baseLang ?? ''] ??
    label.en ??
    label.vi ??
    Object.values(label).find(Boolean) ??
    ''
  );
}

function pickLocalizedText(value: string | Record<string, string> | undefined, lang?: string) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return pickLocalizedLabel(value, lang);
}

function AvatarFrame({
  source,
  speaking,
  listening,
  level,
}: {
  source: string;
  speaking: boolean;
  listening: boolean;
  level: number;
}) {
  if (source) {
    if (isVideoAvatar(source)) {
      return (
        <video
          className="bot-avatar__media"
          src={source}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
        />
      );
    }

    return (
      <img
        className="bot-avatar__media"
        src={source}
        alt="Bot avatar"
      />
    );
  }

  const mouthScale = 0.75 + level * 0.55 + (speaking ? 0.2 : 0);
  const headLift = speaking ? -2 : listening ? -1 : 0;
  return (
    <div
      className={`bot-avatar ${speaking ? 'is-speaking' : ''} ${listening ? 'is-listening' : ''}`}
      style={{ ['--mouth-scale' as any]: mouthScale.toFixed(2), ['--head-lift' as any]: `${headLift}px`, ['--level' as any]: level.toFixed(2) }}
    >
      <div className="bot-avatar__halo" />
      <div className="bot-avatar__face">
        <div className="bot-avatar__head">
          <div className="bot-avatar__eyes"><span /><span /></div>
          <div className="bot-avatar__mouth" />
        </div>
      </div>
      <div className="bot-avatar__wave bot-avatar__wave--1" />
      <div className="bot-avatar__wave bot-avatar__wave--2" />
      <div className="bot-avatar__wave bot-avatar__wave--3" />
    </div>
  );
}

function BotAvatar({ speaking, listening, level }: { speaking: boolean; listening: boolean; level: number }) {
  return (
    <div className={`bot-avatar-shell ${speaking ? 'is-speaking' : ''} ${listening ? 'is-listening' : ''}`}>
      <div className="bot-avatar-shell__frame">
        <AvatarFrame source={BOT_AVATAR_URL} speaking={speaking} listening={listening} level={level} />
      </div>
      {!BOT_AVATAR_URL && (
        <div className="bot-avatar-shell__fallback">
          <span className="bot-avatar-shell__fallback-pill">AI</span>
        </div>
      )}
    </div>
  );
}

const LANG_STORAGE_KEY = 'hospitality-tablet.lang';

const LANGUAGE_OPTIONS = [
  { code: 'vi', label: 'Tiếng Việt', badge: 'VI' },
  { code: 'en', label: 'English', badge: 'EN' },
  { code: 'zh', label: '中文', badge: '中文' },
  { code: 'ja', label: '日本語', badge: '日本語' },
  { code: 'ko', label: '한국어', badge: '한국어' },
] as const;

type UiLang = (typeof LANGUAGE_OPTIONS)[number]['code'];

const LANG_LABELS: Record<string, string> = Object.fromEntries(
  LANGUAGE_OPTIONS.map(item => [item.code, `${item.badge} ${item.label}`]),
);

const UI_TEXT: Record<UiLang, {
  assistantTitle: string;
  greeting: string;
  instruction: string;
  voiceHint: string;
  support: string;
  quickPromptsLabel: string;
  quickServices: string;
  chooseLanguage: string;
  typing: string;
  recording: string;
  cancelRecording: string;
  clearSession: string;
  endSession: string;
  backToStart: string;
  continueChat: string;
  stopVoice: string;
  showActions: string;
  hideActions: string;
  actionsAvailable: string;
  clearConfirm: string;
  endConfirm: string;
  servicesCount: string;
  installTitle: string;
  installDesc: string;
  installAction: string;
  installDismiss: string;
  updateAvailable: string;
  updateAction: string;
  surveyTitle: string;
  surveyDesc: string;
  surveySkip: string;
  surveySend: string;
  serviceModalTitle: string;
  serviceModalClose: string;
  serviceModalCancel: string;
  serviceModalSubmit: string;
  serviceOpened: string;
  serviceSubmitted: string;
  serviceOpenFailed: string;
  foodOrderLabel: string;
  miniAppOpenError: string;
  myRequests: string;
  myRequestsTitle: string;
  myRequestsEmpty: string;
  myRequestsActiveTab: string;
  myRequestsEndedTab: string;
  myRequestsEndedEmpty: string;
  myRequestsRefresh: string;
  serviceDueAt: string;
  serviceSubmittedAt: string;
  serviceNote: string;
  cancelRequest: string;
  cancelReasonPrompt: string;
  cancelRequestDone: string;
  cancelRequestFailed: string;
  voicePending: string;
  errorFallback: string;
  quickPrompts: string[];
}> = {
  vi: {
    assistantTitle: 'Trợ lý AI',
    greeting: 'Xin chào!',
    instruction: 'Nhấn nút mic để nói hoặc nhập văn bản.',
    voiceHint: 'Bạn có thể nói tiếng Việt bằng nút mic.',
    support: 'Hỗ trợ: Tiếng Việt, English, 中文, 日本語, 한국어',
    quickPromptsLabel: 'Nội dung thường dùng',
    quickServices: 'Dịch vụ',
    chooseLanguage: 'Chọn ngôn ngữ / Choose language',
    typing: 'Nhập tin nhắn...',
    recording: 'Đang ghi âm...',
    cancelRecording: 'Huỷ',
    clearSession: 'Xoá toàn bộ lịch sử hội thoại?',
    endSession: 'Bạn muốn dừng phiên phục vụ này?',
    backToStart: 'Quay lại màn hình đầu',
    continueChat: 'Tiếp tục chat',
    stopVoice: 'Dừng đọc',
    showActions: 'Hiện hành động',
    hideActions: 'Ẩn hành động',
    actionsAvailable: 'Hành động sẵn có',
    clearConfirm: 'Xoá',
    endConfirm: 'Dừng phiên',
    servicesCount: 'Dịch vụ nhanh',
    installTitle: 'Cài đặt VBot',
    installDesc: 'Truy cập nhanh hơn, không cần browser',
    installAction: 'Cài đặt',
    installDismiss: 'Bỏ qua',
    updateAvailable: '🔄 Có phiên bản mới',
    updateAction: 'Cập nhật',
    surveyTitle: 'Anh/chị cho em xin 1 đánh giá nhỏ nhé?',
    surveyDesc: 'Để em cải thiện chất lượng phục vụ trong phiên sau.',
    surveySkip: 'Bỏ qua',
    surveySend: 'Gửi',
    serviceModalTitle: 'Nội dung',
    serviceModalClose: 'Đóng',
    serviceModalCancel: 'Huỷ',
    serviceModalSubmit: 'Gửi yêu cầu',
    serviceOpened: '🧩 Mình đã mở form dịch vụ phù hợp cho bạn.',
    serviceSubmitted: '✅ Mình đã gửi yêu cầu {serviceName} cho nhân viên khách sạn.',
    serviceOpenFailed: '⚠️ Không thể gửi yêu cầu dịch vụ lúc này.',
    foodOrderLabel: '🍽️ Đặt món',
    miniAppOpenError: 'Không mở được ứng dụng lúc này. Vui lòng thử lại hoặc gọi lễ tân.',
    myRequests: 'Yêu cầu',
    myRequestsTitle: 'Hoạt động của bạn',
    myRequestsEmpty: 'Chưa có hoạt động nào đang thực hiện.',
    myRequestsActiveTab: 'Đang thực hiện',
    myRequestsEndedTab: 'Đã kết thúc',
    myRequestsEndedEmpty: 'Chưa có hoạt động đã kết thúc trong 2 ngày gần nhất.',
    myRequestsRefresh: 'Làm mới',
    serviceDueAt: 'Hẹn phục vụ',
    serviceSubmittedAt: 'Đã gửi',
    serviceNote: 'Ghi chú',
    cancelRequest: 'Huỷ yêu cầu',
    cancelReasonPrompt: 'Lý do huỷ yêu cầu này là gì?',
    cancelRequestDone: '✅ Đã huỷ yêu cầu dịch vụ.',
    cancelRequestFailed: '⚠️ Không thể huỷ yêu cầu lúc này.',
    voicePending: '🎤 Đang xử lý tin nhắn thoại...',
    errorFallback: '⚠️ Xin lỗi, đã có lỗi xảy ra. Vui lòng thử lại.',
    quickPrompts: ['Giá phòng Deluxe?', 'Check-in lúc mấy giờ?', 'Menu nhà hàng hôm nay?', 'Đặt xe sân bay'],
  },
  en: {
    assistantTitle: 'AI Assistant',
    greeting: 'Hello!',
    instruction: 'Press the mic button to speak or type a message.',
    voiceHint: 'You can speak English using the mic button.',
    support: 'Supported: Vietnamese, English, 中文, 日本語, 한국어',
    quickPromptsLabel: 'Common topics',
    quickServices: 'Services',
    chooseLanguage: 'Choose language',
    typing: 'Type a message...',
    recording: 'Recording...',
    cancelRecording: 'Cancel',
    clearSession: 'Clear all conversation history?',
    endSession: 'Do you want to end this service session?',
    backToStart: 'Back to start',
    continueChat: 'Continue chat',
    stopVoice: 'Stop voice',
    showActions: 'Show actions',
    hideActions: 'Hide actions',
    actionsAvailable: 'Available actions',
    clearConfirm: 'Clear',
    endConfirm: 'End session',
    servicesCount: 'Quick services',
    installTitle: 'Install VBot',
    installDesc: 'Faster access, no browser needed',
    installAction: 'Install',
    installDismiss: 'Skip',
    updateAvailable: '🔄 New version available',
    updateAction: 'Update',
    surveyTitle: 'Could you give us a quick rating?',
    surveyDesc: 'So we can improve the next service session.',
    surveySkip: 'Skip',
    surveySend: 'Send',
    serviceModalTitle: 'Content',
    serviceModalClose: 'Close',
    serviceModalCancel: 'Cancel',
    serviceModalSubmit: 'Submit request',
    serviceOpened: '🧩 I’ve opened the matching service form for you.',
    serviceSubmitted: '✅ Your {serviceName} request has been sent to the hotel staff.',
    serviceOpenFailed: '⚠️ Unable to send the service request right now.',
    foodOrderLabel: '🍽️ Food order',
    miniAppOpenError: 'The app cannot be opened right now. Please try again or contact reception.',
    myRequests: 'Requests',
    myRequestsTitle: 'Your activities',
    myRequestsEmpty: 'No activities in progress yet.',
    myRequestsActiveTab: 'In progress',
    myRequestsEndedTab: 'Ended',
    myRequestsEndedEmpty: 'No ended activities in the last 2 days.',
    myRequestsRefresh: 'Refresh',
    serviceDueAt: 'Service time',
    serviceSubmittedAt: 'Submitted',
    serviceNote: 'Note',
    cancelRequest: 'Cancel request',
    cancelReasonPrompt: 'Why would you like to cancel this request?',
    cancelRequestDone: '✅ Your service request has been cancelled.',
    cancelRequestFailed: '⚠️ Unable to cancel the request right now.',
    voicePending: '🎤 Processing voice message...',
    errorFallback: '⚠️ Sorry, something went wrong. Please try again.',
    quickPrompts: ['Deluxe room price?', 'What time is check-in?', 'What is the restaurant menu today?', 'Airport transfer booking'],
  },
  zh: {
    assistantTitle: 'AI 助手',
    greeting: '你好！',
    instruction: '建议点击麦克风直接说中文，也可以使用中文键盘输入。',
    voiceHint: '点击右下角麦克风，用中文说出您的需求。',
    support: '支持：越南语、英语、中文、日本語、한국어',
    quickPromptsLabel: '常用内容',
    quickServices: '服务',
    chooseLanguage: '选择语言',
    typing: '请输入消息...',
    recording: '正在录音...',
    cancelRecording: '取消',
    clearSession: '清除全部对话记录？',
    endSession: '要结束本次服务吗？',
    backToStart: '返回首页',
    continueChat: '继续聊天',
    stopVoice: '停止朗读',
    showActions: '显示操作',
    hideActions: '隐藏操作',
    actionsAvailable: '可用操作',
    clearConfirm: '清除',
    endConfirm: '结束会话',
    servicesCount: '快速服务',
    installTitle: '安装 VBot',
    installDesc: '访问更快，无需浏览器',
    installAction: '安装',
    installDismiss: '跳过',
    updateAvailable: '🔄 有新版本',
    updateAction: '更新',
    surveyTitle: '可以给我们一个简短评价吗？',
    surveyDesc: '帮助我们改进下一次服务。',
    surveySkip: '跳过',
    surveySend: '发送',
    serviceModalTitle: '内容',
    serviceModalClose: '关闭',
    serviceModalCancel: '取消',
    serviceModalSubmit: '提交请求',
    serviceOpened: '🧩 已为您打开匹配的服务表单。',
    serviceSubmitted: '✅ 您的{serviceName}请求已发送给酒店工作人员。',
    serviceOpenFailed: '⚠️ 当前无法提交服务请求。',
    foodOrderLabel: '🍽️ 点餐',
    miniAppOpenError: '暂时无法打开应用，请重试或联系前台。',
    myRequests: '请求',
    myRequestsTitle: '您的活动',
    myRequestsEmpty: '暂无进行中的活动。',
    myRequestsActiveTab: '进行中',
    myRequestsEndedTab: '已结束',
    myRequestsEndedEmpty: '最近2天没有已结束的活动。',
    myRequestsRefresh: '刷新',
    serviceDueAt: '服务时间',
    serviceSubmittedAt: '已提交',
    serviceNote: '备注',
    cancelRequest: '取消请求',
    cancelReasonPrompt: '请填写取消原因。',
    cancelRequestDone: '✅ 服务请求已取消。',
    cancelRequestFailed: '⚠️ 当前无法取消请求。',
    voicePending: '🎤 正在处理语音消息...',
    errorFallback: '⚠️ 抱歉，发生错误，请重试。',
    quickPrompts: ['豪华房价格？', '几点办理入住？', '今天餐厅菜单？', '机场接送预订'],
  },
  ja: {
    assistantTitle: 'AIアシスタント',
    greeting: 'こんにちは！',
    instruction: '日本語はマイクで話すのがおすすめです。日本語キーボードでも入力できます。',
    voiceHint: '右下のマイクを押して、日本語でお話しください。',
    support: '対応言語：ベトナム語、英語、中文、日本語、한국어',
    quickPromptsLabel: 'よく使う内容',
    quickServices: 'サービス',
    chooseLanguage: '言語を選択',
    typing: 'メッセージを入力...',
    recording: '録音中...',
    cancelRecording: 'キャンセル',
    clearSession: '会話履歴をすべて削除しますか？',
    endSession: 'このサービスセッションを終了しますか？',
    backToStart: '最初に戻る',
    continueChat: 'チャットを続ける',
    stopVoice: '読み上げ停止',
    showActions: '操作を表示',
    hideActions: '操作を非表示',
    actionsAvailable: '利用可能な操作',
    clearConfirm: '削除',
    endConfirm: '終了',
    servicesCount: 'クイックサービス',
    installTitle: 'VBot をインストール',
    installDesc: 'ブラウザ不要で素早く利用できます',
    installAction: 'インストール',
    installDismiss: 'スキップ',
    updateAvailable: '🔄 新しいバージョンがあります',
    updateAction: '更新',
    surveyTitle: '簡単な評価をお願いします',
    surveyDesc: '次回のサービス改善に役立てます。',
    surveySkip: 'スキップ',
    surveySend: '送信',
    serviceModalTitle: '内容',
    serviceModalClose: '閉じる',
    serviceModalCancel: 'キャンセル',
    serviceModalSubmit: '送信する',
    serviceOpened: '🧩 該当するサービスフォームを開きました。',
    serviceSubmitted: '✅ {serviceName}のリクエストをホテルスタッフに送信しました。',
    serviceOpenFailed: '⚠️ 現在サービスを送信できません。',
    foodOrderLabel: '🍽️ 注文する',
    miniAppOpenError: '現在アプリを開けません。もう一度お試しいただくか、フロントへご連絡ください。',
    myRequests: 'リクエスト',
    myRequestsTitle: 'お客様のアクティビティ',
    myRequestsEmpty: '進行中のアクティビティはありません。',
    myRequestsActiveTab: '進行中',
    myRequestsEndedTab: '終了済み',
    myRequestsEndedEmpty: '過去2日間に終了したアクティビティはありません。',
    myRequestsRefresh: '更新',
    serviceDueAt: 'サービス時間',
    serviceSubmittedAt: '送信済み',
    serviceNote: 'メモ',
    cancelRequest: 'リクエスト取消',
    cancelReasonPrompt: 'キャンセル理由を入力してください。',
    cancelRequestDone: '✅ サービスリクエストをキャンセルしました。',
    cancelRequestFailed: '⚠️ 現在キャンセルできません。',
    voicePending: '🎤 音声メッセージを処理中...',
    errorFallback: '⚠️ エラーが発生しました。もう一度お試しください。',
    quickPrompts: ['デラックスルームの料金は？', 'チェックインは何時ですか？', '今日のレストランメニューは？', '空港送迎を予約したい'],
  },
  ko: {
    assistantTitle: 'AI 어시스턴트',
    greeting: '안녕하세요!',
    instruction: '한국어는 마이크로 말하는 것을 권장합니다. 한국어 키보드로도 입력할 수 있습니다.',
    voiceHint: '오른쪽 아래 마이크를 눌러 한국어로 말씀해 주세요.',
    support: '지원 언어: 베트남어, 영어, 中文, 日本語, 한국어',
    quickPromptsLabel: '자주 쓰는 내용',
    quickServices: '서비스',
    chooseLanguage: '언어 선택',
    typing: '메시지를 입력하세요...',
    recording: '녹음 중...',
    cancelRecording: '취소',
    clearSession: '대화 기록을 모두 삭제할까요?',
    endSession: '이 서비스 세션을 종료할까요?',
    backToStart: '처음 화면으로',
    continueChat: '채팅 계속하기',
    stopVoice: '음성 중지',
    showActions: '동작 보기',
    hideActions: '동작 숨기기',
    actionsAvailable: '사용 가능한 동작',
    clearConfirm: '삭제',
    endConfirm: '세션 종료',
    servicesCount: '빠른 서비스',
    installTitle: 'VBot 설치',
    installDesc: '브라우저 없이 더 빠르게 이용하세요',
    installAction: '설치',
    installDismiss: '건너뛰기',
    updateAvailable: '🔄 새 버전이 있습니다',
    updateAction: '업데이트',
    surveyTitle: '간단한 평가를 부탁드려도 될까요?',
    surveyDesc: '다음 서비스 품질을 개선하는 데 도움이 됩니다.',
    surveySkip: '건너뛰기',
    surveySend: '전송',
    serviceModalTitle: '내용',
    serviceModalClose: '닫기',
    serviceModalCancel: '취소',
    serviceModalSubmit: '요청 보내기',
    serviceOpened: '🧩 맞는 서비스 양식을 열었습니다.',
    serviceSubmitted: '✅ {serviceName} 요청을 호텔 직원에게 보냈습니다.',
    serviceOpenFailed: '⚠️ 현재 서비스 요청을 보낼 수 없습니다.',
    foodOrderLabel: '🍽️ 음식 주문',
    miniAppOpenError: '지금은 앱을 열 수 없습니다. 다시 시도하시거나 프런트에 문의해 주세요.',
    myRequests: '요청',
    myRequestsTitle: '내 활동',
    myRequestsEmpty: '진행 중인 활동이 없습니다.',
    myRequestsActiveTab: '진행 중',
    myRequestsEndedTab: '종료됨',
    myRequestsEndedEmpty: '최근 2일간 종료된 활동이 없습니다.',
    myRequestsRefresh: '새로고침',
    serviceDueAt: '서비스 시간',
    serviceSubmittedAt: '접수 시간',
    serviceNote: '메모',
    cancelRequest: '요청 취소',
    cancelReasonPrompt: '취소 사유를 입력해 주세요.',
    cancelRequestDone: '✅ 서비스 요청이 취소되었습니다.',
    cancelRequestFailed: '⚠️ 지금 요청을 취소할 수 없습니다.',
    voicePending: '🎤 음성 메시지를 처리 중입니다...',
    errorFallback: '⚠️ 오류가 발생했습니다. 다시 시도해 주세요.',
    quickPrompts: ['디럭스룸 가격은?', '체크인은 몇 시인가요?', '오늘 레스토랑 메뉴는?', '공항 픽업 예약'],
  },
};

export default function App() {
  const [messages,   setMessages]   = useState<Message[]>([]);
  const [inputText,  setInputText]  = useState('');
  const [sessionId,  setSessionId]  = useState(genSessionId);
  const [loading,    setLoading]    = useState(false);
  const [online,     setOnline]     = useState(true);
  const [activeLang, setActiveLang] = useState<UiLang>(() => {
    if (typeof window === 'undefined') return 'vi' as UiLang;
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && LANGUAGE_OPTIONS.some(item => item.code === saved)) return saved as UiLang;
    const browserLang = window.navigator.language.toLowerCase();
    if (browserLang.startsWith('en')) return 'en' as UiLang;
    if (browserLang.startsWith('zh')) return 'zh' as UiLang;
    if (browserLang.startsWith('ja')) return 'ja' as UiLang;
    if (browserLang.startsWith('ko')) return 'ko' as UiLang;
    return 'vi' as UiLang;
  });
  const [hotelName, setHotelName] = useState('Grand Place Hotel');
  const [routingPriorities, setRoutingPriorities] = useState<Record<string, number>>({});
  const [activeCtas, setActiveCtas] = useState<CtaItem[]>([]);
  const [services, setServices] = useState<ServiceRegistry[]>([]);
  const [serviceModal, setServiceModal] = useState<ServiceRegistry | null>(null);
  const [serviceForm, setServiceForm] = useState<Record<string, any>>({});
  const [serviceMatchInfo, setServiceMatchInfo] = useState<{ serviceKey: string; trigger: string } | null>(null);
  const [ctaModal, setCtaModal] = useState<CtaItem | null>(null);
  const [langPickerOpen, setLangPickerOpen] = useState(false);
  const [showLauncherPanel, setShowLauncherPanel] = useState(true);
  const [ctaTrayOpen, setCtaTrayOpen] = useState(false);
  const [quickServiceMenuOpen, setQuickServiceMenuOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [requestsTab, setRequestsTab] = useState<'active' | 'ended'>('active');
  const [guestActivities, setGuestActivities] = useState<GuestActivity[]>([]);
  const [miniApps, setMiniApps] = useState<MiniAppCatalog[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [cancellingSubmissionId, setCancellingSubmissionId] = useState('');
  const [ctaAutoOpenEnabled, setCtaAutoOpenEnabled] = useState(false);
  const [ctaResponseId, setCtaResponseId] = useState(0);
  const [signageItems, setSignageItems] = useState<SignageContent[]>([]);
  const [signageIdleSeconds, setSignageIdleSeconds] = useState(60);
  const [signageOpen, setSignageOpen] = useState(false);
  const [signageIndex, setSignageIndex] = useState(0);
  const [botSpeaking, setBotSpeaking] = useState(false);
  const [botLevel, setBotLevel] = useState(0);
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [surveyScore, setSurveyScore] = useState<number | null>(null);
  const [surveySessionId, setSurveySessionId] = useState<string | null>(null);
  const [roomContext, setRoomContext] = useState<ApiKeyRoomContext>({});
  const [sourceTabletLabel, setSourceTabletLabel] = useState('');
  const ui = UI_TEXT[activeLang] ?? UI_TEXT.vi;
  const quickPrompts = ui.quickPrompts;
  const bottomRef  = useRef<HTMLDivElement>(null);
  const inputRef   = useRef<HTMLInputElement>(null);
  const recorder   = useAudioRecorder();
  const audioRef   = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioFrameRef = useRef<number | null>(null);
  const userInteractedAt = useRef(Date.now());
  const ctaTimer = useRef<number | null>(null);
  const idleTimer = useRef<number | null>(null);
  const signageTimer = useRef<number | null>(null);
  const signageRotateTimer = useRef<number | null>(null);
  const signageOpenRef = useRef(false);
  const signageVisibleSinceRef = useRef(Date.now());
  const shownSignageIdsRef = useRef<Set<string>>(new Set());
  const seenConversationIdsRef = useRef<Set<string>>(new Set());
  const tabletMiniApps = useMemo(() => withFallbackMiniApps(miniApps), [miniApps]);
  // Dịch vụ chỉ để mở một mini-app đã có ô riêng thì không hiện thêm ô trùng.
  const launcherServices = useMemo(
    () => services.filter(service => !(service.cta?.type === 'mini_app' && tabletMiniApps.some(app => app.appKey === service.cta?.appKey))),
    [services, tabletMiniApps],
  );

  async function buildMiniAppUrl(appKey: string) {
    const miniApp = tabletMiniApps.find(app => app.appKey === appKey);
    const baseUrl = miniApp?.url || miniApp?.route || '';
    if (!baseUrl) return '';
    try {
      const url = new URL(baseUrl, window.location.href);
      url.searchParams.set('apiUrl', API_URL);
      // Không gắn API key của tablet lên URL (lộ qua lịch sử, log, Referer); mini-app chỉ dùng token ngắn hạn.
      url.searchParams.set('hotelId', HOTEL_ID);
      url.searchParams.set('source', 'tablet');
      url.searchParams.set('sessionId', sessionId);
      url.searchParams.set('lang', activeLang);
      url.searchParams.set('appKey', appKey);
      if (sourceTabletLabel) {
        url.searchParams.set('sourceTabletLabel', sourceTabletLabel);
      }
      const contextTableCode = roomContext.tableCode || TABLE_CODE;
      if (contextTableCode && !url.searchParams.get('table') && !url.searchParams.get('tableCode')) {
        url.searchParams.set('tableCode', contextTableCode);
      }
      if (roomContext.roomNumber && !url.searchParams.get('roomNumber')) {
        url.searchParams.set('roomNumber', roomContext.roomNumber);
      }
      // Phòng/bàn trong token do backend lấy từ API key; tablet không gửi context.
      const tokenRes = await hotelApi.miniAppSessionToken(appKey, {
        sessionId,
        preferredLang: activeLang,
      }).catch(() => null);
      if (!tokenRes?.data?.token) {
        console.warn(`Cannot get mini app session token for ${appKey}`);
        window.alert(ui.miniAppOpenError);
        return '';
      }
      url.searchParams.set('miniAppToken', tokenRes.data.token);
      url.searchParams.set('miniAppTokenType', tokenRes.data.tokenType ?? 'Bearer');
      url.searchParams.set('miniAppTokenExpiresIn', String(tokenRes.data.expiresInSec ?? 900));
      return url.toString();
    } catch {
      return '';
    }
  }

  async function openMiniApp(appKey: string) {
    const miniApp = tabletMiniApps.find(app => app.appKey === appKey);
    const url = await buildMiniAppUrl(appKey);
    if (!url) return;
    setCtaAutoOpenEnabled(false);
    setCtaModal({
      type: 'booking',
      label: typeof miniApp?.name === 'object'
        ? miniApp.name
        : { vi: miniApp?.name || ui.foodOrderLabel, en: miniApp?.name || ui.foodOrderLabel },
      url,
      icon: miniApp?.icon ?? '🧩',
    });
  }

  async function openFoodOrder() {
    await openMiniApp('food_order');
  }

  function dismissSignage(reason = 'dismissed') {
    const item = signageItems[signageIndex % signageItems.length];
    const visibleDurationMs = Date.now() - signageVisibleSinceRef.current;
    setSignageOpen(false);
    if (item) {
      hotelApi.logSignageEvent(item.id, { event: 'signage_dismissed', sessionId, lang: activeLang, dismissReason: reason, visibleDurationMs }).catch(() => {});
    }
  }

  async function handleSignageCta(item: SignageContent) {
    hotelApi.logSignageEvent(item.id, { event: 'signage_cta_clicked', sessionId, lang: activeLang, visibleDurationMs: Date.now() - signageVisibleSinceRef.current }).catch(() => {});
    setSignageOpen(false);
    const cta = item.cta;
    if (!cta?.type || cta.type === 'none') return;
    if (cta.type === 'mini_app' && cta.appKey) {
      await openMiniApp(cta.appKey);
      return;
    }
    if (cta.type === 'service' && cta.serviceKey) {
      openServiceByKey(cta.serviceKey);
      return;
    }
    if (cta.type === 'url' && cta.url) {
      setCtaModal({
        type: 'link',
        label: cta.label,
        url: cta.url,
        icon: cta.icon,
      });
    }
  }

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    signageOpenRef.current = signageOpen;
  }, [signageOpen]);

  useEffect(() => {
    if (!sessionId) return;
    pollStaffReplies();
    let reconnectTimer: number | undefined;
    let unsubscribe = hotelApi.streamMySessionConversations(sessionId, row => {
      if (!row?.id) return;
      addConversationMessage(row);
    });
    const reconnect = () => {
      unsubscribe();
      reconnectTimer = window.setTimeout(() => {
        unsubscribe = hotelApi.streamMySessionConversations(sessionId, row => {
          if (!row?.id) return;
          addConversationMessage(row);
        });
      }, 3000);
    };
    window.addEventListener('online', reconnect);
    return () => {
      unsubscribe();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.removeEventListener('online', reconnect);
    };
  }, [sessionId]);

  useEffect(() => {
    hotelApi.profile()
      .then(res => {
        setHotelName(res.data.name);
        setRoutingPriorities(res.data.routingPriorities ?? {});
      })
      .catch(() => setHotelName('Grand Place Hotel'));
    hotelApi.context()
      .then(res => {
        setRoomContext(res.data.context ?? {});
        setSourceTabletLabel(res.data.apiKeyLabel ?? '');
      })
      .catch(() => {
        setRoomContext({});
        setSourceTabletLabel('');
      });
    hotelApi.services()
      .then(res => setServices(Array.isArray(res.data) ? res.data : []))
      .catch(() => setServices([]));
    hotelApi.miniApps()
      .then(res => setMiniApps(Array.isArray(res.data) ? res.data : []))
      .catch(() => setMiniApps([]));
    hotelApi.signage()
      .then(res => {
        setSignageItems(Array.isArray(res.data?.items) ? res.data.items : []);
        setSignageIdleSeconds(Number(res.data?.settings?.idleTimeoutSeconds ?? 60));
      })
      .catch(() => {
        setSignageItems([]);
        setSignageIdleSeconds(60);
      });
  }, []);

  useEffect(() => {
    if (requestsOpen) void loadMyServiceSubmissions();
  }, [requestsOpen]);

  useEffect(() => {
    window.localStorage.setItem(LANG_STORAGE_KEY, activeLang);
    window.dispatchEvent(new CustomEvent('hospitality-tablet-lang-changed', { detail: activeLang }));
  }, [activeLang]);

  useEffect(() => {
    return () => {
      if (audioFrameRef.current) window.cancelAnimationFrame(audioFrameRef.current);
      audioRef.current?.pause();
      analyserRef.current?.disconnect();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const markInteraction = (event?: Event) => {
      const target = event?.target as Element | null;
      if (target?.closest?.('[data-signage-overlay]')) return;
      userInteractedAt.current = Date.now();
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      if (signageTimer.current) window.clearTimeout(signageTimer.current);
      if (event && signageOpenRef.current) dismissSignage('interaction');
      idleTimer.current = window.setTimeout(() => {
        chatApi.markIdle(sessionId).catch(() => {});
      }, 30_000);
      if (signageItems.length > 0 && signageIdleSeconds > 0) {
        signageTimer.current = window.setTimeout(() => {
          if (loading || botSpeaking || recorder.state !== 'idle' || ctaModal || serviceModal || surveyOpen) return;
          setSignageIndex(0);
          setSignageOpen(true);
        }, Math.max(10, signageIdleSeconds) * 1000);
      }
    };
    markInteraction();
    window.addEventListener('pointerdown', markInteraction);
    window.addEventListener('keydown', markInteraction);
    window.addEventListener('touchstart', markInteraction);
    return () => {
      window.removeEventListener('pointerdown', markInteraction);
      window.removeEventListener('keydown', markInteraction);
      window.removeEventListener('touchstart', markInteraction);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      if (signageTimer.current) window.clearTimeout(signageTimer.current);
    };
  }, [sessionId, signageItems.length, signageIdleSeconds, loading, botSpeaking, recorder.state, ctaModal, serviceModal, surveyOpen]);

  useEffect(() => {
    if (!signageOpen || signageItems.length === 0) return;
    const item = signageItems[signageIndex % signageItems.length];
    if (!item) return;
    signageVisibleSinceRef.current = Date.now();
    if (!shownSignageIdsRef.current.has(item.id)) {
      shownSignageIdsRef.current.add(item.id);
      hotelApi.logSignageEvent(item.id, { event: 'signage_shown', sessionId, lang: activeLang }).catch(() => {});
    }
    if (signageRotateTimer.current) window.clearTimeout(signageRotateTimer.current);
    signageRotateTimer.current = window.setTimeout(() => {
      setSignageIndex(prev => (prev + 1) % signageItems.length);
    }, Math.max(3, Number(item.durationSeconds ?? 10)) * 1000);
    return () => {
      if (signageRotateTimer.current) window.clearTimeout(signageRotateTimer.current);
    };
  }, [signageOpen, signageItems, signageIndex, sessionId, activeLang]);

  useEffect(() => {
    if (signageOpen && (recorder.state !== 'idle' || botSpeaking)) {
      dismissSignage('voice_or_tts');
    }
  }, [recorder.state, botSpeaking, signageOpen]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        chatApi.markIdle(sessionId).catch(() => {});
      }
    };
    const onPageHide = () => {
      chatApi.markIdle(sessionId).catch(() => {});
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [sessionId]);

  useEffect(() => {
    if (ctaTimer.current) window.clearTimeout(ctaTimer.current);
    if (activeCtas.length === 0 || ctaModal || !ctaAutoOpenEnabled) return;

    ctaTimer.current = window.setTimeout(() => {
      if (Date.now() - userInteractedAt.current >= CTA_AUTO_OPEN_SEC * 1000) {
        setCtaModal(activeCtas[0]);
        setCtaAutoOpenEnabled(false);
      }
    }, CTA_AUTO_OPEN_SEC * 1000);

    return () => {
      if (ctaTimer.current) window.clearTimeout(ctaTimer.current);
    };
  }, [activeCtas, ctaModal, ctaAutoOpenEnabled, ctaResponseId]);

  function addMessage(msg: Omit<Message, 'id' | 'ts'>) {
    const id = crypto.randomUUID();
    setMessages(prev => [...prev, { ...msg, id, ts: new Date() }]);
    return id;
  }

  function addConversationMessage(row: ConversationMessage) {
    if (seenConversationIdsRef.current.has(row.id)) return;
    const senderType = row.meta?.senderType;
    if (senderType !== 'staff') return;
    const text = String(row.botText || '').trim();
    if (!text) return;
    seenConversationIdsRef.current.add(row.id);
    setMessages(prev => {
      if (prev.some(msg => msg.id === row.id)) return prev;
      return [...prev, {
        id: row.id,
        role: 'staff',
        text,
        lang: row.lang,
        meta: {
          usedRag: false,
          totalDurationMs: 0,
          llmProvider: senderType,
        },
        ts: new Date(row.createdAt),
      }];
    });
  }

  async function pollStaffReplies() {
    if (!sessionId) return;
    try {
      const res = await hotelApi.mySessionConversations(sessionId, 80);
      (res.data.items ?? []).slice().reverse().forEach(addConversationMessage);
    } catch {}
  }

  function updateMessage(id: string, patch: Partial<Message>) {
    setMessages(prev => prev.map(msg => (msg.id === id ? { ...msg, ...patch } : msg)));
  }

  function getLastUserText() {
    const last = [...messages].reverse().find(msg => msg.role === 'user');
    return last?.text ?? '';
  }

  function inferFieldValue(field: ServiceField, lastUserText: string) {
    const text = lastUserText.toLowerCase();
    const label = `${field.key} ${field.label}`.toLowerCase();

    if (field.defaultValue !== undefined && field.defaultValue !== null && field.defaultValue !== '') {
      return field.defaultValue;
    }
    if (label.includes('hotel') || label.includes('khách sạn')) return hotelName;
    if (label.includes('room') || label.includes('phòng')) {
      const roomMatch = lastUserText.match(/\b(?:phòng|room)\s*([a-z0-9-]+)/i);
      return roomMatch?.[1] ?? '';
    }
    if (label.includes('name') || label.includes('tên')) {
      const nameMatch = lastUserText.match(/\b(?:tôi là|mình là|my name is)\s+(.+?)(?:[.,;!?]|$)/i);
      return nameMatch?.[1]?.trim() ?? '';
    }
    if (label.includes('time') || label.includes('giờ')) {
      const timeMatch = lastUserText.match(/\b([0-2]?\d:[0-5]\d)\b/);
      return timeMatch?.[1] ?? '';
    }
    if (label.includes('date') || label.includes('ngày')) {
      return text.includes('mai') ? 'tomorrow' : '';
    }
    return '';
  }

  function inferFieldValueFromRoomContext(field: ServiceField, context: ApiKeyRoomContext) {
    const label = normalizeText(`${field.key} ${field.label}`);
    const role = (field as any).role;
    if (role === 'room_number' || label.includes('room') || label.includes('phong')) return context.roomNumber ?? '';
    if (role === 'table_code' || label.includes('table') || label.includes('ban')) return context.tableCode ?? '';
    return '';
  }

  function getPayloadValueByRole(submission: ServiceSubmission, role: string) {
    const field = submission.service?.formSchema?.find(item => (item as any).role === role);
    if (field?.key && submission.payload?.[field.key] !== undefined) return submission.payload[field.key];
    const fallbackKeys: Record<string, string[]> = {
      service_date: ['serviceDate', 'date', 'bookingDate', 'pickupDate', 'tourDate'],
      service_time: ['serviceTime', 'time', 'bookingTime', 'pickupTime', 'tourTime'],
      guest_name: ['guestName', 'guest_name', 'name', 'customerName'],
      room_number: ['roomNumber', 'room', 'room_no'],
    };
    const fallbackKey = (fallbackKeys[role] ?? []).find(key => submission.payload?.[key] !== undefined);
    return fallbackKey ? submission.payload?.[fallbackKey] : undefined;
  }

  function parseSubmissionDueAt(submission: ServiceSubmission) {
    const rawDate = getPayloadValueByRole(submission, 'service_date');
    const rawTime = getPayloadValueByRole(submission, 'service_time');
    if (!rawTime) return null;
    const timeText = String(rawTime);
    if (/^\d{4}-\d{2}-\d{2}T/.test(timeText)) {
      const parsed = new Date(timeText);
      return Number.isFinite(parsed.getTime()) ? parsed : null;
    }
    if (!/^\d{1,2}:\d{2}$/.test(timeText)) return null;
    const dateText = rawDate ? String(rawDate) : new Date(submission.submittedAt ?? submission.createdAt ?? Date.now()).toISOString().slice(0, 10);
    const parsed = new Date(`${dateText}T${timeText}:00`);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  function formatDateTime(value?: string | Date | null) {
    if (!value) return '—';
    const parsed = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(parsed.getTime())) return '—';
    return parsed.toLocaleString(activeLang === 'vi' ? 'vi-VN' : undefined, { dateStyle: 'short', timeStyle: 'short' });
  }

  function getSubmissionStatusMeta(status: ServiceSubmission['status']) {
    const labels: Record<ServiceSubmission['status'], Record<UiLang, string>> = {
      draft: { vi: 'Nháp', en: 'Draft', zh: '草稿', ja: '下書き', ko: '초안' },
      submitted: { vi: 'Mới gửi', en: 'Submitted', zh: '已提交', ja: '送信済み', ko: '접수됨' },
      acknowledged: { vi: 'Đã nhận', en: 'Acknowledged', zh: '已受理', ja: '受付済み', ko: '확인됨' },
      processing: { vi: 'Đang xử lý', en: 'Processing', zh: '处理中', ja: '対応中', ko: '처리 중' },
      sent: { vi: 'Đã chuyển', en: 'Sent', zh: '已转交', ja: '転送済み', ko: '전달됨' },
      failed: { vi: 'Cần kiểm tra', en: 'Needs check', zh: '需检查', ja: '確認が必要', ko: '확인 필요' },
      completed: { vi: 'Hoàn tất', en: 'Completed', zh: '已完成', ja: '完了', ko: '완료' },
      cancelled: { vi: 'Đã huỷ', en: 'Cancelled', zh: '已取消', ja: 'キャンセル済み', ko: '취소됨' },
    };
    const className = status === 'cancelled'
      ? 'bg-gray-500/15 text-gray-300 border-gray-500/30'
      : status === 'completed'
        ? 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30'
        : status === 'failed'
      ? 'bg-red-500/15 text-red-200 border-red-500/30'
      : status === 'processing' || status === 'sent'
        ? 'bg-amber-500/15 text-amber-200 border-amber-500/30'
        : 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30';
    return { label: labels[status]?.[activeLang] ?? labels[status]?.vi ?? status, className };
  }

  function getActivityStatusMeta(activity: GuestActivity) {
    if (activity.type === 'service_submission') {
      return getSubmissionStatusMeta(activity.status as ServiceSubmission['status']);
    }
    const labels: Record<string, Record<UiLang, string>> = {
      // food_order `draft`: order đầu của bàn chưa mở, chờ staff xác nhận.
      draft: { vi: 'Chờ xác nhận', en: 'Awaiting confirmation', zh: '待确认', ja: '確認待ち', ko: '확인 대기' },
      submitted: { vi: 'Mới gửi', en: 'Submitted', zh: '已提交', ja: '送信済み', ko: '접수됨' },
      accepted: { vi: 'Đã nhận', en: 'Accepted', zh: '已接单', ja: '受付済み', ko: '접수됨' },
      preparing: { vi: 'Đang chuẩn bị', en: 'Preparing', zh: '准备中', ja: '準備中', ko: '준비 중' },
      ready: { vi: 'Sẵn sàng', en: 'Ready', zh: '已备好', ja: '準備完了', ko: '준비 완료' },
      served: { vi: 'Đã phục vụ', en: 'Served', zh: '已送达', ja: '提供済み', ko: '제공됨' },
      completed: { vi: 'Hoàn thành', en: 'Completed', zh: '已完成', ja: '完了', ko: '완료' },
      cancelled: { vi: 'Đã huỷ', en: 'Cancelled', zh: '已取消', ja: 'キャンセル済み', ko: '취소됨' },
      checking: { vi: 'Đang kiểm tra', en: 'Checking', zh: '确认中', ja: '確認中', ko: '확인 중' },
      quote_pending: { vi: 'Chờ báo giá', en: 'Quote pending', zh: '等待报价', ja: '見積待ち', ko: '견적 대기' },
      quoted: { vi: 'Đã báo giá', en: 'Quoted', zh: '已报价', ja: '見積済み', ko: '견적 완료' },
      quote_rejected: { vi: 'Khách chưa đồng ý giá', en: 'Quote rejected', zh: '客人暂未同意报价', ja: '見積不同意', ko: '견적 미동의' },
      guest_confirmed: { vi: 'Khách xác nhận', en: 'Guest confirmed', zh: '客人已确认', ja: 'ゲスト確認済み', ko: '고객 확인됨' },
      partner_confirmed: { vi: 'Nhà xe xác nhận', en: 'Partner confirmed', zh: '车队已确认', ja: '提携先確認済み', ko: '파트너 확인됨' },
      scheduled: { vi: 'Đã lên lịch', en: 'Scheduled', zh: '已安排', ja: '予定済み', ko: '예약됨' },
      in_progress: { vi: 'Đang phục vụ', en: 'In progress', zh: '进行中', ja: '進行中', ko: '진행 중' },
      no_show: { vi: 'Khách không đến', en: 'No show', zh: '未出现', ja: 'ノーショー', ko: '노쇼' },
      reported: { vi: 'Mới báo', en: 'Reported', zh: '已报告', ja: '報告済み', ko: '신고됨' },
      searching: { vi: 'Đang tìm kiếm', en: 'Searching', zh: '查找中', ja: '捜索中', ko: '찾는 중' },
      pending_guest_info: { vi: 'Chờ thêm thông tin', en: 'Pending info', zh: '等待补充信息', ja: '追加情報待ち', ko: '추가 정보 대기' },
      not_found: { vi: 'Chưa tìm thấy', en: 'Not found', zh: '未找到', ja: '未発見', ko: '미발견' },
      dormant: { vi: 'Theo dõi dài hạn', en: 'Long-term follow-up', zh: '长期跟进', ja: '長期フォロー', ko: '장기 추적' },
      reopened: { vi: 'Mở lại', en: 'Reopened', zh: '已重新打开', ja: '再開', ko: '재개됨' },
      found: { vi: 'Đã tìm thấy', en: 'Found', zh: '已找到', ja: '発見済み', ko: '찾음' },
      matched: { vi: 'Đã khớp', en: 'Matched', zh: '已匹配', ja: '照合済み', ko: '매칭됨' },
      return_scheduled: { vi: 'Đã hẹn trả', en: 'Return scheduled', zh: '已安排归还', ja: '返却予定', ko: '반환 예정' },
      returned: { vi: 'Đã trả khách', en: 'Returned', zh: '已归还', ja: '返却済み', ko: '반환됨' },
      archived: { vi: 'Lưu hồ sơ', en: 'Archived', zh: '已归档', ja: 'アーカイブ済み', ko: '보관됨' },
      // Giặt là (đợt 2a).
      awaiting_guest: { vi: 'Chờ xác nhận giá mới', en: 'Awaiting your price confirmation', zh: '待确认新价格', ja: '新料金の確認待ち', ko: '새 가격 확인 대기' },
      inspected: { vi: 'Đã lấy & kiểm đồ', en: 'Picked up & checked', zh: '已取件并检查', ja: '回収・確認済み', ko: '수거·검수 완료' },
      processing: { vi: 'Đang giặt', en: 'Processing', zh: '洗涤中', ja: '洗濯中', ko: '세탁 중' },
      delivered: { vi: 'Đã trả đồ', en: 'Delivered', zh: '已送回', ja: 'お届け済み', ko: '배달 완료' },
    };
    const className = activity.statusGroup === 'ended'
      ? 'bg-gray-500/15 text-gray-300 border-gray-500/30'
      : activity.status === 'preparing' || activity.status === 'ready'
        ? 'bg-amber-500/15 text-amber-200 border-amber-500/30'
        : 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30';
    return { label: labels[activity.status]?.[activeLang] ?? labels[activity.status]?.vi ?? activity.status, className };
  }

  function paymentStatusLabel(status?: string) {
    const labels: Record<string, Record<UiLang, string>> = {
      unpaid: { vi: 'Chưa thanh toán', en: 'Unpaid', zh: '未付款', ja: '未払い', ko: '미결제' },
      partially_paid: { vi: 'Thanh toán một phần', en: 'Partially paid', zh: '部分付款', ja: '一部支払い済み', ko: '부분 결제' },
      paid: { vi: 'Đã thanh toán', en: 'Paid', zh: '已付款', ja: '支払い済み', ko: '결제 완료' },
      refunded: { vi: 'Đã hoàn tiền', en: 'Refunded', zh: '已退款', ja: '返金済み', ko: '환불됨' },
      voided: { vi: 'Huỷ thanh toán', en: 'Voided', zh: '付款作废', ja: '支払い取消', ko: '결제 취소' },
    };
    return labels[status || 'unpaid']?.[activeLang] ?? labels[status || 'unpaid']?.vi ?? status ?? '';
  }

  function activityTypeLabel(activity: GuestActivity) {
    const catalog = tabletMiniApps.find(app => app.statusDomain === activity.type || app.appKey === activity.type.replace(/_order$|_request$|_ticket$/, ''));
    if (catalog) return pickLocalizedText(catalog.name, activeLang);
    return activeLang === 'vi' ? 'Dịch vụ' : activeLang === 'en' ? 'Service' : 'Service';
  }

  function formatMoney(value?: number, currency = 'VND') {
    if (value === undefined || value === null || Number.isNaN(Number(value))) return '';
    return `${Number(value).toLocaleString(activeLang === 'vi' ? 'vi-VN' : undefined)} ${currency}`;
  }

  function foodOrderItemName(item: FoodOrderActivityItem) {
    return pickLocalizedText(item.itemSnapshot?.name as any, activeLang) || item.itemSnapshot?.sku || item.itemId;
  }

  function foodOrderItemOptions(item: FoodOrderActivityItem) {
    const applied = item.itemSnapshot?.appliedOptions;
    if (Array.isArray(applied) && applied.length) {
      return applied
        .map(option => pickLocalizedText(option.label, activeLang) || option.value)
        .filter(Boolean)
        .join(', ');
    }
    return Object.entries(item.options ?? {})
      .flatMap(([key, value]) => Array.isArray(value) ? value.map(entry => `${key}: ${entry}`) : value ? [`${key}: ${value}`] : [])
      .join(', ');
  }

  function activityItemsOf(activity: GuestActivity) {
    if (Array.isArray(activity.items)) return activity.items;
    const raw = activity.raw as Record<string, any> | undefined;
    if (Array.isArray(raw?.items)) return raw.items as FoodOrderActivityItem[];
    if (Array.isArray(raw?.lines)) return raw.lines as FoodOrderActivityItem[];
    return [];
  }

  function activityMediaOf(activity: GuestActivity) {
    const raw = activity.raw as Record<string, any> | undefined;
    if (Array.isArray(activity.items) && activity.type === 'lost_found_case') return activity.items as Record<string, any>[];
    if (Array.isArray(raw?.attachments)) return raw.attachments as Record<string, any>[];
    return [];
  }

  const activeGuestActivities = guestActivities.filter(item => item.statusGroup !== 'ended');
  const endedGuestActivities = guestActivities.filter(item => item.statusGroup === 'ended');

  async function loadMyServiceSubmissions() {
    setRequestsLoading(true);
    try {
      const res = await hotelApi.myRecentActivities({ sessionId, tableCode: roomContext.tableCode || TABLE_CODE || undefined, endedDays: 2 });
      setGuestActivities(Array.isArray(res.data) ? res.data : []);
    } catch {
      setGuestActivities([]);
    } finally {
      setRequestsLoading(false);
    }
  }

  useEffect(() => {
    const allowedOrigins = new Set<string>();
    const addOrigin = (value?: string) => {
      if (!value) return;
      try {
        allowedOrigins.add(new URL(value, window.location.href).origin);
      } catch {}
    };
    tabletMiniApps.forEach(app => {
      addOrigin(app.url || app.route);
      (app.allowedOrigins ?? []).forEach(addOrigin);
    });
    const onMiniAppMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin && !allowedOrigins.has(event.origin)) return;
      const data = typeof event.data === 'string'
        ? (() => {
          try { return JSON.parse(event.data); } catch { return null; }
        })()
        : event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type !== 'miniapp.event' && data.type !== 'hospitality.miniapp.event') return;
      const appKey = String(data.appKey ?? '');
      if (appKey && !tabletMiniApps.some(app => app.appKey === appKey)) return;
      if (data.sessionId && data.sessionId !== sessionId) return;

      userInteractedAt.current = Date.now();
      if (signageOpen) dismissSignage('miniapp_message');
      const eventName = String(data.event ?? '');
      const shouldRefresh = data.action?.refreshActivities !== false && (
        data.action?.refreshActivities ||
        /submitted|cancelled|completed|payment|status|updated/i.test(eventName)
      );
      if (shouldRefresh) void loadMyServiceSubmissions();
      if (data.action?.closeModal || data.closeModal || eventName === 'miniapp.close') {
        setCtaModal(null);
      }
    };

    window.addEventListener('message', onMiniAppMessage);
    return () => window.removeEventListener('message', onMiniAppMessage);
  }, [tabletMiniApps, sessionId, roomContext.tableCode, signageOpen]);

  async function cancelSubmission(submission: ServiceSubmission) {
    if (submission.status !== 'submitted') return;
    const reason = window.prompt(ui.cancelReasonPrompt);
    if (reason === null) return;
    setCancellingSubmissionId(submission.id);
    try {
      const res = await hotelApi.cancelServiceSubmission(submission.id, reason.trim() || undefined);
      if (res.data?.success) {
        setGuestActivities(prev => prev.map(item => (
          item.type === 'service_submission' && item.sourceId === submission.id
            ? {
              ...item,
              status: res.data.submission.status,
              statusGroup: 'ended',
              note: res.data.submission.internalNote,
              updatedAt: res.data.submission.updatedAt,
              raw: res.data.submission,
            }
            : item
        )));
        setRequestsTab('ended');
        addMessage({ role: 'bot', text: ui.cancelRequestDone });
      } else {
        addMessage({ role: 'bot', text: ui.cancelRequestFailed });
      }
    } catch {
      addMessage({ role: 'bot', text: ui.cancelRequestFailed });
    } finally {
      setCancellingSubmissionId('');
    }
  }

  async function cancelLaundryActivity(activity: GuestActivity) {
    if (activity.type !== 'laundry_order' || activity.status !== 'submitted') return;
    const reason = window.prompt(ui.cancelReasonPrompt);
    if (reason === null) return;
    setCancellingSubmissionId(activity.sourceId);
    try {
      const res = await hotelApi.cancelLaundryOrder(activity.sourceId, { sessionId, reason: reason.trim() || undefined });
      if (res.data?.success) {
        setGuestActivities(prev => prev.map(item => (
          item.type === 'laundry_order' && item.sourceId === activity.sourceId
            ? {
              ...item,
              status: res.data.order.status,
              statusGroup: 'ended',
              note: res.data.order.note,
              updatedAt: res.data.order.updatedAt,
              raw: res.data.order,
            }
            : item
        )));
        setRequestsTab('ended');
        addMessage({ role: 'bot', text: ui.cancelRequestDone });
      } else {
        addMessage({ role: 'bot', text: ui.cancelRequestFailed });
      }
    } catch {
      addMessage({ role: 'bot', text: ui.cancelRequestFailed });
    } finally {
      setCancellingSubmissionId('');
    }
  }

  async function cancelTransportActivity(activity: GuestActivity) {
    if (activity.type !== 'transport_request' || !activity.canCancel) return;
    const reason = window.prompt(ui.cancelReasonPrompt);
    if (reason === null) return;
    setCancellingSubmissionId(activity.sourceId);
    try {
      const res = await hotelApi.cancelTransportRequest(activity.sourceId, { sessionId, reason: reason.trim() || undefined });
      if (res.data?.success) {
        setGuestActivities(prev => prev.map(item => (
          item.type === 'transport_request' && item.sourceId === activity.sourceId
            ? {
              ...item,
              status: res.data.request.status,
              statusGroup: 'ended',
              note: res.data.request.note,
              updatedAt: res.data.request.updatedAt,
              raw: res.data.request,
            }
            : item
        )));
        setRequestsTab('ended');
        addMessage({ role: 'bot', text: ui.cancelRequestDone });
      } else {
        addMessage({ role: 'bot', text: ui.cancelRequestFailed });
      }
    } catch {
      addMessage({ role: 'bot', text: ui.cancelRequestFailed });
    } finally {
      setCancellingSubmissionId('');
    }
  }

  async function cancelLostFoundActivity(activity: GuestActivity) {
    if (activity.type !== 'lost_found_case' || !activity.canCancel) return;
    const reason = window.prompt(ui.cancelReasonPrompt);
    if (reason === null) return;
    setCancellingSubmissionId(activity.sourceId);
    try {
      const res = await hotelApi.cancelLostFoundCase(activity.sourceId, { sessionId, reason: reason.trim() || undefined });
      if (res.data?.id) {
        setGuestActivities(prev => prev.map(item => (
          item.type === 'lost_found_case' && item.sourceId === activity.sourceId
            ? {
              ...item,
              status: res.data.status,
              statusGroup: 'ended',
              updatedAt: res.data.updatedAt,
              raw: res.data,
            }
            : item
        )));
        setRequestsTab('ended');
        addMessage({ role: 'bot', text: ui.cancelRequestDone });
      } else {
        addMessage({ role: 'bot', text: ui.cancelRequestFailed });
      }
    } catch {
      addMessage({ role: 'bot', text: ui.cancelRequestFailed });
    } finally {
      setCancellingSubmissionId('');
    }
  }

  function openService(service: ServiceRegistry, matchInfo?: { serviceKey: string; trigger: string }, sourceText?: string) {
    setShowLauncherPanel(false);
    if (service.cta?.type === 'mini_app' && service.cta.appKey) {
      void openMiniApp(service.cta.appKey);
      return;
    }
    setServiceModal(service);
    setServiceMatchInfo(matchInfo ?? null);
    const lastUserText = getLastUserText();
    const initial: Record<string, any> = {};
    for (const field of service.formSchema ?? []) {
      initial[field.key] = inferFieldValue(field, lastUserText) || inferFieldValueFromRoomContext(field, roomContext);
    }
    setServiceForm(initial);
    void hotelApi.openService(service.serviceKey, {
      sessionId,
      userText: sourceText?.trim() || lastUserText || undefined,
      trigger: matchInfo?.trigger,
    }).catch(() => {});
  }

  function openServiceByKey(serviceKey: string) {
    const service = services.find(item => item.serviceKey === serviceKey);
    if (service) openService(service, { serviceKey, trigger: 'scenario:open_service_form' });
  }

  function normalizeText(text: string) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[_\-.,;:!?()[\]{}"'“”‘’/\\|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getServiceTriggers(service: ServiceRegistry) {
    const triggers = Array.isArray(service.triggers) ? service.triggers : [];
    return [
      ...triggers.flatMap(trigger => String(trigger).split(/[,;\n]/g)),
      service.serviceKey,
    ]
      .map(item => item.trim())
      .filter(Boolean);
  }

  function matchesServiceTrigger(userText: string, service: ServiceRegistry) {
    const text = normalizeText(userText);
    const compactText = text.replace(/\s+/g, '');
    return getServiceTriggers(service).some(trigger => {
      const normalizedTrigger = normalizeText(trigger);
      const compactTrigger = normalizedTrigger.replace(/\s+/g, '');
      return normalizedTrigger && (text.includes(normalizedTrigger) || compactText.includes(compactTrigger));
    });
  }

  function openMatchingService(userText: string): boolean {
    const servicePriority = Number(routingPriorities.service ?? 2);
    const ragPriority = Number(routingPriorities.rag ?? 9);
    if (servicePriority > ragPriority) return false;
    const matched = services
      .filter(service => service.enabled)
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
      .find(service => matchesServiceTrigger(userText, service));
    if (!matched) return false;
    const normalizedUserText = normalizeText(userText);
    const compactUserText = normalizedUserText.replace(/\s+/g, '');
    const trigger = getServiceTriggers(matched).find(item => {
      const normalizedTrigger = normalizeText(item);
      return normalizedUserText.includes(normalizedTrigger) || compactUserText.includes(normalizedTrigger.replace(/\s+/g, ''));
    }) ?? '';
    openService(matched, { serviceKey: matched.serviceKey, trigger: trigger || 'unknown' }, userText);
    return true;
  }

  function stopBotAudioLevel() {
    if (audioFrameRef.current) window.cancelAnimationFrame(audioFrameRef.current);
    audioFrameRef.current = null;
    setBotLevel(0);
    analyserRef.current?.disconnect();
    analyserRef.current = null;
  }

  function stopBotVoice() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setBotSpeaking(false);
    stopBotAudioLevel();
  }

  function backToLauncher() {
    stopBotVoice();
    setShowLauncherPanel(true);
    setLangPickerOpen(false);
  }

  async function startBotAudioLevel(audio: HTMLAudioElement) {
    stopBotAudioLevel();
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextCtor) return;

    const audioCtx = audioCtxRef.current ?? new AudioContextCtor();
    audioCtxRef.current = audioCtx;
    await audioCtx.resume().catch(() => {});

    const source = audioCtx.createMediaElementSource(audio);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    analyser.connect(audioCtx.destination);
    analyserRef.current = analyser;

    const buffer = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteFrequencyData(buffer);
      let sum = 0;
      for (let i = 0; i < buffer.length; i += 1) sum += buffer[i];
      const level = Math.min(1, sum / buffer.length / 180);
      setBotLevel(level);
      if (!audio.paused && !audio.ended) {
        audioFrameRef.current = window.requestAnimationFrame(tick);
      }
    };

    audioFrameRef.current = window.requestAnimationFrame(tick);
  }

  async function handleResponse(promise: Promise<any>, userTextHint = '') {
    setLoading(true);
    try {
      const res  = await promise;
      const data = res.data;
      stopBotVoice();
      addMessage({ role: 'bot', text: data.text, lang: data.lang, audioB64: data.audioB64, meta: data.meta });
      setActiveLang(data.lang);
      const nextCtas = (data.meta?.ctas as CtaItem[] | undefined) ?? [];
      const hasMiniAppCta = nextCtas.some(cta => cta.url.startsWith('miniapp://') || cta.url.startsWith('food-order://'));
      setActiveCtas(nextCtas);
      setCtaTrayOpen(hasMiniAppCta);
      setCtaResponseId(v => v + 1);
      setCtaAutoOpenEnabled(nextCtas.length > 0 && !hasMiniAppCta);
      setCtaModal(null);
      const firstServiceCta = nextCtas.find(cta => cta.url.startsWith('service://'));
      if (firstServiceCta) {
        openServiceByKey(firstServiceCta.url.replace('service://', '').trim());
      } else if (userTextHint.trim()) {
        openMatchingService(userTextHint);
      }
      if (data.audioB64) {
        const audio = playAudio(data.audioB64);
        audio.onplay = async () => {
          setBotSpeaking(true);
          await startBotAudioLevel(audio);
        };
        audio.onended = () => {
          setBotSpeaking(false);
          stopBotAudioLevel();
        };
        audio.onerror = () => {
          setBotSpeaking(false);
          stopBotAudioLevel();
        };
        audioRef.current = audio;
      }
    } catch {
      addMessage({ role: 'bot', text: ui.errorFallback });
    } finally {
      setLoading(false);
    }
  }

  function findPendingMiniAppCta() {
    return activeCtas.find(cta => cta.url.startsWith('miniapp://') || cta.url.startsWith('food-order://'));
  }

  function isOpenConfirmation(text: string) {
    const normalized = normalizeText(text);
    return /^(mo|mở|open|yes|ok|oke|okay|dong y|đồng ý|co|có|duoc|được|bat dau|bắt đầu|start)$/.test(normalized);
  }

  async function openPendingMiniAppFromConfirmation(text: string): Promise<boolean> {
    const cta = findPendingMiniAppCta();
    if (!cta || !isOpenConfirmation(text)) return false;
    setCtaAutoOpenEnabled(false);
    if (cta.url.startsWith('food-order://')) {
      await openFoodOrder();
    } else {
      await openMiniApp(cta.url.replace('miniapp://', '').trim());
    }
    addMessage({ role: 'bot', text: activeLang === 'en' ? 'I’ve opened it for you.' : 'Mình đã mở app cho bạn rồi nhé.' });
    return true;
  }

  async function sendText(e: React.FormEvent) {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || loading) return;
    setInputText('');
    setShowLauncherPanel(false);
    stopBotVoice();
    addMessage({ role: 'user', text });
    if (await openPendingMiniAppFromConfirmation(text)) return;
    if (openMatchingService(text)) {
      addMessage({ role: 'bot', text: ui.serviceOpened });
      return;
    }
    await handleResponse(chatApi.sendText(text, sessionId, activeLang), text);
  }

  async function handleMicClick() {
    if (recorder.state === 'recording') {
      const blob = await recorder.stop();
      if (!blob) return;
      setShowLauncherPanel(false);
      const voiceMessageId = addMessage({ role: 'user', text: ui.voicePending });
      try {
        const res = await chatApi.sendAudio(blob, sessionId);
        const transcript = res.data.meta?.userText?.trim();
        if (transcript) {
          updateMessage(voiceMessageId, { text: `🎤 ${transcript}` });
        } else {
          updateMessage(voiceMessageId, { text: ui.voicePending });
        }
        if (transcript && await openPendingMiniAppFromConfirmation(transcript)) return;
        if (transcript && openMatchingService(transcript)) {
          addMessage({ role: 'bot', text: ui.serviceOpened });
          return;
        }
        await handleResponse(Promise.resolve(res), transcript ?? '');
      } catch {
        updateMessage(voiceMessageId, { text: ui.voicePending });
      }
    } else if (recorder.state === 'idle') {
      setShowLauncherPanel(false);
      stopBotVoice();
      const ok = await recorder.start();
      if (!ok) addMessage({ role: 'bot', text: '⚠️ Cannot access microphone.' });
    }
  }

  async function submitServiceForm() {
    if (!serviceModal) return;
    const res = await hotelApi.submitService(serviceModal.serviceKey, { payload: serviceForm, sessionId }).catch(() => null);
    if (res?.data?.success) {
      const serviceName = pickLocalizedText(serviceModal.name, activeLang) || serviceModal.serviceKey;
      addMessage({ role: 'bot', text: ui.serviceSubmitted.replace('{serviceName}', serviceName) });
      setServiceModal(null);
      setServiceMatchInfo(null);
      setShowLauncherPanel(false);
      void loadMyServiceSubmissions();
    } else {
      addMessage({ role: 'bot', text: ui.serviceOpenFailed });
    }
  }

  async function clearSession() {
    if (!confirm(ui.clearSession)) return;
    stopBotVoice();
    await chatApi.clearSession(sessionId).catch(() => {});
    setMessages([]);
    seenConversationIdsRef.current.clear();
    setSessionId(genSessionId());
    setActiveCtas([]);
    setCtaModal(null);
    setCtaAutoOpenEnabled(false);
    setCtaTrayOpen(false);
    setShowLauncherPanel(true);
  }

  async function endServiceSession() {
    if (!confirm(ui.endSession)) return;
    stopBotVoice();
    await chatApi.closeSession(sessionId, 'manual').catch(() => {});
    setSurveySessionId(sessionId);
    setMessages([]);
    seenConversationIdsRef.current.clear();
    setSessionId(genSessionId());
    setActiveCtas([]);
    setCtaModal(null);
    setCtaAutoOpenEnabled(false);
    setCtaTrayOpen(false);
    setShowLauncherPanel(true);
    setSurveyScore(null);
    setSurveyOpen(true);
  }

  async function submitSurvey() {
    if (surveyScore === null || !surveySessionId) return;
    await chatApi.submitSurvey(surveySessionId, { score: surveyScore, label: `${surveyScore}/5` }).catch(() => {});
    setSurveyOpen(false);
  }

  function replayAudio(b64: string) {
    stopBotVoice();
    const audio = playAudio(b64);
    audio.onplay = async () => {
      setBotSpeaking(true);
      await startBotAudioLevel(audio);
    };
    audio.onended = () => {
      setBotSpeaking(false);
      stopBotAudioLevel();
    };
    audio.onerror = () => {
      setBotSpeaking(false);
      stopBotAudioLevel();
    };
    audioRef.current = audio;
  }

  return (
    <div className="flex flex-col h-screen bg-gray-950 text-white select-none">

      {/* Header */}
      <header className="flex items-center justify-between gap-4 px-5 py-4 bg-gray-900 border-b border-gray-800 shrink-0">
        <div className="flex min-w-0 items-center gap-3">
          <BotAvatar speaking={loading || botSpeaking} listening={recorder.state === 'recording'} level={botLevel} />
          <div className="min-w-0">
            <p className="truncate font-semibold text-white text-sm">{ui.assistantTitle} {hotelName}</p>
            <p className="truncate text-xs text-gray-500">{HOTEL_ID}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setLangPickerOpen(prev => !prev)}
              className="flex items-center gap-2 text-xs text-gray-200 bg-gray-800 hover:bg-gray-700 px-3 py-2 rounded-lg transition-colors"
            >
              <Languages className="w-3.5 h-3.5 text-indigo-300" />
              <span>{LANG_LABELS[activeLang] ?? activeLang.toUpperCase()}</span>
              <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
            </button>
            {langPickerOpen && (
              <div className="absolute right-0 mt-2 w-44 rounded-xl border border-gray-700 bg-gray-900 shadow-2xl overflow-hidden z-20">
                {LANGUAGE_OPTIONS.map(option => (
                  <button
                    key={option.code}
                    type="button"
                    onClick={() => {
                      setActiveLang(option.code);
                      setLangPickerOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 text-sm hover:bg-gray-800 transition-colors ${activeLang === option.code ? 'bg-gray-800 text-white' : 'text-gray-300'}`}
                  >
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-xs text-gray-500">{option.code.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {online ? <Wifi className="w-4 h-4 text-emerald-400" /> : <WifiOff className="w-4 h-4 text-red-400" />}
          {(botSpeaking || Boolean(audioRef.current)) && (
            <button
              type="button"
              onClick={stopBotVoice}
              className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs"
            >
              {ui.stopVoice}
            </button>
          )}
          <button
            type="button"
            onClick={backToLauncher}
            className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs"
          >
            {ui.backToStart}
          </button>
          <button onClick={clearSession} className="p-2 rounded-lg text-gray-500 hover:text-gray-300 hover:bg-gray-800 transition-colors">
            <Trash2 className="w-4 h-4" />
          </button>
          <button onClick={endServiceSession} className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs">
            {ui.endConfirm}
          </button>
        </div>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-6 space-y-4">
      {showLauncherPanel && (
          <div className="mx-auto flex min-h-full w-full max-w-6xl items-center px-4 pb-20">
            <div className="grid w-full grid-cols-1 gap-5 lg:grid-cols-[0.95fr_1.25fr]">
              <section className="max-h-[560px] overflow-y-auto rounded-3xl border border-gray-800 bg-gradient-to-br from-gray-900 via-gray-900 to-indigo-950/60 p-6 shadow-2xl">
                <div className="flex items-start gap-4">
                  <BotAvatar speaking={loading || botSpeaking} listening={recorder.state === 'recording'} level={botLevel} />
                  <div className="text-left">
                    <p className="text-2xl font-semibold text-white">{ui.greeting}</p>
                    <p className="mt-2 text-sm leading-relaxed text-gray-400">{ui.instruction}</p>
                    {(['zh', 'ja', 'ko'] as UiLang[]).includes(activeLang) && (
                      <p className="mt-2 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-sm font-medium text-indigo-100">
                        🎙️ {ui.voiceHint}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-gray-500">{ui.support}</p>
                  </div>
                </div>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowLauncherPanel(false)}
                    className="mt-5 w-full rounded-2xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-500"
                  >
                    {ui.continueChat}
                  </button>
                )}
                <div className="mt-6">
                  <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-gray-500">
                    <Languages className="w-3.5 h-3.5 text-indigo-400" />
                    {ui.chooseLanguage}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {LANGUAGE_OPTIONS.map(option => (
                      <button
                        key={option.code}
                        onClick={() => setActiveLang(option.code)}
                        className={`rounded-2xl border px-4 py-3 text-left transition-colors ${activeLang === option.code ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-500/20' : 'bg-gray-800/80 border-gray-700 text-gray-300 hover:bg-gray-700'}`}
                      >
                        <span className="block text-sm font-semibold">{option.label}</span>
                        <span className="block text-xs opacity-75">{option.badge}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="grid gap-4 lg:grid-rows-[220px_320px]">
                <div className="flex min-h-[220px] flex-col rounded-3xl border border-gray-800 bg-gray-900/80 p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-xs uppercase tracking-[0.18em] text-gray-500">{ui.quickPromptsLabel}</p>
                    <span className="text-xs text-gray-600">{quickPrompts.length}</span>
                  </div>
                  <div className="grid flex-1 grid-cols-2 gap-2 overflow-y-auto pr-1">
                    {quickPrompts.map(q => (
                      <button
                        key={q}
                        onClick={() => { setInputText(q); inputRef.current?.focus(); }}
                        className="rounded-2xl bg-gray-800 px-4 py-3 text-left text-sm text-gray-200 transition-colors hover:bg-gray-700"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                {(tabletMiniApps.length > 0 || launcherServices.length > 0) && (
                  <div className="flex min-h-[320px] flex-col rounded-3xl border border-gray-800 bg-gray-900/80 p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs uppercase tracking-[0.18em] text-gray-500">{ui.quickServices}</p>
                      <span className="text-xs text-gray-600">{launcherServices.length + tabletMiniApps.length}</span>
                    </div>
                    <div className="grid flex-1 grid-cols-2 content-start gap-2 overflow-y-auto pr-1 md:grid-cols-3">
                      {tabletMiniApps.map(app => (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => openMiniApp(app.appKey)}
                          className="min-h-[58px] rounded-2xl bg-gray-800 px-4 py-3 text-left text-sm text-gray-200 transition-colors hover:bg-gray-700"
                        >
                          <span className="mr-1">{app.icon ?? '🧩'}</span>
                          {pickLocalizedText(app.name, activeLang)}
                        </button>
                      ))}
                      {launcherServices.map(service => (
                        <button
                          key={service.id}
                          onClick={() => openService(service)}
                          className="min-h-[58px] rounded-2xl bg-gray-800 px-4 py-3 text-left text-sm text-gray-200 transition-colors hover:bg-gray-700"
                        >
                          <span className="mr-1">{service.cta?.icon ?? '🧩'}</span>
                          {pickLocalizedText(service.name, activeLang)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {!showLauncherPanel && messages.map(msg => (
          <div key={msg.id} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {msg.role === 'bot' && (
            <div className="w-8 h-8 bg-indigo-600 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-sm">🤖</div>
            )}
            {msg.role === 'staff' && (
            <div className="w-8 h-8 bg-emerald-600 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-sm">👩‍💼</div>
            )}
            <div className={`max-w-[75%] flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white rounded-br-sm'
                  : msg.role === 'staff'
                    ? 'bg-emerald-900/80 text-emerald-50 rounded-bl-sm border border-emerald-700/60'
                    : 'bg-gray-800 text-gray-100 rounded-bl-sm'
              }`}>
                {msg.text}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-600">
                  {msg.ts.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                </span>
                {msg.meta?.usedRag && <span className="text-xs text-indigo-400">📚 RAG</span>}
                {msg.meta && <span className="text-xs text-gray-600">{msg.meta.totalDurationMs}ms</span>}
                {msg.audioB64 && (
                  <button onClick={() => replayAudio(msg.audioB64!)} className="text-gray-500 hover:text-indigo-400 transition-colors">
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            {msg.role === 'user' && (
            <div className="w-8 h-8 bg-gray-700 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-sm">👤</div>
            )}
          </div>
        ))}

        {!showLauncherPanel && loading && (
          <div className="flex gap-3 justify-start">
            <BotAvatar speaking listening={false} level={botLevel} />
            <div className="bg-gray-800 px-4 py-3 rounded-2xl rounded-bl-sm">
              <div className="flex gap-1 items-center h-4">
                {[0, 1, 2].map(i => (
                  <div key={i} className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce"
                    style={{ animationDelay: `${i * 0.15}s` }} />
                ))}
              </div>
            </div>
          </div>
        )}
        {!showLauncherPanel && <div ref={bottomRef} />}
      </div>

      {activeCtas.length > 0 && (
        <div className="px-4 pb-3 bg-gray-950 border-t border-gray-800">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="text-xs uppercase tracking-[0.18em] text-gray-500">
              {ui.actionsAvailable} ({activeCtas.length})
            </p>
            <button
              type="button"
              onClick={() => setCtaTrayOpen(prev => !prev)}
              className="text-xs px-3 py-1.5 rounded-lg border border-gray-700 text-gray-300 hover:bg-gray-800"
            >
              {ctaTrayOpen ? ui.hideActions : ui.showActions}
            </button>
          </div>
          {ctaTrayOpen && (
            <div className="flex flex-wrap gap-2">
              {activeCtas.map((cta, index) => (
                <button
                  key={`${cta.url}-${index}`}
                  onClick={() => {
                    setCtaAutoOpenEnabled(false);
                    if (cta.url.startsWith('service://')) {
                      openServiceByKey(cta.url.replace('service://', '').trim());
                      return;
                    }
                    if (cta.url.startsWith('food-order://')) {
                      openFoodOrder();
                      return;
                    }
                    if (cta.url.startsWith('miniapp://')) {
                      openMiniApp(cta.url.replace('miniapp://', '').trim());
                      return;
                    }
                    setCtaModal(cta);
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                >
                  {pickLocalizedLabel(cta.label, activeLang) || cta.type}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Input bar */}
      <div className="px-4 pb-6 pt-3 bg-gray-900 border-t border-gray-800 shrink-0">
        {recorder.state === 'recording' && (
          <div className="flex items-center justify-center gap-2 mb-3 text-red-400 text-sm">
            <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
            {ui.recording} {recorder.duration}s
            <button onClick={recorder.cancel} className="text-gray-500 hover:text-gray-300 text-xs underline ml-1">{ui.cancelRecording}</button>
          </div>
        )}
        {quickServiceMenuOpen && (
          <div className="mb-3 rounded-2xl border border-gray-700 bg-gray-950 p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs uppercase tracking-[0.18em] text-gray-500">{ui.quickServices}</p>
              <button type="button" onClick={() => setQuickServiceMenuOpen(false)} className="text-xs text-gray-400 hover:text-white">×</button>
            </div>
            <div className="grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1 md:grid-cols-4">
              {tabletMiniApps.map(app => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => { setQuickServiceMenuOpen(false); openMiniApp(app.appKey); }}
                  className="rounded-xl bg-gray-800 px-3 py-2.5 text-left text-sm text-gray-200 hover:bg-gray-700"
                >
                  {app.icon ?? '🧩'} {pickLocalizedText(app.name, activeLang)}
                </button>
              ))}
              {launcherServices.map(service => (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => { setQuickServiceMenuOpen(false); openService(service); }}
                  className="rounded-xl bg-gray-800 px-3 py-2.5 text-left text-sm text-gray-200 hover:bg-gray-700"
                >
                  {service.cta?.icon ?? '🧩'} {pickLocalizedText(service.name, activeLang)}
                </button>
              ))}
            </div>
          </div>
        )}
        <form onSubmit={sendText} className="flex items-center gap-3">
          {(tabletMiniApps.length > 0 || launcherServices.length > 0) && (
            <button
              type="button"
              onClick={() => setQuickServiceMenuOpen(prev => !prev)}
              className="flex h-11 items-center gap-2 rounded-2xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500"
              title={ui.quickServices}
            >
              🧩
              <span className="hidden sm:inline">{activeLang === 'vi' ? 'Dịch vụ' : 'Services'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setRequestsOpen(true)}
            className="flex h-11 items-center gap-2 rounded-2xl bg-gray-800 px-3 text-xs font-semibold text-gray-100 hover:bg-gray-700"
            title={ui.myRequests}
          >
            📋
            <span className="hidden sm:inline">{ui.myRequests}</span>
          </button>
          <div className="relative flex-1">
            {inputText && recorder.state === 'idle' && (
              <button
                type="button"
                onClick={() => {
                  setInputText('');
                  inputRef.current?.focus();
                }}
                className="absolute -left-1 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-gray-700 bg-gray-950 text-xs text-gray-400 shadow-lg hover:border-indigo-500 hover:text-white"
                aria-label={activeLang === 'vi' ? 'Xoá nội dung nhập' : 'Clear input'}
              >
                ×
              </button>
            )}
            <input
              ref={inputRef}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              placeholder={recorder.state === 'recording' ? ui.recording : ui.typing}
              disabled={recorder.state !== 'idle' || loading}
              className="w-full bg-gray-800 border border-gray-700 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:opacity-50"
            />
          </div>
          {inputText.trim() ? (
            <button type="submit" disabled={loading}
              className="w-11 h-11 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-2xl flex items-center justify-center transition-colors shrink-0">
              <Send className="w-4 h-4" />
            </button>
          ) : (
            <button type="button" onClick={handleMicClick}
              disabled={loading || recorder.state === 'processing'}
              className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-all shrink-0 ${
                recorder.state === 'recording'
                  ? 'bg-red-600 hover:bg-red-500 scale-110 shadow-lg shadow-red-500/30 animate-pulse'
                  : recorder.state === 'processing' ? 'bg-gray-700 cursor-wait'
                  : (['zh', 'ja', 'ko'] as UiLang[]).includes(activeLang)
                    ? 'bg-indigo-600 hover:bg-indigo-500 ring-2 ring-indigo-300/40 shadow-lg shadow-indigo-500/30 animate-pulse'
                    : 'bg-indigo-600 hover:bg-indigo-500'
              } disabled:opacity-50`}>
              {recorder.state === 'processing' ? <Loader2 className="w-4 h-4 animate-spin" />
                : recorder.state === 'recording' ? <MicOff className="w-4 h-4" />
                : <Mic className="w-4 h-4" />}
            </button>
          )}
        </form>
      </div>

      {signageOpen && signageItems.length > 0 && (() => {
        const item = signageItems[signageIndex % signageItems.length];
        const title = pickLocalizedText(item.title, activeLang);
        const ctaLabel = pickLocalizedLabel(item.cta?.label, activeLang);
        const signageVideo = item.mediaType === 'video' ? toSignageVideoUrl(item.mediaUrl) : null;
        return (
          <div
            data-signage-overlay
            className="fixed inset-0 z-[60] bg-black text-white"
            onPointerDown={event => {
              if ((event.target as Element).closest('[data-signage-cta]')) return;
              dismissSignage('touch');
            }}
          >
            <div className="relative h-full w-full overflow-hidden">
              {item.mediaType === 'video' && signageVideo?.embedded ? (
                <iframe
                  key={item.id}
                  title={title || 'Signage video'}
                  src={signageVideo.url}
                  className="h-full w-full border-0"
                  allow="autoplay; encrypted-media; fullscreen; clipboard-read; clipboard-write"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              ) : item.mediaType === 'video' ? (
                <video
                  key={item.id}
                  src={item.mediaUrl}
                  className="h-full w-full object-cover"
                  autoPlay
                  muted
                  loop
                  playsInline
                />
              ) : (
                <img src={item.mediaUrl} alt={title || 'Signage'} className="h-full w-full object-cover" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/30" />
              <div className="absolute left-8 right-8 top-6 flex items-center justify-between gap-4">
                <div className="rounded-full bg-black/35 px-4 py-2 text-sm text-white/80 backdrop-blur">
                  {activeLang === 'en' ? 'Touch or speak to continue' : activeLang === 'zh' ? '触摸或说话即可继续' : activeLang === 'ja' ? 'タッチまたは話すと戻ります' : activeLang === 'ko' ? '터치하거나 말하면 돌아갑니다' : 'Chạm hoặc nói để quay lại'}
                </div>
                <button
                  data-signage-cta
                  type="button"
                  onClick={() => dismissSignage('close_button')}
                  className="rounded-full bg-black/35 px-4 py-2 text-sm font-semibold text-white backdrop-blur hover:bg-black/55"
                >
                  {ui.serviceModalClose}
                </button>
              </div>
              <div className="absolute bottom-10 left-8 right-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div>
                  <p className="max-w-3xl text-4xl font-bold drop-shadow-lg">{title}</p>
                  <p className="mt-3 text-sm text-white/70">
                    {signageIndex + 1}/{signageItems.length}
                  </p>
                </div>
                {item.cta?.type && item.cta.type !== 'none' && (
                  <button
                    data-signage-cta
                    type="button"
                    onClick={() => handleSignageCta(item)}
                    className="rounded-2xl bg-indigo-600 px-6 py-4 text-lg font-semibold text-white shadow-2xl shadow-indigo-900/40 hover:bg-indigo-500"
                  >
                    <span className="mr-2">{item.cta.icon ?? '↗'}</span>
                    {ctaLabel || (activeLang === 'en' ? 'Open now' : 'Mở ngay')}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {ctaModal && (
        <div className="fixed inset-0 z-50 bg-black/80 p-4 flex items-center justify-center">
          <div className="w-full max-w-5xl h-[88vh] bg-gray-950 rounded-2xl overflow-hidden border border-gray-700 shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800 bg-gray-900">
              <div>
                <p className="text-sm font-semibold text-white">
                  {pickLocalizedLabel(ctaModal.label, activeLang) || ui.serviceModalTitle}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={ctaModal.url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 rounded-lg bg-gray-800 text-gray-200 text-xs hover:bg-gray-700"
                >
                  {activeLang === 'en' ? 'Open new tab' : activeLang === 'zh' ? '在新标签页打开' : activeLang === 'ja' ? '新しいタブで開く' : activeLang === 'ko' ? '새 탭에서 열기' : 'Mở tab mới'}
                </a>
                <button
                  onClick={() => {
                    setCtaAutoOpenEnabled(false);
                    setCtaModal(null);
                  }}
                  className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs hover:bg-indigo-500"
                >
                  {ui.serviceModalClose}
                </button>
              </div>
            </div>
            <div className="flex-1 bg-black">
              {ctaModal.url.startsWith('service://') ? (
                <div className="h-full flex items-center justify-center text-white">
                  <button
                    onClick={() => openServiceByKey(ctaModal.url.replace('service://', '').trim())}
                    className="px-4 py-2 rounded-lg bg-indigo-600 text-white"
                  >
                    {activeLang === 'en' ? 'Open service form' : activeLang === 'zh' ? '打开服务表单' : activeLang === 'ja' ? 'サービスフォームを開く' : activeLang === 'ko' ? '서비스 양식 열기' : 'Mở form dịch vụ'}
                  </button>
                </div>
              ) : (ctaModal.type === 'video' || ctaModal.type === 'link' || ctaModal.type === 'booking' || ctaModal.type === 'map') ? (
                <iframe
                  title="CTA content"
                  src={ctaModal.type === 'video' ? toEmbedUrl(ctaModal.url) : ctaModal.url}
                  className="w-full h-full"
                  allow={ctaModal.type === 'video' ? 'autoplay; encrypted-media; fullscreen; clipboard-read; clipboard-write' : 'autoplay; fullscreen; clipboard-read; clipboard-write'}
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              ) : (
                <div className="h-full flex items-center justify-center text-white">
                  <a href={ctaModal.url} target="_blank" rel="noreferrer" className="text-indigo-400 underline">
                    {ctaModal.url}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {surveyOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 p-4 flex items-center justify-center">
          <div className="w-full max-w-md rounded-2xl bg-gray-950 border border-gray-700 p-5">
            <h3 className="text-lg font-semibold text-white">{ui.surveyTitle}</h3>
            <p className="text-sm text-gray-400 mt-1">{ui.surveyDesc}</p>
            <div className="flex gap-2 mt-4">
              {[1,2,3,4,5].map(score => (
                <button
                  key={score}
                  onClick={() => setSurveyScore(score)}
                  className={`w-10 h-10 rounded-xl border text-sm ${surveyScore === score ? 'bg-indigo-600 border-indigo-500 text-white' : 'border-gray-700 text-gray-300'}`}
                >
                  {score}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setSurveyOpen(false)} className="px-3 py-2 rounded-lg bg-gray-800 text-gray-200 text-xs">{ui.surveySkip}</button>
              <button onClick={submitSurvey} disabled={surveyScore === null} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs disabled:opacity-50">{ui.surveySend}</button>
            </div>
          </div>
        </div>
      )}

      {requestsOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60">
          <div className="h-full w-full max-w-md bg-gray-950 border-l border-gray-800 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-lg font-semibold text-white">{ui.myRequestsTitle}</p>
                <p className="text-xs text-gray-500">{HOTEL_ID}</p>
              </div>
              <button className="px-3 py-2 rounded-lg bg-gray-800 text-gray-200 hover:bg-gray-700" onClick={() => setRequestsOpen(false)}>
                ×
              </button>
            </div>
            <div className="px-5 py-3 border-b border-gray-800 flex items-center justify-between">
              <span className="text-xs text-gray-500">{guestActivities.length} {ui.myRequests.toLowerCase()}</span>
              <button
                type="button"
                onClick={loadMyServiceSubmissions}
                disabled={requestsLoading}
                className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-60"
              >
                {requestsLoading ? '...' : ui.myRequestsRefresh}
              </button>
            </div>
            <div className="px-5 pt-3 border-b border-gray-800">
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-gray-900 p-1">
                {[
                  { key: 'active' as const, label: ui.myRequestsActiveTab, count: activeGuestActivities.length },
                  { key: 'ended' as const, label: ui.myRequestsEndedTab, count: endedGuestActivities.length },
                ].map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setRequestsTab(tab.key)}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                      requestsTab === tab.key
                        ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-900/30'
                        : 'text-gray-400 hover:bg-gray-800 hover:text-gray-100'
                    }`}
                  >
                    {tab.label} <span className="opacity-70">({tab.count})</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {requestsLoading ? (
                <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-indigo-300" /></div>
              ) : (requestsTab === 'active' ? activeGuestActivities : endedGuestActivities).length === 0 ? (
                <div className="rounded-2xl border border-gray-800 bg-gray-900/70 p-5 text-sm text-gray-400">
                  {requestsTab === 'active' ? ui.myRequestsEmpty : ui.myRequestsEndedEmpty}
                </div>
              ) : (requestsTab === 'active' ? activeGuestActivities : endedGuestActivities).map(activity => {
                const status = getActivityStatusMeta(activity);
                const submission = activity.type === 'service_submission' ? activity.raw as ServiceSubmission | undefined : undefined;
                const dueAt = submission ? parseSubmissionDueAt(submission) : null;
                const room = submission ? getPayloadValueByRole(submission, 'room_number') : undefined;
                const guestName = submission ? getPayloadValueByRole(submission, 'guest_name') : undefined;
                const moneyText = activity.type === 'food_order' || activity.type === 'laundry_order' || activity.type === 'transport_request' ? formatMoney(activity.totalAmount, activity.currency) : '';
                const activityItems = activity.type === 'food_order' || activity.type === 'laundry_order' ? activityItemsOf(activity) : [];
                const activityMedia = activity.type === 'lost_found_case' ? activityMediaOf(activity) : [];
                return (
                  <div key={activity.id} className="rounded-2xl border border-gray-800 bg-gray-900 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-white">{activity.title}</p>
                          <span className="rounded-full bg-gray-800 px-2 py-0.5 text-[11px] text-gray-400">{activityTypeLabel(activity)}</span>
                        </div>
                        {(activity.summary || guestName || room || moneyText) && (
                          <p className="mt-1 text-xs text-gray-500">
                            {[activity.summary, guestName, room ? `Room ${room}` : '', moneyText].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className={`rounded-full border px-2.5 py-1 text-xs ${status.className}`}>{status.label}</span>
                        {(activity.type === 'food_order' || activity.type === 'laundry_order' || activity.type === 'transport_request') && activity.paymentStatus && (
                          <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-200">
                            {[
                              paymentStatusLabel(activity.paymentStatus),
                              activity.paymentMethod,
                              activity.paymentReference,
                            ].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-gray-950/70 p-2">
                        <p className="text-gray-500">{ui.serviceSubmittedAt}</p>
                        <p className="mt-1 text-gray-200">{formatDateTime(activity.submittedAt ?? activity.createdAt)}</p>
                      </div>
                      <div className="rounded-xl bg-gray-950/70 p-2">
                        <p className="text-gray-500">{ui.serviceDueAt}</p>
                        <p className="mt-1 text-gray-200">{dueAt ? formatDateTime(dueAt) : '—'}</p>
                      </div>
                    </div>
                    {activity.note && (
                      <div className="rounded-xl bg-indigo-500/10 p-3 text-xs text-indigo-100">
                        <span className="text-indigo-300">{ui.serviceNote}: </span>{activity.note}
                      </div>
                    )}
                    {(activity.type === 'food_order' || activity.type === 'laundry_order') && activityItems.length > 0 && (
                      <div className="rounded-xl bg-gray-950/60 p-3 text-xs text-gray-100">
                        <p className="mb-2 font-semibold text-gray-300">
                          {activity.type === 'laundry_order'
                            ? (activeLang === 'vi' ? 'Đồ đã gửi giặt' : 'Laundry items')
                            : (activeLang === 'vi' ? 'Món đã đặt' : 'Ordered items')}
                        </p>
                        <div className="space-y-2">
                          {activityItems.map(item => {
                            const optionsText = foodOrderItemOptions(item);
                            return (
                              <div key={item.id} className="rounded-lg border border-gray-800 bg-gray-900/80 px-3 py-2">
                                <div className="flex items-start justify-between gap-3">
                                  <div>
                                    <p className="font-semibold text-white">{foodOrderItemName(item)} <span className="text-indigo-300">x{item.quantity}</span></p>
                                    {optionsText && <p className="mt-1 text-emerald-300">{optionsText}</p>}
                                    {item.note?.trim() && <p className="mt-1 text-amber-200">{activeLang === 'vi' ? 'Ghi chú món' : 'Item note'}: {item.note}</p>}
                                  </div>
                                  <span className="shrink-0 text-gray-400">{formatMoney(Number(item.lineTotal ?? item.unitPrice ?? 0), activity.currency)}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {activity.type === 'lost_found_case' && activityMedia.length > 0 && (
                      <div className="flex gap-2 overflow-x-auto rounded-xl bg-gray-950/60 p-3">
                        {activityMedia.filter(item => item?.url).slice(0, 6).map((item, index) => (
                          <a key={item.publicId ?? item.url ?? index} href={item.url} target="_blank" rel="noreferrer" className="block h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-gray-800 bg-gray-900">
                            {item.type === 'video' || item.resourceType === 'video' ? (
                              <video src={item.url} className="h-full w-full object-cover" />
                            ) : (
                              <img src={item.url} alt="Lost & Found" className="h-full w-full object-cover" />
                            )}
                          </a>
                        ))}
                      </div>
                    )}
                    {activity.type === 'service_submission' && submission?.status === 'submitted' && (
                      <button
                        type="button"
                        onClick={() => cancelSubmission(submission)}
                        disabled={cancellingSubmissionId === submission.id}
                        className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-60"
                      >
                        {cancellingSubmissionId === submission.id ? '...' : ui.cancelRequest}
                      </button>
                    )}
                    {activity.type === 'laundry_order' && activity.status === 'submitted' && (
                      <button
                        type="button"
                        onClick={() => cancelLaundryActivity(activity)}
                        disabled={cancellingSubmissionId === activity.sourceId}
                        className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-60"
                      >
                        {cancellingSubmissionId === activity.sourceId ? '...' : ui.cancelRequest}
                      </button>
                    )}
                    {activity.type === 'transport_request' && activity.canCancel && (
                      <button
                        type="button"
                        onClick={() => cancelTransportActivity(activity)}
                        disabled={cancellingSubmissionId === activity.sourceId}
                        className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-60"
                      >
                        {cancellingSubmissionId === activity.sourceId ? '...' : ui.cancelRequest}
                      </button>
                    )}
                    {activity.type === 'lost_found_case' && activity.canCancel && (
                      <button
                        type="button"
                        onClick={() => cancelLostFoundActivity(activity)}
                        disabled={cancellingSubmissionId === activity.sourceId}
                        className="w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-60"
                      >
                        {cancellingSubmissionId === activity.sourceId ? '...' : ui.cancelRequest}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {serviceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white text-gray-900 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <p className="font-semibold text-lg">{pickLocalizedText(serviceModal.name, activeLang)}</p>
                <p className="text-sm text-gray-500">{pickLocalizedText(serviceModal.description, activeLang)}</p>
                {serviceMatchInfo && (
                  <p className="text-xs text-emerald-600 mt-1">
                    Match: <span className="font-mono">{serviceMatchInfo.serviceKey}</span>
                    {' '}Â· trigger: <span className="font-mono">{serviceMatchInfo.trigger}</span>
                  </p>
                )}
              </div>
              <button className="px-3 py-2 rounded-lg bg-gray-100" onClick={() => setServiceModal(null)}>{ui.serviceModalClose}</button>
            </div>
            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              {(serviceModal.formSchema ?? []).map(field => (
                <div key={field.key} className="space-y-1.5">
                  <label className="text-sm font-medium">{pickLocalizedText(field.label, activeLang)}{field.required ? ' *' : ''}</label>
                  {field.type === 'textarea' ? (
                    <textarea
                      value={serviceForm[field.key] ?? ''}
                      onChange={e => setServiceForm(prev => ({ ...prev, [field.key]: e.target.value }))}
                      placeholder={pickLocalizedText(field.placeholder, activeLang)}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 min-h-24"
                    />
                  ) : field.type === 'select' ? (
                    <select
                      value={serviceForm[field.key] ?? ''}
                      onChange={e => setServiceForm(prev => ({ ...prev, [field.key]: e.target.value }))}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2 bg-white"
                    >
                      <option value="">{activeLang === 'vi' ? '-- Chọn --' : activeLang === 'zh' ? '-- 选择 --' : activeLang === 'ja' ? '-- 選択 --' : activeLang === 'ko' ? '-- 선택 --' : '-- Select --'}</option>
                      {(field.options ?? []).map((opt, idx) => {
                        const value = typeof opt === 'string' ? opt : opt.value;
                        const label = typeof opt === 'string' ? opt : pickLocalizedText(opt.label, activeLang);
                        return <option key={`${field.key}-${idx}`} value={value}>{label}</option>;
                      })}
                    </select>
                  ) : (
                    <input
                      type={field.type === 'number' ? 'number' : field.type}
                      value={serviceForm[field.key] ?? ''}
                      onChange={e => setServiceForm(prev => ({ ...prev, [field.key]: e.target.value }))}
                      placeholder={pickLocalizedText(field.placeholder, activeLang)}
                      className="w-full rounded-xl border border-gray-300 px-3 py-2"
                    />
                  )}
                  {field.helpText && <p className="text-xs text-gray-500">{pickLocalizedText(field.helpText, activeLang)}</p>}
                </div>
              ))}
            </div>
            <div className="px-5 py-4 border-t border-gray-100 flex justify-end gap-2">
              <button className="px-4 py-2 rounded-lg bg-gray-100" onClick={() => setServiceModal(null)}>{ui.serviceModalCancel}</button>
              <button className="px-4 py-2 rounded-lg bg-indigo-600 text-white" onClick={submitServiceForm}>{ui.serviceModalSubmit}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// PWA Banners

export function InstallBanner({ onInstall, onDismiss, lang = 'vi' }: { onInstall: () => void; onDismiss: () => void; lang?: UiLang }) {
  const ui = UI_TEXT[lang] ?? UI_TEXT.vi;
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-4 bg-gray-900 border-t border-gray-700 shadow-2xl">
      <div className="flex items-center gap-3 max-w-sm mx-auto">
        <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shrink-0 text-lg">🏨</div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-white">{ui.installTitle}</p>
          <p className="text-xs text-gray-400">{ui.installDesc}</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={onDismiss} className="px-3 py-1.5 text-xs text-gray-400 hover:text-white transition-colors">{ui.installDismiss}</button>
          <button onClick={onInstall} className="px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-colors font-medium">{ui.installAction}</button>
        </div>
      </div>
    </div>
  );
}

export function UpdateBanner({ onUpdate, lang = 'vi' }: { onUpdate: () => void; lang?: UiLang }) {
  const ui = UI_TEXT[lang] ?? UI_TEXT.vi;
  return (
    <div className="fixed top-0 left-0 right-0 z-50 px-4 py-2 bg-indigo-600 flex items-center justify-between">
      <p className="text-xs text-white">{ui.updateAvailable}</p>
      <button onClick={onUpdate} className="text-xs bg-white text-indigo-600 px-2 py-1 rounded font-medium">{ui.updateAction}</button>
    </div>
  );
}

