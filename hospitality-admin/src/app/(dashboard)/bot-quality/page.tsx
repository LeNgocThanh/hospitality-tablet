'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, PauseCircle, Play, Plus, RefreshCw, SkipForward, StepForward, Trash2 } from 'lucide-react';
import { botQualityApi, hotelApi, type BotTestCase } from '@/api/client';
import type { Hotel } from '@/types';
import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Toast,
} from '@/components/ui';

const EMPTY_FORM = {
  name: '',
  lang: 'vi',
  question: '',
  expectedSource: '',
  expectedKeywordsText: '',
};

function statusVariant(status?: string | null): 'success' | 'warning' | 'danger' | 'gray' {
  if (status === 'passed') return 'success';
  if (status === 'failed') return 'warning';
  if (status === 'error') return 'danger';
  return 'gray';
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('vi-VN');
}

export default function BotQualityPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [cases, setCases] = useState<BotTestCase[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    hotelApi.list()
      .then(res => {
        const rows = Array.isArray(res.data) ? res.data : [];
        setHotels(rows);
        setHotelSlug(rows[0]?.slug || '');
      })
      .catch((err: any) => setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tải được khách sạn', type: 'error' }));
  }, []);

  useEffect(() => {
    if (hotelSlug) void loadCases();
  }, [hotelSlug]);

  const selected = cases[selectedIndex] ?? null;
  const summary = useMemo(() => ({
    total: cases.length,
    passed: cases.filter(item => item.lastStatus === 'passed').length,
    failed: cases.filter(item => item.lastStatus === 'failed').length,
    error: cases.filter(item => item.lastStatus === 'error').length,
  }), [cases]);

  async function loadCases() {
    if (!hotelSlug) return;
    setLoading(true);
    try {
      const res = await botQualityApi.listCases(hotelSlug, { enabled: 'true' });
      const rows = Array.isArray(res.data) ? res.data : [];
      setCases(rows);
      setSelectedIndex(index => Math.min(index, Math.max(0, rows.length - 1)));
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tải được test cases', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function createCase() {
    if (!hotelSlug || !form.question.trim()) return;
    setLoading(true);
    try {
      const expectedKeywords = form.expectedKeywordsText.split(',').map(item => item.trim()).filter(Boolean);
      const res = await botQualityApi.createCase(hotelSlug, {
        name: form.name.trim() || undefined,
        lang: form.lang,
        question: form.question.trim(),
        expectedSource: form.expectedSource.trim() || undefined,
        expectedKeywords,
        source: 'manual',
      });
      const nextRows = [res.data, ...cases];
      setCases(nextRows);
      setSelectedIndex(0);
      setForm(EMPTY_FORM);
      setToast({ msg: 'Đã thêm test case', type: 'success' });
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tạo được test case', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function deleteCase(item: BotTestCase) {
    if (!hotelSlug || !window.confirm('Xóa test case này?')) return;
    setLoading(true);
    try {
      await botQualityApi.deleteCase(hotelSlug, item.id);
      const nextRows = cases.filter(row => row.id !== item.id);
      setCases(nextRows);
      setSelectedIndex(index => Math.min(index, Math.max(0, nextRows.length - 1)));
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không xóa được test case', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function runCaseAt(index: number, moveNext = false) {
    const item = cases[index];
    if (!hotelSlug || !item) return null;
    setRunning(true);
    try {
      const res = await botQualityApi.runCase(hotelSlug, item.id);
      setCases(rows => rows.map(row => row.id === item.id ? {
        ...row,
        lastStatus: res.data.status,
        lastResult: res.data,
        lastRunAt: res.data.ranAt,
      } : row));
      if (moveNext) setSelectedIndex(current => Math.min(cases.length - 1, current + 1));
      return res.data;
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không chạy được test case', type: 'error' });
      return null;
    } finally {
      setRunning(false);
    }
  }

  async function autoRun() {
    if (!cases.length) return;
    stopRef.current = false;
    setAutoRunning(true);
    for (let index = selectedIndex; index < cases.length; index += 1) {
      if (stopRef.current) break;
      setSelectedIndex(index);
      await runCaseAt(index);
    }
    setAutoRunning(false);
  }

  function stopRun() {
    stopRef.current = true;
    setAutoRunning(false);
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <Bot className="h-6 w-6 text-indigo-600" /> Bot Quality Test Sets
          </h1>
          <p className="text-sm text-gray-500">Chạy từng câu hỏi bằng dry-run, không ghi conversation thật và không trigger service/order/webhook.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={hotelSlug} onChange={event => setHotelSlug(event.target.value)} className="w-64">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadCases} loading={loading}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Metric label="Tổng case" value={summary.total} />
        <Metric label="Pass" value={summary.passed} tone="success" />
        <Metric label="Fail" value={summary.failed} tone="warning" />
        <Metric label="Error" value={summary.error} tone="danger" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Tạo test case nhanh</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 lg:grid-cols-[1fr_120px_1.5fr_1fr_auto]">
          <div>
            <Label>Tên</Label>
            <Input value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="VD: Menu hôm nay" />
          </div>
          <div>
            <Label>Ngôn ngữ</Label>
            <Select value={form.lang} onChange={event => setForm({ ...form, lang: event.target.value })}>
              <option value="vi">vi</option>
              <option value="en">en</option>
              <option value="zh">zh</option>
              <option value="ja">ja</option>
              <option value="ko">ko</option>
            </Select>
          </div>
          <div>
            <Label>Câu hỏi</Label>
            <Input value={form.question} onChange={event => setForm({ ...form, question: event.target.value })} placeholder="Khách hỏi gì?" />
          </div>
          <div>
            <Label>Keyword kỳ vọng</Label>
            <Input value={form.expectedKeywordsText} onChange={event => setForm({ ...form, expectedKeywordsText: event.target.value })} placeholder="phở, menu, VND" />
          </div>
          <div className="flex items-end">
            <Button onClick={createCase} loading={loading}><Plus className="h-4 w-4" /> Thêm</Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[0.85fr_1.15fr]">
        <Card>
          <CardHeader>
            <CardTitle>Test cases</CardTitle>
          </CardHeader>
          <CardContent>
            {cases.length === 0 ? (
              <Empty message="Chưa có test case" />
            ) : (
              <div className="max-h-[640px] space-y-2 overflow-auto pr-1">
                {cases.map((item, index) => (
                  <button
                    key={item.id}
                    onClick={() => setSelectedIndex(index)}
                    className={`w-full rounded-xl border p-3 text-left transition ${index === selectedIndex ? 'border-indigo-300 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-gray-900">{item.name || item.question}</p>
                        <p className="mt-1 line-clamp-2 text-sm text-gray-500">{item.question}</p>
                      </div>
                      <Badge variant={statusVariant(item.lastStatus)}>{item.lastStatus || 'new'}</Badge>
                    </div>
                    <p className="mt-2 text-xs text-gray-400">#{index + 1} · {item.lang} · {formatDate(item.lastRunAt)}</p>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Runner step-by-step</CardTitle>
          </CardHeader>
          <CardContent>
            {!selected ? (
              <Empty message="Chọn hoặc tạo một test case để chạy" />
            ) : (
              <div className="space-y-4">
                <div className="rounded-2xl bg-gray-50 p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Badge variant="info">Case {selectedIndex + 1}/{cases.length}</Badge>
                    <Badge variant={statusVariant(selected.lastStatus)}>{selected.lastStatus || 'new'}</Badge>
                    <span className="text-xs text-gray-500">Lần chạy cuối: {formatDate(selected.lastRunAt)}</span>
                  </div>
                  <p className="text-lg font-semibold text-gray-900">{selected.name || 'Không tên'}</p>
                  <p className="mt-2 whitespace-pre-wrap text-gray-700">{selected.question}</p>
                  {!!selected.expectedKeywords?.length && (
                    <p className="mt-3 text-sm text-gray-500">Keywords: {selected.expectedKeywords.join(', ')}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => runCaseAt(selectedIndex)} loading={running}><Play className="h-4 w-4" /> Run current</Button>
                  <Button variant="outline" onClick={() => runCaseAt(selectedIndex, true)} loading={running}><StepForward className="h-4 w-4" /> Run & Next</Button>
                  <Button variant="outline" onClick={() => setSelectedIndex(index => Math.min(cases.length - 1, index + 1))}><SkipForward className="h-4 w-4" /> Next</Button>
                  <Button variant="success" onClick={autoRun} loading={autoRunning} disabled={autoRunning || running}><Play className="h-4 w-4" /> Auto run</Button>
                  <Button variant="outline" onClick={stopRun} disabled={!autoRunning}><PauseCircle className="h-4 w-4" /> Stop</Button>
                  <Button variant="destructive" onClick={() => deleteCase(selected)}><Trash2 className="h-4 w-4" /> Xóa</Button>
                </div>

                {selected.lastResult && (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-2xl border border-gray-200 p-4">
                      <p className="mb-2 font-semibold text-gray-900">Câu trả lời dry-run</p>
                      <p className="whitespace-pre-wrap text-sm leading-6 text-gray-700">{String(selected.lastResult.answer ?? selected.lastResult.error ?? '')}</p>
                    </div>
                    <div className="rounded-2xl border border-gray-200 p-4">
                      <p className="mb-2 font-semibold text-gray-900">Checks</p>
                      <div className="space-y-2">
                        {(selected.lastResult.checks ?? []).map((check: any, index: number) => (
                          <div key={`${check.type}-${index}`} className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 px-3 py-2 text-sm">
                            <span>{check.type}: {check.expected ?? ''}</span>
                            <Badge variant={check.passed === false ? 'warning' : 'success'}>{check.passed === false ? 'fail' : 'pass'}</Badge>
                          </div>
                        ))}
                      </div>
                      <details className="mt-3">
                        <summary className="cursor-pointer text-sm font-semibold text-indigo-700">Meta chi tiết</summary>
                        <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100">{JSON.stringify(selected.lastResult.meta ?? selected.lastResult, null, 2)}</pre>
                      </details>
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

function Metric({ label, value, tone = 'gray' }: { label: string; value: number; tone?: 'success' | 'warning' | 'danger' | 'gray' }) {
  const classes = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    warning: 'border-amber-200 bg-amber-50 text-amber-700',
    danger: 'border-red-200 bg-red-50 text-red-700',
    gray: 'border-gray-200 bg-white text-gray-900',
  };
  return (
    <div className={`rounded-xl border p-4 ${classes[tone]}`}>
      <p className="text-sm opacity-75">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  );
}
