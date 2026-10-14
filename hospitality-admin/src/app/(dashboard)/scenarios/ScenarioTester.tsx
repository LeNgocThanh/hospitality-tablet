'use client';
import { useState, useRef, useEffect } from 'react';
import { scenarioApi, testApi, apiKeyApi } from '@/api/client';
import type { Scenario, ApiKey } from '@/types';
import { Button, Input, Label, Badge, Spinner } from '@/components/ui';
import {
  Send, Mic, Volume2, ChevronDown, ChevronUp,
  CheckCircle, XCircle, Layers, Brain, Search,
  Link, Clock, Zap, RefreshCw,
} from 'lucide-react';

interface Props {
  slug: string;
}

interface TestMessage {
  id:   string;
  role: 'user' | 'bot';
  text: string;
  lang?: string;
  debug?: DebugInfo;
  audioB64?: string;
  ts:   Date;
}

interface DebugInfo {
  matchedScenarios: string[];
  usedRag:         boolean;
  ragChunks:       number;
  llmProvider:     string;
  totalDurationMs: number;
  sttDurationMs?:  number;
  ttsDurationMs?:  number;
  ctas?:           any[];
}

const LANG_OPTIONS = [
  { value: '',   label: '🌐 Auto detect' },
  { value: 'vi', label: '🇻🇳 Tiếng Việt' },
  { value: 'en', label: '🇬🇧 English' },
  { value: 'zh', label: '🇨🇳 中文' },
  { value: 'ja', label: '🇯🇵 日本語' },
  { value: 'ko', label: '🇰🇷 한국어' },
];

const QUICK_TESTS = [
  { label: '🏨 Phòng',    text: 'Giá phòng Deluxe bao nhiêu tiền?',         lang: 'vi' },
  { label: '✈️ Tour',     text: 'Tôi muốn đi tour Hội An, có không?',        lang: 'vi' },
  { label: '🍽️ Menu',    text: 'Nhà hàng có món chay không?',               lang: 'vi' },
  { label: '💆 Spa',      text: 'Đặt lịch spa chiều nay được không?',         lang: 'vi' },
  { label: '🚨 SOS',      text: 'Có cháy trong phòng, tôi phải làm gì?',     lang: 'vi' },
  { label: '🇬🇧 Policy', text: 'What is your cancellation policy?',          lang: 'en' },
  { label: '🇬🇧 Tour',   text: 'Do you have city tours available?',          lang: 'en' },
  { label: '🇬🇧 Food',   text: 'What do you recommend for dinner tonight?',  lang: 'en' },
];

export function ScenarioTester({ slug }: Props) {
  const [messages,  setMessages]  = useState<TestMessage[]>([]);
  const [input,     setInput]     = useState('');
  const [lang,      setLang]      = useState('');
  const [apiKey,    setApiKey]    = useState('');
  const [apiKeys,   setApiKeys]   = useState<ApiKey[]>([]);
  const [loading,   setLoading]   = useState(false);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [showDebug, setShowDebug] = useState(true);
  const bottomRef  = useRef<HTMLDivElement>(null);
  const audioRef   = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    Promise.all([
      apiKeyApi.list(slug),
      scenarioApi.list(slug),
    ]).then(([keys, scens]) => {
      setApiKeys(keys.data);
      setScenarios(scens.data);
      if (keys.data.length > 0) setApiKey(keys.data[0].key);
    });
  }, [slug]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function send(text?: string, forceLang?: string) {
    const q = (text ?? input).trim();
    if (!q || loading) return;
    if (!apiKey) { alert('Cần chọn API key để test'); return; }

    setInput('');
    const userMsg: TestMessage = {
      id: crypto.randomUUID(), role: 'user', text: q, ts: new Date(),
    };
    setMessages(prev => [...prev, userMsg]);
    setLoading(true);

    try {
      const res  = await testApi.chat(slug, apiKey, q, (forceLang ?? lang) || undefined);
      const data = res.data;
      const meta = data.meta ?? {};

      const botMsg: TestMessage = {
        id:       crypto.randomUUID(),
        role:     'bot',
        text:     data.text,
        lang:     data.lang,
        audioB64: data.audioB64,
        ts:       new Date(),
        debug: {
          matchedScenarios: meta.matchedScenarios ?? [],
          usedRag:          meta.usedRag ?? false,
          ragChunks:        meta.ragChunks ?? 0,
          llmProvider:      meta.llmProvider ?? '?',
          totalDurationMs:  meta.totalDurationMs ?? 0,
          sttDurationMs:    meta.sttDurationMs,
          ttsDurationMs:    meta.ttsDurationMs,
          ctas:             meta.ctas ?? [],
        },
      };
      setMessages(prev => [...prev, botMsg]);

      // Auto-play audio
      if (data.audioB64) {
        audioRef.current?.pause();
        const blob  = new Blob([Uint8Array.from(atob(data.audioB64), c => c.charCodeAt(0))], { type: 'audio/wav' });
        const url   = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => URL.revokeObjectURL(url);
        audioRef.current = audio;
        audio.play().catch(() => {});
      }
    } catch (err: any) {
      setMessages(prev => [...prev, {
        id: crypto.randomUUID(), role: 'bot',
        text: `❌ Lỗi: ${err.response?.data?.message ?? err.message}`,
        ts: new Date(),
      }]);
    } finally { setLoading(false); }
  }

  function replayAudio(b64: string) {
    audioRef.current?.pause();
    const blob  = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'audio/wav' });
    const url   = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audioRef.current = audio;
    audio.play().catch(() => {});
  }

  const activeScenarios = scenarios.filter(s => s.isActive);

  return (
    <div className="flex flex-col h-full">
      {/* Config bar */}
      <div className="flex items-center gap-3 p-4 bg-gray-50 border-b border-gray-200 shrink-0 flex-wrap">
        <div className="flex items-center gap-2 flex-1 min-w-48">
          <Label className="text-xs whitespace-nowrap">API Key:</Label>
          <select value={apiKey} onChange={e => setApiKey(e.target.value)}
            className="flex-1 h-8 rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500">
            {apiKeys.length === 0 && <option value="">— Chưa có API key —</option>}
            {apiKeys.filter(k => k.isActive).map(k => (
              <option key={k.id} value={k.key}>{k.label} ({k.key.slice(0, 16)}...)</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <Label className="text-xs whitespace-nowrap">Ngôn ngữ:</Label>
          <select value={lang} onChange={e => setLang(e.target.value)}
            className="h-8 rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500">
            {LANG_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
            <input type="checkbox" checked={showDebug} onChange={e => setShowDebug(e.target.checked)}
              className="rounded border-gray-300 text-indigo-600" />
            Hiện debug
          </label>
          <button onClick={() => setMessages([])}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 px-2 py-1 rounded hover:bg-gray-200 transition-colors">
            <RefreshCw className="w-3 h-3" /> Clear
          </button>
        </div>
      </div>

      {/* Active scenarios summary */}
      {activeScenarios.length > 0 && (
        <div className="px-4 py-2 bg-indigo-50 border-b border-indigo-100 flex items-center gap-2 flex-wrap shrink-0">
          <span className="text-xs text-indigo-600 font-medium">
            {activeScenarios.length} kịch bản đang bật:
          </span>
          {activeScenarios.slice(0, 5).map(s => (
            <span key={s.id} className="text-xs bg-white border border-indigo-200 text-indigo-700 px-2 py-0.5 rounded-full">
              P{s.priority} · {s.name}
            </span>
          ))}
          {activeScenarios.length > 5 && (
            <span className="text-xs text-indigo-400">+{activeScenarios.length - 5} nữa</span>
          )}
        </div>
      )}

      {/* Quick tests */}
      <div className="px-4 py-2 border-b border-gray-100 flex gap-1.5 overflow-x-auto shrink-0">
        <span className="text-xs text-gray-400 self-center whitespace-nowrap mr-1">Quick test:</span>
        {QUICK_TESTS.map(qt => (
          <button key={qt.text} onClick={() => send(qt.text, qt.lang)}
            disabled={loading}
            className="shrink-0 text-xs px-3 py-1.5 bg-white border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 rounded-lg text-gray-700 transition-colors whitespace-nowrap disabled:opacity-50">
            {qt.label}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 py-12">
            <Zap className="w-10 h-10 mb-3 opacity-30" />
            <p className="text-sm font-medium">Bắt đầu test kịch bản</p>
            <p className="text-xs mt-1 text-center">
              Gõ câu hỏi hoặc chọn quick test bên trên để xem<br/>
              kịch bản nào được kích hoạt và bot trả lời ra sao
            </p>
          </div>
        )}

        {messages.map(msg => (
          <div key={msg.id} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>

            {msg.role === 'bot' && (
              <div className="w-8 h-8 bg-indigo-600 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-sm">🤖</div>
            )}

            <div className={`max-w-[80%] flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
              {/* Bubble */}
              <div className={`px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
                msg.role === 'user'
                  ? 'bg-indigo-600 text-white rounded-br-sm'
                  : 'bg-white border border-gray-200 text-gray-800 rounded-bl-sm shadow-sm'
              }`}>
                {msg.text}
              </div>

              {/* Meta row */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-gray-400">
                  {msg.ts.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                {msg.lang && (
                  <Badge variant="info" className="text-xs">{msg.lang}</Badge>
                )}
                {msg.audioB64 && (
                  <button onClick={() => replayAudio(msg.audioB64!)}
                    className="flex items-center gap-1 text-xs text-indigo-500 hover:text-indigo-700">
                    <Volume2 className="w-3.5 h-3.5" /> Nghe lại
                  </button>
                )}
              </div>

              {/* Debug panel */}
              {msg.role === 'bot' && msg.debug && showDebug && (
                <DebugPanel debug={msg.debug} />
              )}
            </div>

            {msg.role === 'user' && (
              <div className="w-8 h-8 bg-gray-200 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-sm">👤</div>
            )}
          </div>
        ))}

        {/* Loading */}
        {loading && (
          <div className="flex gap-3 justify-start">
            <div className="w-8 h-8 bg-indigo-600 rounded-xl flex items-center justify-center shrink-0 text-sm">🤖</div>
            <div className="bg-white border border-gray-200 px-4 py-3 rounded-2xl rounded-bl-sm shadow-sm">
              <div className="flex gap-1 items-center">
                {[0,1,2].map(i => (
                  <div key={i} className="w-1.5 h-1.5 bg-indigo-400 rounded-full animate-bounce"
                    style={{ animationDelay: `${i * 0.15}s` }} />
                ))}
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="p-4 border-t border-gray-200 shrink-0">
        <form onSubmit={e => { e.preventDefault(); send(); }} className="flex gap-2">
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Nhập câu hỏi để test kịch bản..."
            disabled={loading}
            className="flex-1 h-10 rounded-xl border border-gray-300 px-4 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
          />
          <Button type="submit" disabled={!input.trim() || loading} loading={loading} size="md">
            <Send className="w-4 h-4" />
          </Button>
        </form>
      </div>
    </div>
  );
}

// ─── DebugPanel ───────────────────────────────────────────────────────────────

function DebugPanel({ debug }: { debug: DebugInfo }) {
  const [open, setOpen] = useState(true);

  return (
    <div className="w-full bg-gray-900 rounded-xl overflow-hidden text-xs border border-gray-800">
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-3 py-2 text-gray-400 hover:text-gray-200 transition-colors">
        <div className="flex items-center gap-2">
          <span className="font-mono text-indigo-400">DEBUG</span>
          {debug.matchedScenarios.length > 0 && (
            <span className="bg-indigo-900 text-indigo-300 px-1.5 py-0.5 rounded text-xs">
              {debug.matchedScenarios.length} scenario matched
            </span>
          )}
        </div>
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3 border-t border-gray-800">

          {/* Matched scenarios */}
          <div>
            <p className="text-gray-500 text-xs mb-1.5 mt-2 font-medium uppercase tracking-wide">Kịch bản kích hoạt</p>
            {debug.matchedScenarios.length === 0 ? (
              <div className="flex items-center gap-2 text-gray-600">
                <XCircle className="w-3.5 h-3.5" />
                <span>Không có kịch bản nào match — dùng default RAG</span>
              </div>
            ) : (
              <div className="space-y-1">
                {debug.matchedScenarios.map((name, i) => (
                  <div key={i} className="flex items-center gap-2 text-emerald-400">
                    <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stats grid */}
          <div className="grid grid-cols-2 gap-2">
            <StatRow icon={Search} label="RAG"
              value={debug.usedRag ? `✓ ${debug.ragChunks} chunks` : '✗ không dùng'}
              color={debug.usedRag ? 'text-emerald-400' : 'text-gray-600'} />
            <StatRow icon={Brain} label="LLM"
              value={debug.llmProvider}
              color="text-purple-400" />
            <StatRow icon={Clock} label="Tổng thời gian"
              value={`${debug.totalDurationMs}ms`}
              color={debug.totalDurationMs > 5000 ? 'text-amber-400' : 'text-blue-400'} />
            {debug.sttDurationMs && (
              <StatRow icon={Mic} label="STT"
                value={`${debug.sttDurationMs}ms`}
                color="text-cyan-400" />
            )}
          </div>

          {/* CTAs */}
          {debug.ctas && debug.ctas.length > 0 && (
            <div>
              <p className="text-gray-500 text-xs mb-1.5 font-medium uppercase tracking-wide">CTAs inject</p>
              <div className="space-y-1">
                {debug.ctas.map((cta: any, i: number) => (
                  <div key={i} className="flex items-center gap-2 text-indigo-400">
                    <Link className="w-3 h-3 shrink-0" />
                    <span>{cta.icon} {cta.label?.vi ?? cta.label?.en}</span>
                    <span className="text-gray-600 truncate">→ {cta.url}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatRow({ icon: Icon, label, value, color }: {
  icon: any; label: string; value: string; color: string;
}) {
  return (
    <div className="flex items-center gap-2 bg-gray-800 rounded-lg px-2.5 py-2">
      <Icon className={`w-3.5 h-3.5 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className="text-gray-500 text-xs">{label}</p>
        <p className={`font-mono text-xs font-medium truncate ${color}`}>{value}</p>
      </div>
    </div>
  );
}

