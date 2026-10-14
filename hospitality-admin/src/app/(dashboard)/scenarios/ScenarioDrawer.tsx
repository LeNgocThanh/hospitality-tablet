'use client';
import { useState, useEffect } from 'react';
import { scenarioApi, webhookApi } from '@/api/client';
import type { Scenario, ScenarioTrigger, ScenarioAction, CtaItem, Webhook } from '@/types';
import { Button, Input, Label, Badge } from '@/components/ui';
import { X, Plus, Trash2, GripVertical, ChevronDown, ChevronUp } from 'lucide-react';

interface Props {
  slug:      string;
  scenario?: Scenario;
  onSaved:   () => void;
  onClose:   () => void;
}

// ─── Defaults ─────────────────────────────────────────────────────────────────

const DEFAULT_FORM = {
  name:        '',
  description: '',
  priority:    100,
  triggerMode: 'any' as 'any' | 'all',
  stopOnMatch: false,
  isActive:    true,
  langs:       [] as string[],
  timeRange:   null as { start: string; end: string; timezone: string } | null,
  triggers:    [] as ScenarioTrigger[],
  actions:     [] as ScenarioAction[],
};

const LANG_OPTIONS = ['vi', 'en', 'zh', 'ja', 'ko'];
const CATEGORIES   = ['menu', 'policy', 'faq', 'room', 'service', 'general'];
const ACTION_TYPES = [
  { value: 'rag_search',      label: '🔍 RAG Search',       desc: 'Tìm kiếm trong knowledge base' },
  { value: 'llm_generate',    label: '🧠 LLM Generate',     desc: 'Gọi LLM với custom prompt' },
  { value: 'inject_template', label: '📝 Inject Template',  desc: 'Chèn text/link vào response' },
  { value: 'append_cta',      label: '🔗 Append CTA',       desc: 'Thêm nút CTA (video, booking...)' },
  { value: 'set_variable',    label: '⚙️ Set Variable',     desc: 'Đặt biến dùng trong template' },
  { value: 'webhook_call',    label: '🌐 Webhook Call',     desc: 'Gọi API ngoài' },
  { value: 'open_service_form', label: '🧩 Open Service Form', desc: 'Mở form dịch vụ động theo service registry' },
];

// ─── Component ────────────────────────────────────────────────────────────────

export function ScenarioDrawer({ slug, scenario, onSaved, onClose }: Props) {
  const [form,    setForm]    = useState({ ...DEFAULT_FORM });
  const [saving,  setSaving]  = useState(false);
  const [error,   setError]   = useState('');
  const [section, setSection] = useState<'basic' | 'triggers' | 'actions'>('basic');
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);

  useEffect(() => {
    if (scenario) {
      setForm({
        name:        scenario.name,
        description: scenario.description ?? '',
        priority:    scenario.priority,
        triggerMode: scenario.triggerMode,
        stopOnMatch: scenario.stopOnMatch,
        isActive:    scenario.isActive,
        langs:       scenario.langs ?? [],
        timeRange:   scenario.timeRange ?? null,
        triggers:    scenario.triggers ?? [],
        actions:     scenario.actions  ?? [],
      });
    }
  }, [scenario]);

  useEffect(() => {
    if (!slug) return;
    webhookApi.list(slug)
      .then(res => setWebhooks(res.data))
      .catch(() => setWebhooks([]));
  }, [slug]);

  async function save() {
    if (!form.name.trim()) { setError('Tên kịch bản không được trống'); return; }
    if (form.triggers.length === 0) { setError('Cần ít nhất 1 trigger'); return; }
    if (form.actions.length === 0)  { setError('Cần ít nhất 1 action'); return; }
    setError(''); setSaving(true);
    try {
      if (scenario?.id) {
        await scenarioApi.update(slug, scenario.id, form);
      } else {
        await scenarioApi.create(slug, form);
      }
      onSaved();
    } catch (e: any) {
      setError(e.response?.data?.message ?? 'Lỗi lưu kịch bản');
    } finally { setSaving(false); }
  }

  // ─── Trigger helpers ────────────────────────────────────────────────────────

  function addTrigger(type: ScenarioTrigger['type']) {
    const defaults: Record<string, any> = {
      keyword:      { type, keywords: [], langs: [], matchAll: false },
      llm_intent:   { type, intentNames: [] },
      rag_category: { type, categories: [] },
      always:       { type },
    };
    setForm(f => ({ ...f, triggers: [...f.triggers, defaults[type]] }));
  }

  function updateTrigger(i: number, patch: Partial<ScenarioTrigger>) {
    setForm(f => {
      const triggers = [...f.triggers];
      triggers[i]    = { ...triggers[i], ...patch } as ScenarioTrigger;
      return { ...f, triggers };
    });
  }

  function removeTrigger(i: number) {
    setForm(f => ({ ...f, triggers: f.triggers.filter((_, idx) => idx !== i) }));
  }

  // ─── Action helpers ─────────────────────────────────────────────────────────

  function addAction(type: ScenarioAction['type']) {
    const defaults: Record<string, any> = {
      rag_search:      { type, categories: [], topK: 4 },
      llm_generate:    { type, systemPrompt: '', temperature: 0.7, maxTokens: 512 },
      inject_template: { type, position: 'after_response', templates: { vi: '', en: '' } },
      append_cta:      { type, ctas: [] },
      set_variable:    { type, variables: {} },
      webhook_call:    { type, url: '', method: 'POST' },
      open_service_form: { type, serviceKey: '' },
    };
    setForm(f => ({ ...f, actions: [...f.actions, defaults[type]] }));
  }

  function updateAction(i: number, patch: Partial<ScenarioAction>) {
    setForm(f => {
      const actions = [...f.actions];
      actions[i]    = { ...actions[i], ...patch } as ScenarioAction;
      return { ...f, actions };
    });
  }

  function removeAction(i: number) {
    setForm(f => ({ ...f, actions: f.actions.filter((_, idx) => idx !== i) }));
  }

  function moveAction(i: number, dir: 'up' | 'down') {
    setForm(f => {
      const a = [...f.actions];
      const j = dir === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= a.length) return f;
      [a[i], a[j]] = [a[j], a[i]];
      return { ...f, actions: a };
    });
  }

  // ─── Render ─────────────────────────────────────────────────────────────────

  const TAB = (id: typeof section, label: string, count?: number) => (
    <button onClick={() => setSection(id)}
      className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
        section === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
      }`}>
      {label}
      {count !== undefined && (
        <span className={`text-xs px-1.5 py-0.5 rounded-full ${section === id ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-200 text-gray-500'}`}>
          {count}
        </span>
      )}
    </button>
  );

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 bg-black/40 z-40" onClick={onClose} />

      {/* Drawer */}
      <div className="fixed inset-y-0 right-0 w-[680px] bg-white z-50 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {scenario ? 'Chỉnh sửa kịch bản' : 'Tạo kịch bản mới'}
            </h2>
            <p className="text-sm text-gray-500">{form.name || 'Chưa đặt tên'}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-4 py-3 bg-gray-50 border-b border-gray-200 shrink-0">
          {TAB('basic',    'Cơ bản')}
          {TAB('triggers', 'Triggers', form.triggers.length)}
          {TAB('actions',  'Actions',  form.actions.length)}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">

          {/* ── BASIC ── */}
          {section === 'basic' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 space-y-1.5">
                  <Label>Tên kịch bản *</Label>
                  <Input value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="VD: Du lịch & Tour" />
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label>Mô tả</Label>
                  <Input value={form.description}
                    onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                    placeholder="Mô tả ngắn về mục đích kịch bản" />
                </div>
                <div className="space-y-1.5">
                  <Label>Độ ưu tiên</Label>
                  <Input type="number" value={form.priority}
                    onChange={e => setForm(f => ({ ...f, priority: Number(e.target.value) }))} />
                  <p className="text-xs text-gray-400">Số nhỏ hơn = ưu tiên cao hơn (1 = cao nhất)</p>
                </div>
                <div className="space-y-1.5">
                  <Label>Trigger mode</Label>
                  <select value={form.triggerMode}
                    onChange={e => setForm(f => ({ ...f, triggerMode: e.target.value as any }))}
                    className="flex h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    <option value="any">any — 1 trigger match là đủ</option>
                    <option value="all">all — tất cả triggers phải match</option>
                  </select>
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                {[
                  { key: 'isActive',    label: 'Kịch bản đang bật',         desc: 'Tắt để tạm ngừng mà không xóa' },
                  { key: 'stopOnMatch', label: 'Dừng sau khi match (Stop on match)', desc: 'Không chạy kịch bản ưu tiên thấp hơn' },
                ].map(({ key, label, desc }) => (
                  <div key={key} className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-sm font-medium text-gray-900">{label}</p>
                      <p className="text-xs text-gray-400">{desc}</p>
                    </div>
                    <button type="button"
                      onClick={() => setForm(f => ({ ...f, [key]: !f[key as keyof typeof f] }))}
                      className={`relative w-10 h-5 rounded-full transition-colors ${
                        form[key as keyof typeof form] ? 'bg-indigo-600' : 'bg-gray-200'
                      }`}>
                      <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                        form[key as keyof typeof form] ? 'translate-x-5' : 'translate-x-0.5'
                      }`} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Languages */}
              <div className="space-y-2 pt-2 border-t border-gray-100">
                <Label>Giới hạn ngôn ngữ <span className="text-gray-400 font-normal">(để trống = tất cả)</span></Label>
                <div className="flex gap-2 flex-wrap">
                  {LANG_OPTIONS.map(lang => (
                    <button key={lang} type="button"
                      onClick={() => setForm(f => ({
                        ...f,
                        langs: f.langs.includes(lang) ? f.langs.filter(l => l !== lang) : [...f.langs, lang],
                      }))}
                      className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                        form.langs.includes(lang)
                          ? 'bg-indigo-600 text-white'
                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                      }`}>
                      {lang.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Time range */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-900">Giới hạn khung giờ</p>
                    <p className="text-xs text-gray-400">Kịch bản chỉ hoạt động trong giờ nhất định</p>
                  </div>
                  <button type="button"
                    onClick={() => setForm(f => ({
                      ...f,
                      timeRange: f.timeRange ? null : { start: '08:00', end: '22:00', timezone: 'Asia/Ho_Chi_Minh' },
                    }))}
                    className={`relative w-10 h-5 rounded-full transition-colors ${form.timeRange ? 'bg-indigo-600' : 'bg-gray-200'}`}>
                    <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${form.timeRange ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                </div>
                {form.timeRange && (
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { key: 'start', label: 'Từ' },
                      { key: 'end',   label: 'Đến' },
                    ].map(({ key, label }) => (
                      <div key={key} className="space-y-1">
                        <Label>{label}</Label>
                        <Input type="time" value={form.timeRange![key as 'start' | 'end']}
                          onChange={e => setForm(f => ({
                            ...f, timeRange: { ...f.timeRange!, [key]: e.target.value },
                          }))} />
                      </div>
                    ))}
                    <div className="space-y-1">
                      <Label>Timezone</Label>
                      <select value={form.timeRange.timezone}
                        onChange={e => setForm(f => ({ ...f, timeRange: { ...f.timeRange!, timezone: e.target.value } }))}
                        className="h-9 w-full rounded-lg border border-gray-300 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                        <option value="Asia/Ho_Chi_Minh">Asia/Ho_Chi_Minh</option>
                        <option value="Asia/Bangkok">Asia/Bangkok</option>
                        <option value="Asia/Singapore">Asia/Singapore</option>
                        <option value="UTC">UTC</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── TRIGGERS ── */}
          {section === 'triggers' && (
            <div className="space-y-4">
              <div className="flex gap-2 flex-wrap">
                {[
                  { type: 'keyword',      label: '🔑 Keyword' },
                  { type: 'llm_intent',   label: '🧠 LLM Intent' },
                  { type: 'rag_category', label: '📂 RAG Category' },
                  { type: 'always',       label: '⚡ Always' },
                ].map(({ type, label }) => (
                  <Button key={type} variant="outline" size="sm"
                    onClick={() => addTrigger(type as any)}>
                    <Plus className="w-3.5 h-3.5" /> {label}
                  </Button>
                ))}
              </div>

              {form.triggers.length === 0 && (
                <div className="text-center py-8 text-gray-400 text-sm border-2 border-dashed border-gray-200 rounded-xl">
                  Thêm ít nhất 1 trigger bên trên
                </div>
              )}

              {form.triggers.map((t, i) => (
                <div key={i} className="border border-gray-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <Badge variant={
                      t.type === 'keyword' ? 'info' :
                      t.type === 'llm_intent' ? 'warning' :
                      t.type === 'rag_category' ? 'success' : 'gray'
                    }>
                      {t.type === 'keyword'      && '🔑 Keyword'}
                      {t.type === 'llm_intent'   && '🧠 LLM Intent'}
                      {t.type === 'rag_category' && '📂 RAG Category'}
                      {t.type === 'always'       && '⚡ Always'}
                    </Badge>
                    <button onClick={() => removeTrigger(i)}
                      className="text-red-400 hover:text-red-600 p-1">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {t.type === 'keyword' && (
                    <div className="space-y-2">
                      <TagInput
                        label="Từ khoá (nhấn Enter để thêm)"
                        values={(t as any).keywords ?? []}
                        onChange={v => updateTrigger(i, { keywords: v } as any)}
                        placeholder="VD: du lịch, tour, travel"
                      />
                      <div className="flex items-center gap-4">
                        <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                          <input type="checkbox" checked={(t as any).matchAll ?? false}
                            onChange={e => updateTrigger(i, { matchAll: e.target.checked } as any)}
                            className="rounded border-gray-300 text-indigo-600" />
                          Phải có tất cả từ khoá (AND)
                        </label>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Giới hạn ngôn ngữ (để trống = tất cả)</Label>
                        <div className="flex gap-1.5 flex-wrap">
                          {LANG_OPTIONS.map(lang => (
                            <button key={lang} type="button"
                              onClick={() => {
                                const cur = (t as any).langs ?? [];
                                updateTrigger(i, {
                                  langs: cur.includes(lang) ? cur.filter((l: string) => l !== lang) : [...cur, lang],
                                } as any);
                              }}
                              className={`px-2 py-1 rounded text-xs font-medium transition-colors ${
                                ((t as any).langs ?? []).includes(lang)
                                  ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                              }`}>
                              {lang}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {t.type === 'llm_intent' && (
                    <TagInput
                      label="Intent names (nhấn Enter để thêm)"
                      values={(t as any).intentNames ?? []}
                      onChange={v => updateTrigger(i, { intentNames: v } as any)}
                      placeholder="VD: travel_inquiry, tour_booking"
                    />
                  )}

                  {t.type === 'llm_intent' && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Min confidence</Label>
                      <Input
                        type="number"
                        min="0"
                        max="1"
                        step="0.01"
                        value={(t as any).minConfidence ?? ''}
                        onChange={e => {
                          const raw = e.target.value;
                          updateTrigger(i, {
                            minConfidence: raw === '' ? undefined : Math.min(Math.max(Number(raw), 0), 1),
                          } as any);
                        }}
                        placeholder="0.72"
                      />
                    </div>
                  )}

                  {t.type === 'rag_category' && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Categories</Label>
                      <div className="flex gap-2 flex-wrap">
                        {CATEGORIES.map(cat => (
                          <button key={cat} type="button"
                            onClick={() => {
                              const cur = (t as any).categories ?? [];
                              updateTrigger(i, {
                                categories: cur.includes(cat) ? cur.filter((c: string) => c !== cat) : [...cur, cat],
                              } as any);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                              ((t as any).categories ?? []).includes(cat)
                                ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}>
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {t.type === 'always' && (
                    <p className="text-sm text-gray-500">Kịch bản này luôn được kích hoạt cho mọi câu hỏi.</p>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* ── ACTIONS ── */}
          {section === 'actions' && (
            <div className="space-y-4">
              <div className="flex gap-2 flex-wrap">
                {ACTION_TYPES.map(({ value, label }) => (
                  <Button key={value} variant="outline" size="sm"
                    onClick={() => addAction(value as any)}>
                    <Plus className="w-3.5 h-3.5" /> {label}
                  </Button>
                ))}
              </div>

              {form.actions.length === 0 && (
                <div className="text-center py-8 text-gray-400 text-sm border-2 border-dashed border-gray-200 rounded-xl">
                  Thêm ít nhất 1 action bên trên
                </div>
              )}

              {form.actions.map((a, i) => (
                <ActionEditor
                  key={i}
                  index={i}
                  total={form.actions.length}
                  action={a}
                  webhooks={webhooks}
                  onChange={patch => updateAction(i, patch)}
                  onRemove={() => removeAction(i)}
                  onMove={dir => moveAction(i, dir)}
                />
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 flex items-center justify-between shrink-0 bg-gray-50">
          {error && <p className="text-sm text-red-500">{error}</p>}
          {!error && <p className="text-xs text-gray-400">
            {form.triggers.length} triggers · {form.actions.length} actions
          </p>}
          <div className="flex gap-2 ml-auto">
            <Button variant="outline" onClick={onClose}>Huỷ</Button>
            <Button onClick={save} loading={saving}>
              {scenario ? 'Lưu thay đổi' : 'Tạo kịch bản'}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

// ─── TagInput ─────────────────────────────────────────────────────────────────

function TagInput({ label, values, onChange, placeholder }: {
  label: string; values: string[]; onChange: (v: string[]) => void; placeholder?: string;
}) {
  const [input, setInput] = useState('');
  function add() {
    const v = input.trim();
    if (v && !values.includes(v)) onChange([...values, v]);
    setInput('');
  }
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex flex-wrap gap-1.5 mb-1.5">
        {values.map(v => (
          <span key={v} className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-100 text-indigo-700 text-xs rounded-full">
            {v}
            <button onClick={() => onChange(values.filter(x => x !== v))} className="opacity-60 hover:opacity-100">×</button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={input} onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          placeholder={placeholder} className="flex-1 h-8 text-xs" />
        <Button variant="outline" size="sm" onClick={add} type="button">Thêm</Button>
      </div>
    </div>
  );
}

// ─── ActionEditor ─────────────────────────────────────────────────────────────

function ActionEditor({ index, total, action, webhooks, onChange, onRemove, onMove }: {
  index:    number;
  total:    number;
  action:   ScenarioAction;
  webhooks: Webhook[];
  onChange: (patch: Partial<ScenarioAction>) => void;
  onRemove: () => void;
  onMove:   (dir: 'up' | 'down') => void;
}) {
  const [open, setOpen] = useState(true);
  const LABEL: Record<string, string> = {
    rag_search: '🔍 RAG Search', llm_generate: '🧠 LLM Generate',
    inject_template: '📝 Inject Template', append_cta: '🔗 Append CTA',
    set_variable: '⚙️ Set Variable', webhook_call: '🌐 Webhook Call',
    open_service_form: '🧩 Open Service Form',
  };

  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-3 bg-gray-50">
        <div className="flex flex-col gap-0.5">
          <button onClick={() => onMove('up')} disabled={index === 0}
            className="text-gray-400 hover:text-gray-600 disabled:opacity-20">
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => onMove('down')} disabled={index === total - 1}
            className="text-gray-400 hover:text-gray-600 disabled:opacity-20">
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
        <span className="text-xs font-mono text-gray-400 bg-gray-200 px-1.5 py-0.5 rounded">{index + 1}</span>
        <span className="text-sm font-medium text-gray-900 flex-1">{LABEL[action.type]}</span>
        <button onClick={() => setOpen(o => !o)} className="text-gray-400 hover:text-gray-600">
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        <button onClick={onRemove} className="text-red-400 hover:text-red-600 p-1">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body */}
      {open && (
        <div className="p-4 space-y-3 border-t border-gray-100">

          {action.type === 'rag_search' && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Giới hạn categories (để trống = tất cả)</Label>
                <div className="flex gap-2 flex-wrap">
                  {CATEGORIES.map(cat => (
                    <button key={cat} type="button"
                      onClick={() => {
                        const cur = (action as any).categories ?? [];
                        onChange({ categories: cur.includes(cat) ? cur.filter((c: string) => c !== cat) : [...cur, cat] } as any);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                        ((action as any).categories ?? []).includes(cat)
                          ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600'
                      }`}>
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Top K (số chunks)</Label>
                <Input type="number" min={1} max={10} value={(action as any).topK ?? 4}
                  onChange={e => onChange({ topK: Number(e.target.value) } as any)}
                  className="w-24 h-8 text-xs" />
              </div>
            </>
          )}

          {action.type === 'llm_generate' && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">System prompt tùy chỉnh <span className="text-gray-400">(để trống = dùng default)</span></Label>
                <textarea value={(action as any).systemPrompt ?? ''}
                  onChange={e => onChange({ systemPrompt: e.target.value } as any)}
                  rows={4} placeholder="VD: You are a travel consultant. Respond in {{lang}}."
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-mono" />
                <p className="text-xs text-gray-400">Biến: <code>{'{{lang}}'}</code> <code>{'{{hotel_id}}'}</code> <code>{'{{user_text}}'}</code></p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Temperature (0–1)</Label>
                  <Input type="number" min={0} max={1} step={0.1}
                    value={(action as any).temperature ?? 0.7}
                    onChange={e => onChange({ temperature: Number(e.target.value) } as any)}
                    className="h-8 text-xs" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Max tokens</Label>
                  <Input type="number" min={100} max={2000} step={100}
                    value={(action as any).maxTokens ?? 512}
                    onChange={e => onChange({ maxTokens: Number(e.target.value) } as any)}
                    className="h-8 text-xs" />
                </div>
              </div>
            </>
          )}

          {action.type === 'inject_template' && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Vị trí chèn</Label>
                <select value={(action as any).position ?? 'after_response'}
                  onChange={e => onChange({ position: e.target.value as any })}
                  className="h-9 w-full rounded-lg border border-gray-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option value="after_response">Sau response (thêm vào cuối)</option>
                  <option value="before_response">Trước response (thêm vào đầu)</option>
                  <option value="replace_response">Thay thế hoàn toàn response</option>
                </select>
              </div>
              <div className="space-y-3">
                {['vi', 'en', 'zh', 'ja', 'ko'].map(lang => (
                  <div key={lang} className="space-y-1">
                    <Label className="text-xs">{lang.toUpperCase()} template</Label>
                    <textarea
                      value={(action as any).templates?.[lang] ?? ''}
                      onChange={e => onChange({
                        templates: { ...((action as any).templates ?? {}), [lang]: e.target.value },
                      } as any)}
                      rows={2}
                      placeholder={lang === 'vi' ? '🎬 Xem video: {{cta_url}}' : 'Template for ' + lang}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-mono"
                    />
                  </div>
                ))}
                <p className="text-xs text-gray-400">
                  Biến: <code>{'{{bot_text}}'}</code> <code>{'{{user_text}}'}</code> <code>{'{{lang}}'}</code> + các biến set_variable
                </p>
              </div>
            </>
          )}

          {action.type === 'append_cta' && (
            <CtaEditor
              ctas={(action as any).ctas ?? []}
              onChange={ctas => onChange({ ctas } as any)}
            />
          )}

          {action.type === 'set_variable' && (
            <KeyValueEditor
              label="Variables (key → value)"
              data={(action as any).variables ?? {}}
              onChange={variables => onChange({ variables } as any)}
            />
          )}

          {action.type === 'webhook_call' && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Webhook đã cấu hình</Label>
                <select
                  value={(action as any).webhookId ?? ''}
                  onChange={e => onChange({ webhookId: e.target.value || undefined } as any)}
                  className="h-9 w-full rounded-lg border border-gray-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Không chọn — nhập URL thủ công</option>
                  {webhooks.map(webhook => (
                    <option key={webhook.id} value={webhook.id}>
                      {webhook.url} {webhook.isActive ? '' : '(đang tắt)'}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-gray-500">
                  Nên chọn webhook từ registry để tránh nhập sai URL. URL bên dưới chỉ dùng khi không chọn webhook.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">URL fallback</Label>
                <Input value={(action as any).url ?? ''}
                  onChange={e => onChange({ url: e.target.value } as any)}
                  placeholder="https://your-server.com/callback" className="text-xs" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Method</Label>
                <select value={(action as any).method ?? 'POST'}
                  onChange={e => onChange({ method: e.target.value as any })}
                  className="h-9 w-40 rounded-lg border border-gray-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option>POST</option>
                  <option>GET</option>
                </select>
              </div>
            </>
          )}

          {action.type === 'open_service_form' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Service key</Label>
                <Input
                  value={(action as any).serviceKey ?? ''}
                  onChange={e => onChange({ serviceKey: e.target.value } as any)}
                  placeholder="spa, airport_pickup..."
                  className="text-xs"
                />
              </div>
              <p className="text-xs text-gray-500">Action này sẽ tạo CTA <code className="font-mono">service://&lt;serviceKey&gt;</code> để tablet mở form động.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── CtaEditor ────────────────────────────────────────────────────────────────

function CtaEditor({ ctas, onChange }: { ctas: CtaItem[]; onChange: (v: CtaItem[]) => void }) {
  function addCta() {
    onChange([...ctas, { type: 'link', icon: '🔗', label: { vi: '', en: '' }, url: '' }]);
  }
  function updateCta(i: number, patch: Partial<CtaItem>) {
    const next = [...ctas];
    next[i] = { ...next[i], ...patch };
    onChange(next);
  }
  function removeCta(i: number) { onChange(ctas.filter((_, idx) => idx !== i)); }

  return (
    <div className="space-y-3">
      {ctas.map((cta, i) => (
        <div key={i} className="bg-gray-50 rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-600">CTA #{i + 1}</span>
            <button onClick={() => removeCta(i)} className="text-red-400 hover:text-red-600">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Type</Label>
              <select value={cta.type}
                onChange={e => updateCta(i, { type: e.target.value as any })}
                className="h-8 w-full rounded-lg border border-gray-300 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500">
                {['video','link','booking','phone','map'].map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Icon (emoji)</Label>
              <Input value={cta.icon ?? ''} onChange={e => updateCta(i, { icon: e.target.value })}
                placeholder="🎬" className="h-8 text-xs" />
            </div>
            <div className="space-y-1 col-span-1">
              <Label className="text-xs">URL</Label>
              <Input value={cta.url} onChange={e => updateCta(i, { url: e.target.value })}
                placeholder="https://..." className="h-8 text-xs" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {['vi','en'].map(lang => (
              <div key={lang} className="space-y-1">
                <Label className="text-xs">Label {lang.toUpperCase()}</Label>
                <Input value={cta.label?.[lang] ?? ''}
                  onChange={e => updateCta(i, { label: { ...cta.label, [lang]: e.target.value } })}
                  placeholder={lang === 'vi' ? 'Xem video' : 'Watch video'}
                  className="h-8 text-xs" />
              </div>
            ))}
          </div>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={addCta} type="button">
        <Plus className="w-3.5 h-3.5" /> Thêm CTA
      </Button>
    </div>
  );
}

// ─── KeyValueEditor ───────────────────────────────────────────────────────────

function KeyValueEditor({ label, data, onChange }: {
  label:    string;
  data:     Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const entries = Object.entries(data);
  function update(oldKey: string, key: string, value: string) {
    const next = { ...data };
    if (oldKey !== key) delete next[oldKey];
    next[key] = value;
    onChange(next);
  }
  function remove(key: string) {
    const next = { ...data };
    delete next[key];
    onChange(next);
  }
  function add() { onChange({ ...data, '': '' }); }

  return (
    <div className="space-y-2">
      <Label className="text-xs">{label}</Label>
      {entries.map(([k, v], i) => (
        <div key={i} className="flex gap-2 items-center">
          <Input value={k}
            onChange={e => update(k, e.target.value, v)}
            placeholder="key" className="h-8 text-xs flex-1 font-mono" />
          <span className="text-gray-400 text-sm">→</span>
          <Input value={v}
            onChange={e => update(k, k, e.target.value)}
            placeholder="value / {{variable}}" className="h-8 text-xs flex-1 font-mono" />
          <button onClick={() => remove(k)} className="text-red-400 hover:text-red-600 p-1 shrink-0">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={add} type="button">
        <Plus className="w-3.5 h-3.5" /> Thêm biến
      </Button>
      <p className="text-xs text-gray-400">Dùng trong template: <code>{'{{key}}'}</code></p>
    </div>
  );
}
