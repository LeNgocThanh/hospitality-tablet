'use client';

import { useEffect, useMemo, useState } from 'react';
import { hotelApi, routingTestApi } from '@/api/client';
import type { Hotel } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Spinner } from '@/components/ui';
import { AlertTriangle, Bug, CheckCircle2, FlaskConical, RefreshCw, Route } from 'lucide-react';

type WarningRow = {
  level: 'info' | 'warning' | 'danger';
  type: string;
  message: string;
  owners?: Array<{ ownerType: string; ownerId: string; ownerName: string; keyword?: string }>;
};

type Candidate = {
  type: string;
  id: string;
  label: string;
  score: number;
  reason: string;
  warnings?: string[];
};

type AnalyzeResult = {
  summary: { miniApps?: number; services: number; scenarios: number; liveApis: number; warnings: number };
  warnings: WarningRow[];
};

type DryRunResult = {
  winner: Candidate;
  candidates: Candidate[];
  conflicts: Array<{ level: string; message: string }>;
  note: string;
};

const LANGS = [
  { value: 'vi', label: 'VI Tiếng Việt' },
  { value: 'en', label: 'EN English' },
  { value: 'zh', label: 'ZH 中文' },
  { value: 'ja', label: 'JA 日本語' },
  { value: 'ko', label: 'KO 한국어' },
];

function levelVariant(level?: string) {
  if (level === 'danger') return 'danger';
  if (level === 'warning') return 'warning';
  if (level === 'info') return 'info';
  return 'gray';
}

function typeVariant(type?: string) {
  if (type === 'dynamic') return 'success';
  if (type === 'mini_app') return 'success';
  if (type === 'service') return 'info';
  if (type === 'scenario') return 'warning';
  if (type === 'rag') return 'gray';
  return 'default';
}

export default function RoutingTestsPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotel, setSelectedHotel] = useState('');
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null);
  const [text, setText] = useState('Menu nhà hàng hôm nay?');
  const [lang, setLang] = useState('vi');
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);

  useEffect(() => { loadHotels(); }, []);
  useEffect(() => { if (selectedHotel) loadAnalysis(); }, [selectedHotel]);

  async function loadHotels() {
    setLoading(true);
    try {
      const res = await hotelApi.list();
      const rows = res.data ?? [];
      setHotels(rows);
      setSelectedHotel(current => current || rows[0]?.slug || '');
    } finally {
      setLoading(false);
    }
  }

  async function loadAnalysis() {
    if (!selectedHotel) return;
    setLoading(true);
    try {
      const res = await routingTestApi.analyze(selectedHotel);
      setAnalysis(res.data);
    } finally {
      setLoading(false);
    }
  }

  async function runDryTest() {
    if (!selectedHotel || !text.trim()) return;
    setTesting(true);
    try {
      const res = await routingTestApi.dryRun({ hotelSlug: selectedHotel, text: text.trim(), lang });
      setDryRun(res.data);
    } finally {
      setTesting(false);
    }
  }

  const groupedWarnings = useMemo(() => {
    const rows = analysis?.warnings ?? [];
    return {
      danger: rows.filter(item => item.level === 'danger'),
      warning: rows.filter(item => item.level === 'warning'),
      info: rows.filter(item => item.level === 'info'),
    };
  }, [analysis]);

  return (
    <div className="p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Routing Test Center</h1>
          <p className="mt-1 text-sm text-gray-500">Cảnh báo trigger xung đột và test câu hỏi để biết bot sẽ đi nhánh nào.</p>
        </div>
        <div className="flex gap-2">
          <select
            value={selectedHotel}
            onChange={event => { setSelectedHotel(event.target.value); setDryRun(null); }}
            className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={loadAnalysis}>
            <RefreshCw className="w-4 h-4" /> Quét lại
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
        <Card><CardContent><p className="text-sm text-gray-500">Mini-app</p><p className="mt-1 text-2xl font-bold">{analysis?.summary.miniApps ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Dịch vụ</p><p className="mt-1 text-2xl font-bold">{analysis?.summary.services ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Kịch bản</p><p className="mt-1 text-2xl font-bold">{analysis?.summary.scenarios ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Live APIs</p><p className="mt-1 text-2xl font-bold">{analysis?.summary.liveApis ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Cảnh báo</p><p className="mt-1 text-2xl font-bold">{analysis?.summary.warnings ?? 0}</p></CardContent></Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[480px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500" /> Cảnh báo cấu hình</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex justify-center py-16"><Spinner /></div>
            ) : !analysis?.warnings.length ? (
              <Empty message="Chưa phát hiện cảnh báo trigger" />
            ) : (
              <div className="space-y-4">
                {(['danger', 'warning', 'info'] as const).map(level => (
                  groupedWarnings[level].length > 0 && (
                    <div key={level} className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{level}</p>
                      {groupedWarnings[level].map((warning, index) => (
                        <div key={`${warning.type}-${index}`} className="rounded-xl border border-gray-200 p-3">
                          <div className="flex items-start gap-2">
                            <Badge variant={levelVariant(warning.level) as any}>{warning.type}</Badge>
                            <p className="text-sm text-gray-800">{warning.message}</p>
                          </div>
                          {!!warning.owners?.length && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {warning.owners.map(owner => (
                                <span key={`${owner.ownerType}-${owner.ownerId}-${owner.keyword ?? ''}`} className="rounded bg-gray-100 px-2 py-1 text-xs text-gray-600">
                                  {owner.ownerType}: {owner.ownerName}{owner.keyword ? ` · ${owner.keyword}` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><FlaskConical className="w-4 h-4 text-indigo-600" /> Test câu hỏi</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_160px_auto]">
                <textarea
                  value={text}
                  onChange={event => setText(event.target.value)}
                  rows={3}
                  placeholder="Nhập câu khách hỏi để dry-run route..."
                  className="w-full resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <select
                  value={lang}
                  onChange={event => setLang(event.target.value)}
                  className="h-10 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {LANGS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
                <Button onClick={runDryTest} loading={testing} className="h-10">
                  <Route className="w-4 h-4" /> Chạy test
                </Button>
              </div>
              <p className="text-xs text-gray-400">Dry-run không gọi LLM/RAG thật và không lưu conversation, dùng để kiểm tra routing/trigger.</p>
            </CardContent>
          </Card>

          {dryRun && (
            <Card>
              <CardHeader>
                <CardTitle>Kết quả route dự kiến</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                    <p className="font-semibold text-gray-900">Winner: {dryRun.winner.label}</p>
                    <Badge variant={typeVariant(dryRun.winner.type) as any}>{dryRun.winner.type}</Badge>
                    <span className="text-xs text-gray-500">score {dryRun.winner.score.toFixed(2)}</span>
                  </div>
                  <p className="mt-2 text-sm text-gray-700">{dryRun.winner.reason}</p>
                </div>

                {!!dryRun.conflicts.length && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-gray-900">Conflict runtime</p>
                    {dryRun.conflicts.map((conflict, index) => (
                      <div key={index} className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                        <Bug className="mt-0.5 w-4 h-4 shrink-0" />
                        <span>{conflict.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-sm font-semibold text-gray-900">Candidates</p>
                  {dryRun.candidates.map(candidate => (
                    <div key={`${candidate.type}-${candidate.id}`} className="rounded-xl border border-gray-200 p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={typeVariant(candidate.type) as any}>{candidate.type}</Badge>
                        <p className="font-medium text-gray-900">{candidate.label}</p>
                        <span className="text-xs text-gray-400">score {candidate.score.toFixed(2)}</span>
                      </div>
                      <p className="mt-2 text-sm text-gray-600">{candidate.reason}</p>
                      {!!candidate.warnings?.length && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {candidate.warnings.map(warning => (
                            <span key={warning} className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-800">{warning}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <p className="text-xs text-gray-400">{dryRun.note}</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
