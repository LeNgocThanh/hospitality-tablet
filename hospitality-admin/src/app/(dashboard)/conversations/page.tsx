'use client';
import { useState, useEffect, useRef } from 'react';
import { hotelApi, conversationApi, ragApi } from '@/api/client';
import type { Hotel, Conversation, ConversationLifecycle } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, Button, Select, Badge, Spinner, Input, Label, Empty, Toast } from '@/components/ui';
import { Search, Filter, X, ChevronLeft, ChevronRight, RefreshCw, Download, Star, Plus } from 'lucide-react';
import { formatDate, formatDuration } from '@/lib/utils';

interface Filters {
  search: string;
  lang: string;
  from: string;
  to: string;
  ragHit: string;
  hadError: string;
  sessionId: string;
}

interface ConversationPageData {
  items: Conversation[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

interface LifecyclePageData {
  items: ConversationLifecycle[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

interface RagDraft {
  conversation: Conversation;
  documentId: string;
  filename: string;
  lang: string;
  category: string;
  title: string;
  answer: string;
}

interface ReplayResult {
  success: boolean;
  dryRun: boolean;
  sessionId: string;
  turns: number;
  results: Array<{
    index: number;
    conversationId: string;
    createdAt: string;
    userText: string;
    oldBotText: string;
    newBotText: string;
    changed: boolean;
    oldMeta: Record<string, any>;
    newMeta: Record<string, any>;
    durationMs: number;
  }>;
}

const EMPTY_FILTERS: Filters = { search: '', lang: '', from: '', to: '', ragHit: 'all', hadError: 'all', sessionId: '' };

const LANG_OPTIONS = [
  { value: '', label: 'Tất cả ngôn ngữ' },
  { value: 'vi', label: '🇻🇳 Tiếng Việt' },
  { value: 'en', label: '🇬🇧 English' },
  { value: 'zh', label: '🇨🇳 中文' },
  { value: 'ja', label: '🇯🇵 日本語' },
  { value: 'ko', label: '🇰🇷 한국어' },
];

const LANG_FLAGS: Record<string, string> = { vi: '🇻🇳', en: '🇬🇧', zh: '🇨🇳', ja: '🇯🇵', ko: '🇰🇷' };

const RAG_CATEGORIES = [
  { value: 'faq', label: 'FAQ' },
  { value: 'service', label: 'Dịch vụ' },
  { value: 'menu', label: 'Menu' },
  { value: 'policy', label: 'Chính sách' },
  { value: 'room', label: 'Phòng' },
  { value: 'general', label: 'Thông tin chung' },
];

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 70) || 'conversation';
}

function getConversationEvent(conv: Conversation) {
  const eventType = conv.meta?.eventType;
  if (eventType === 'service.open') {
    return { label: 'Mở form', variant: 'info' as const };
  }
  if (eventType === 'service.submit') {
    return { label: 'Gửi form', variant: 'success' as const };
  }
  if (conv.hadAudio) {
    return { label: 'Voice', variant: 'warning' as const };
  }
  return { label: 'Chat', variant: 'gray' as const };
}

function getServiceLabel(conv: Conversation) {
  const serviceKey = conv.meta?.serviceKey;
  return typeof serviceKey === 'string' && serviceKey.trim() ? serviceKey : '';
}

function getPayloadRows(conv: Conversation) {
  const payload = conv.meta?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  return Object.entries(payload).filter(([, value]) => value !== undefined && value !== null && value !== '');
}

function formatPayloadValue(value: unknown) {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object' && value !== null) return JSON.stringify(value);
  return String(value);
}

export default function ConversationsPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [slug, setSlug] = useState('');
  const [viewMode, setViewMode] = useState<'lifecycles' | 'conversations'>('lifecycles');
  const [conversations, setConversations] = useState<ConversationPageData | null>(null);
  const [lifecycles, setLifecycles] = useState<LifecyclePageData | null>(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<ConversationLifecycle | null>(null);
  const [selectedConversations, setSelectedConversations] = useState<Conversation[]>([]);
  const [ragDraft, setRagDraft] = useState<RagDraft | null>(null);
  const [savingRag, setSavingRag] = useState(false);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayResult, setReplayResult] = useState<ReplayResult | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [activeFiltersCount, setActiveFiltersCount] = useState(0);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { hotelApi.list().then(r => { setHotels(r.data); if (r.data.length > 0) setSlug(r.data[0].slug); }); }, []);
  useEffect(() => { if (slug) { setPage(1); load(1); } }, [slug, filters, viewMode]);
  useEffect(() => { if (slug) load(page); }, [page]);
  useEffect(() => { setActiveFiltersCount(Object.entries(filters).filter(([, v]) => v !== '' && v !== 'all').length); }, [filters]);

  async function load(p = page) {
    setLoading(true);
    try {
      if (viewMode === 'lifecycles') {
        const lifeRes = await conversationApi.lifecycle(slug, p, limit);
        const surveyRes = await conversationApi.surveys(slug, 1, 200).catch(() => null);
        const surveyMap = new Map<string, any>();
        (surveyRes?.data?.items ?? []).forEach((survey: any) => surveyMap.set(survey.sessionId, survey));
        const items = (lifeRes.data.items ?? []).map((item: ConversationLifecycle) => ({ ...item, survey: surveyMap.get(item.sessionId) ?? null }));
        setLifecycles({ ...lifeRes.data, items });
        setConversations(null);
      } else {
        const params: any = { page: p, limit };
        if (filters.lang) params.lang = filters.lang;
        if (filters.from) params.from = filters.from;
        if (filters.to) params.to = filters.to;
        if (filters.search) params.search = filters.search;
        if (filters.sessionId) params.sessionId = filters.sessionId;
        if (filters.ragHit !== 'all') params.ragHit = filters.ragHit === 'true';
        if (filters.hadError !== 'all') params.hadError = filters.hadError === 'true';
        const res = await conversationApi.list(slug, params);
        setConversations(res.data);
        setLifecycles(null);
      }
    } catch {}
    finally { setLoading(false); }
  }

  function setFilter(key: keyof Filters, value: string) { setFilters(f => ({ ...f, [key]: value })); setPage(1); }
  function clearFilters() { setFilters(EMPTY_FILTERS); setPage(1); }
  function handleSearch(value: string) { setFilters(f => ({ ...f, search: value })); if (searchRef.current) clearTimeout(searchRef.current); searchRef.current = setTimeout(() => setPage(1), 400); }

  function openRagDraft(conv: Conversation) {
    const question = conv.userText?.trim() || 'Câu hỏi từ hội thoại';
    const docId = `conv-${slugify(question)}-${Date.now()}`;
    setRagDraft({
      conversation: conv,
      documentId: docId,
      filename: `RAG từ hội thoại - ${question.slice(0, 80)}`,
      lang: conv.lang || 'vi',
      category: conv.ragHit ? 'faq' : 'general',
      title: question,
      answer: conv.botText?.trim() || '',
    });
  }

  async function saveRagDraft() {
    if (!ragDraft) return;
    if (!ragDraft.title.trim() || !ragDraft.answer.trim()) {
      setToast({ msg: 'Vui lòng nhập câu hỏi và câu trả lời chuẩn', type: 'error' });
      return;
    }
    setSavingRag(true);
    try {
      const chunk = [
        `Câu hỏi: ${ragDraft.title.trim()}`,
        `Câu trả lời chuẩn: ${ragDraft.answer.trim()}`,
        '',
        `Nguồn: conversation ${ragDraft.conversation.id}, session ${ragDraft.conversation.sessionId}`,
      ].join('\n');
      const res = await ragApi.ingestText({
        hotelId: slug,
        lang: ragDraft.lang,
        category: ragDraft.category,
        documentId: ragDraft.documentId.trim() || `conv-${Date.now()}`,
        filename: ragDraft.filename.trim() || 'RAG từ hội thoại',
        chunks: [chunk],
      });
      setToast({ msg: `Đã tạo RAG (${res.data.chunksIngested ?? 1} chunk)`, type: 'success' });
      setRagDraft(null);
    } catch (err: any) {
      setToast({ msg: `Không tạo được RAG: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setSavingRag(false);
    }
  }

  async function openLifecycle(item: ConversationLifecycle) {
    setSelected(item);
    setReplayResult(null);
    const res = await conversationApi.list(slug, { page: 1, limit: 50, sessionId: item.sessionId });
    setSelectedConversations(res.data.items ?? []);
  }

  async function runReplayTest() {
    if (!selected) return;
    setReplayLoading(true);
    setReplayResult(null);
    try {
      const res = await conversationApi.replayTest(slug, selected.sessionId);
      setReplayResult(res.data);
      setToast({ msg: `Replay dry-run xong: ${res.data.turns} turns`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Replay lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setReplayLoading(false);
    }
  }

  function exportCsv() {
    const rows = viewMode === 'lifecycles' ? lifecycles?.items : conversations?.items;
    if (!rows?.length) return;
    const headers = viewMode === 'lifecycles'
      ? ['Thời gian','Câu hỏi đầu tiên','Ngôn ngữ','Trạng thái','Turns','Lý do đóng','Survey','Điểm']
      : ['Thời gian','Session','Loại','Ngôn ngữ','Câu hỏi','Câu trả lời','RAG','Lỗi','Thời lượng(ms)'];
    const csvRows = viewMode === 'lifecycles'
      ? rows.map(row => {
          const item = row as ConversationLifecycle;
          return [formatDate(item.lastActivityAt), `"${(item.firstUserText ?? '').replace(/"/g, '""')}"`, item.lang, item.status, item.turns, item.closeReason ?? '', item.survey?.label ?? item.surveyStatus ?? '', item.survey?.score ?? ''];
        })
      : rows.map(row => {
          const item = row as Conversation;
          return [formatDate(item.createdAt), item.sessionId, getConversationEvent(item).label, item.lang, `"${(item.userText ?? '').replace(/"/g, '""')}"`, `"${(item.botText ?? '').replace(/"/g, '""')}"`, item.ragHit ? 'Có' : 'Không', item.hadError ? 'Có' : 'Không', item.totalDurationMs];
        });
    const csv = [headers, ...csvRows].map(r => r.join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${viewMode}-${slug}-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <div className={`flex flex-col overflow-hidden flex-1 ${selected ? 'border-r border-gray-200' : ''}`}>
        <div className="px-8 py-5 border-b border-gray-200 bg-white shrink-0">
          <div className="flex items-center justify-between mb-4 gap-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Lịch sử hội thoại</h1>
              <p className="text-gray-500 text-sm mt-0.5">
                {viewMode === 'lifecycles'
                  ? `${lifecycles?.total?.toLocaleString('vi-VN') ?? 0} lifecycle`
                  : `${conversations?.total?.toLocaleString('vi-VN') ?? 0} hội thoại`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Button variant={viewMode === 'lifecycles' ? 'default' : 'outline'} size="sm" onClick={() => setViewMode('lifecycles')}>Lifecycle</Button>
              <Button variant={viewMode === 'conversations' ? 'default' : 'outline'} size="sm" onClick={() => setViewMode('conversations')}>Conversations</Button>
              <Select value={slug} onChange={e => setSlug(e.target.value)} className="w-52">{hotels.map(h => <option key={h.slug} value={h.slug}>{h.name}</option>)}</Select>
              <Button variant="outline" size="sm" onClick={exportCsv} disabled={!((viewMode === 'lifecycles' ? lifecycles?.items : conversations?.items)?.length)}><Download className="w-3.5 h-3.5" /> CSV</Button>
              <Button variant="outline" size="sm" onClick={() => load()}><RefreshCw className="w-3.5 h-3.5" /></Button>
            </div>
          </div>

          <div className="flex gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input value={filters.search} onChange={e => handleSearch(e.target.value)} placeholder="Tìm trong session, câu hỏi, câu trả lời..." className="w-full h-9 pl-9 pr-4 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              {filters.search && <button onClick={() => setFilter('search', '')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>}
            </div>
            <Button variant={showFilters ? 'default' : 'outline'} size="md" onClick={() => setShowFilters(v => !v)}><Filter className="w-4 h-4" /> Lọc {activeFiltersCount > 0 && <span className="ml-1 bg-white text-indigo-600 text-xs px-1.5 py-0.5 rounded-full font-bold">{activeFiltersCount}</span>}</Button>
            {activeFiltersCount > 0 && <Button variant="ghost" size="md" onClick={clearFilters}><X className="w-4 h-4" /> Xóa lọc</Button>}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { setViewMode('conversations'); setFilter('ragHit', 'false'); }}
              className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-100"
            >
              Cần review: không có RAG
            </button>
            <button
              type="button"
              onClick={() => { setViewMode('conversations'); setFilter('hadError', 'true'); }}
              className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              Cần review: lỗi
            </button>
            <button
              type="button"
              onClick={() => setViewMode('lifecycles')}
              className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              Survey thấp: {(lifecycles?.items ?? []).filter(item => (item.survey?.score ?? 5) <= 2).length}
            </button>
          </div>

          {showFilters && viewMode === 'conversations' && (
            <div className="mt-4 grid grid-cols-5 gap-3 pt-4 border-t border-gray-100">
              <div className="space-y-1"><Label className="text-xs">Ngôn ngữ</Label><select value={filters.lang} onChange={e => setFilter('lang', e.target.value)} className="h-8 w-full rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500">{LANG_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
              <div className="space-y-1"><Label className="text-xs">Từ ngày</Label><input type="date" value={filters.from} onChange={e => setFilter('from', e.target.value)} className="h-8 w-full rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500" /></div>
              <div className="space-y-1"><Label className="text-xs">Đến ngày</Label><input type="date" value={filters.to} onChange={e => setFilter('to', e.target.value)} className="h-8 w-full rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500" /></div>
              <div className="space-y-1"><Label className="text-xs">RAG</Label><select value={filters.ragHit} onChange={e => setFilter('ragHit', e.target.value)} className="h-8 w-full rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"><option value="all">Tất cả</option><option value="true">✓ Có RAG hit</option><option value="false">✗ Không có</option></select></div>
              <div className="space-y-1"><Label className="text-xs">Trạng thái</Label><select value={filters.hadError} onChange={e => setFilter('hadError', e.target.value)} className="h-8 w-full rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"><option value="all">Tất cả</option><option value="false">✓ Thành công</option><option value="true">✗ Có lỗi</option></select></div>
            </div>
          )}
        </div>

        {loading ? <div className="flex justify-center py-20"><Spinner /></div> : viewMode === 'lifecycles' ? (
          <div className="flex-1 overflow-auto">
            {!lifecycles?.items.length ? <div className="py-20"><Empty message="Không tìm thấy lifecycle nào" /></div> : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10"><tr>{['Thời gian','Câu hỏi đầu tiên','Ngôn ngữ','Trạng thái','Turns','Survey','Điểm'].map(h => <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {lifecycles.items.map(item => (
                    <tr key={item.id} onClick={() => openLifecycle(item)} className={`cursor-pointer transition-colors ${selected?.id === item.id ? 'bg-indigo-50' : 'hover:bg-gray-50'}`}>
                      <td className="px-4 py-3 whitespace-nowrap"><div className="text-xs text-gray-900">{formatDate(item.lastActivityAt)}</div><div className="text-xs text-gray-400 font-mono mt-0.5 truncate max-w-[100px]">{item.sessionId.slice(0, 16)}...</div></td>
                      <td className="px-4 py-3 max-w-[320px]">{item.firstUserText ? <p className="text-sm text-gray-800 truncate" title={item.firstUserText}>{item.firstUserText}</p> : <span className="text-xs text-gray-400 italic">—</span>}</td>
                      <td className="px-4 py-3"><span className="text-xs text-gray-600 font-medium">{LANG_FLAGS[item.lang] ?? '🌐'} {item.lang?.toUpperCase()}</span></td>
                      <td className="px-4 py-3"><Badge variant={item.status === 'closed' ? 'gray' : item.status === 'idle' ? 'warning' : item.status === 'reopened' ? 'info' : 'success'}>{item.status}</Badge></td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-600">{item.turns}</td>
                      <td className="px-4 py-3"><Badge variant={item.survey?.score ? 'success' : 'gray'}>{item.survey?.label ?? item.surveyStatus ?? '—'}</Badge></td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-600">{item.survey?.score ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-auto">
            {!conversations?.items.length ? <div className="py-20"><Empty message="Không tìm thấy hội thoại nào" /></div> : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10"><tr>{['Thời gian','Loại','Ngôn ngữ','Câu hỏi','Câu trả lời','Trạng thái','Thời lượng','Thao tác'].map(h => <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-gray-50">
                  {conversations.items.map(conv => {
                    const event = getConversationEvent(conv);
                    const serviceLabel = getServiceLabel(conv);
                    return (
                      <tr key={conv.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 whitespace-nowrap"><div className="text-xs text-gray-900">{formatDate(conv.createdAt)}</div><div className="text-xs text-gray-400 font-mono mt-0.5 truncate max-w-[100px]">{conv.sessionId.slice(0, 16)}...</div></td>
                        <td className="px-4 py-3"><div className="flex flex-col gap-1"><Badge variant={event.variant} className="text-xs w-fit">{event.label}</Badge>{serviceLabel && <span className="text-[11px] text-gray-500 font-mono truncate max-w-[120px]" title={serviceLabel}>{serviceLabel}</span>}</div></td>
                        <td className="px-4 py-3"><span className="text-xs text-gray-600 font-medium">{LANG_FLAGS[conv.lang] ?? '🌐'} {conv.lang?.toUpperCase()}</span></td>
                        <td className="px-4 py-3 max-w-[200px]">{conv.userText ? <p className="text-sm text-gray-800 truncate">{conv.userText}</p> : <span className="text-xs text-gray-400 italic">—</span>}</td>
                        <td className="px-4 py-3 max-w-[220px]">{conv.botText ? <p className="text-sm text-gray-700 truncate">{conv.botText}</p> : <span className="text-xs text-gray-400 italic">—</span>}</td>
                        <td className="px-4 py-3"><div className="flex flex-col gap-1">{conv.hadError ? <Badge variant="danger" className="text-xs w-fit">❌ Lỗi</Badge> : <Badge variant="success" className="text-xs w-fit">✓ OK</Badge>}{conv.ragHit && <Badge variant="info" className="text-xs w-fit">📚 RAG×{conv.ragChunks}</Badge>}</div></td>
                        <td className="px-4 py-3 font-mono text-xs text-gray-600">{formatDuration(conv.totalDurationMs)}</td>
                        <td className="px-4 py-3">
                          <Button variant="outline" size="sm" onClick={() => openRagDraft(conv)} disabled={!conv.userText}>
                            <Plus className="w-3.5 h-3.5" /> RAG
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {((viewMode === 'lifecycles' ? lifecycles : conversations)?.pages ?? 0) > 1 && (
          <div className="flex items-center justify-between px-8 py-4 border-t border-gray-200 bg-white shrink-0">
            <p className="text-sm text-gray-500">Hiển thị {(page - 1) * limit + 1}–{Math.min(page * limit, (viewMode === 'lifecycles' ? lifecycles?.total : conversations?.total) ?? 0)} / {((viewMode === 'lifecycles' ? lifecycles?.total : conversations?.total) ?? 0).toLocaleString('vi-VN')}</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft className="w-4 h-4" /></Button>
              <div className="flex gap-1">{Array.from({ length: Math.min(5, (viewMode === 'lifecycles' ? lifecycles?.pages : conversations?.pages) ?? 1) }, (_, i) => { const pages = (viewMode === 'lifecycles' ? lifecycles?.pages : conversations?.pages) ?? 1; let p: number; if (pages <= 5) p = i + 1; else if (page <= 3) p = i + 1; else if (page >= pages - 2) p = pages - 4 + i; else p = page - 2 + i; return <button key={p} onClick={() => setPage(p)} className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors ${p === page ? 'bg-indigo-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{p}</button>; })}</div>
              <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min((viewMode === 'lifecycles' ? lifecycles?.pages : conversations?.pages) ?? 1, p + 1))} disabled={page === ((viewMode === 'lifecycles' ? lifecycles?.pages : conversations?.pages) ?? 1)}><ChevronRight className="w-4 h-4" /></Button>
            </div>
          </div>
        )}
      </div>

      {selected && (
        <div className="w-96 flex flex-col overflow-hidden bg-white shrink-0">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 shrink-0">
            <h3 className="font-semibold text-gray-900 text-sm">Chi tiết lifecycle</h3>
            <button onClick={() => setSelected(null)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[{ label: 'Thời gian', value: formatDate(selected.lastActivityAt) }, { label: 'Ngôn ngữ', value: `${LANG_FLAGS[selected.lang] ?? ''} ${selected.lang?.toUpperCase()}` }, { label: 'Trạng thái', value: selected.status }, { label: 'Turns', value: String(selected.turns) }].map(({ label, value }) => (<div key={label} className="bg-gray-50 rounded-lg p-2.5"><p className="text-xs text-gray-500">{label}</p><p className="text-sm font-medium text-gray-900 mt-0.5">{value}</p></div>))}
            </div>
            <Card><CardHeader className="py-2.5"><CardTitle className="text-xs">Survey</CardTitle></CardHeader><CardContent className="py-2 space-y-2">{selected.survey ? (<><div className="flex items-center gap-2"><Star className="w-4 h-4 text-yellow-500" /><span className="font-semibold text-gray-900">{selected.survey.score}/5</span><Badge variant="success">{selected.survey.label ?? 'Đã gửi'}</Badge></div><p className="text-xs text-gray-500">{selected.survey.comment ?? 'Không có comment'}</p></>) : <p className="text-xs text-gray-500">Chưa có survey.</p>}</CardContent></Card>
            <div>
              <p className="text-xs text-gray-500 mb-1">Session ID</p>
              <code className="text-xs bg-gray-100 px-2 py-1 rounded text-gray-700 flex-1 truncate block">{selected.sessionId}</code>
            </div>
            <Card>
              <CardHeader className="py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xs">Replay lifecycle</CardTitle>
                  <Button size="sm" variant="outline" onClick={runReplayTest} loading={replayLoading}>
                    <RefreshCw className="w-3.5 h-3.5" /> Dry-run
                  </Button>
                </div>
              </CardHeader>
              {replayResult && (
                <CardContent className="py-2 space-y-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="info">{replayResult.turns} turns</Badge>
                    <Badge variant={replayResult.results.some(item => item.changed) ? 'warning' : 'success'}>
                      {replayResult.results.filter(item => item.changed).length} thay đổi
                    </Badge>
                  </div>
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {replayResult.results.map(item => (
                      <div key={item.conversationId} className="rounded-xl border border-gray-200 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="font-semibold text-gray-900">Turn #{item.index + 1}</span>
                          <Badge variant={item.changed ? 'warning' : 'success'}>{item.changed ? 'Có đổi' : 'Không đổi'}</Badge>
                        </div>
                        <p className="font-medium text-indigo-800">Q: {item.userText}</p>
                        <div className="mt-2 space-y-1">
                          <p className="text-gray-500">Cũ:</p>
                          <p className="rounded-lg bg-gray-50 p-2 text-gray-700 whitespace-pre-wrap">{item.oldBotText || '—'}</p>
                          <p className="text-gray-500">Dry-run mới:</p>
                          <p className="rounded-lg bg-emerald-50 p-2 text-gray-800 whitespace-pre-wrap">{item.newBotText || '—'}</p>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          <Badge variant={item.newMeta?.usedRag ? 'info' : 'gray'}>RAG×{item.newMeta?.ragChunks ?? 0}</Badge>
                          <Badge variant="gray">{item.newMeta?.llmProvider ?? 'llm'}</Badge>
                          <Badge variant="gray">{item.durationMs}ms</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
            <Card><CardHeader className="py-2.5"><CardTitle className="text-xs">Messages trong lifecycle</CardTitle></CardHeader><CardContent className="py-2 space-y-3">{selectedConversations.map(conv => {
              const event = getConversationEvent(conv);
              const serviceLabel = getServiceLabel(conv);
              const payloadRows = getPayloadRows(conv);
              return (
                <div key={conv.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge variant={event.variant} className="shrink-0">{event.label}</Badge>
                      {serviceLabel && <span className="font-mono truncate" title={serviceLabel}>{serviceLabel}</span>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openRagDraft(conv)}
                        disabled={!conv.userText}
                        className="rounded bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700 disabled:opacity-40"
                      >
                        + RAG
                      </button>
                      <span>{formatDate(conv.createdAt)}</span>
                    </div>
                  </div>
                  <div className="text-xs bg-indigo-50 text-indigo-900 rounded-xl px-3 py-2">{conv.userText ?? '—'}</div>
                  <div className="text-xs bg-gray-50 text-gray-800 rounded-xl px-3 py-2">{conv.botText ?? '—'}</div>
                  {payloadRows.length > 0 && (
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 mb-1">Thông tin form</p>
                      <div className="space-y-1">
                        {payloadRows.map(([key, value]) => (
                          <div key={key} className="grid grid-cols-[96px_1fr] gap-2 text-xs">
                            <span className="font-mono text-emerald-800 truncate" title={key}>{key}</span>
                            <span className="text-gray-700 break-words">{formatPayloadValue(value)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}</CardContent></Card>
          </div>
        </div>
      )}

      {ragDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-gray-900">Tạo RAG từ hội thoại</h3>
                <p className="text-xs text-gray-500">Chỉnh lại câu trả lời chuẩn trước khi lưu vào knowledge.</p>
              </div>
              <button onClick={() => setRagDraft(null)} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Ngôn ngữ</Label>
                  <select value={ragDraft.lang} onChange={e => setRagDraft(d => d ? { ...d, lang: e.target.value } : d)} className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm">
                    {LANG_OPTIONS.filter(item => item.value).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Category</Label>
                  <select value={ragDraft.category} onChange={e => setRagDraft(d => d ? { ...d, category: e.target.value } : d)} className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm">
                    {RAG_CATEGORIES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Tên tài liệu</Label>
                <Input value={ragDraft.filename} onChange={e => setRagDraft(d => d ? { ...d, filename: e.target.value } : d)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Câu hỏi / tiêu đề</Label>
                <Input value={ragDraft.title} onChange={e => setRagDraft(d => d ? { ...d, title: e.target.value } : d)} />
              </div>
              <div className="rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
                <p className="font-medium text-gray-700">Bot đã trả lời trước đó:</p>
                <p className="mt-1 whitespace-pre-wrap">{ragDraft.conversation.botText || '—'}</p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Câu trả lời chuẩn để lưu vào RAG</Label>
                <textarea
                  value={ragDraft.answer}
                  onChange={e => setRagDraft(d => d ? { ...d, answer: e.target.value } : d)}
                  rows={8}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="Nhập câu trả lời đúng, rõ ràng, khách sạn muốn bot dùng về sau..."
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-4">
              <Button variant="outline" onClick={() => setRagDraft(null)}>Hủy</Button>
              <Button onClick={saveRagDraft} loading={savingRag}>
                <Plus className="w-4 h-4" /> Lưu RAG
              </Button>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
