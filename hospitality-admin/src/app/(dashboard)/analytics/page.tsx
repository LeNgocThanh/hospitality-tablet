'use client';
import { useState, useEffect } from 'react';
import { hotelApi, analyticsApi } from '@/api/client';
import type { Hotel, Stats, Conversation } from '@/types';
import { Card, CardHeader, CardTitle, CardContent, Badge, Select, Spinner, Empty } from '@/components/ui';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { MessageSquare, Clock, Brain, Mic } from 'lucide-react';
import { formatDate, formatDuration, formatNumber, pct } from '@/lib/utils';

const LANG_COLORS: Record<string, string> = {
  vi: '#6366f1', en: '#22c55e', zh: '#f59e0b', ja: '#ef4444', ko: '#8b5cf6',
};

export default function AnalyticsPage() {
  const [hotels,  setHotels]  = useState<Hotel[]>([]);
  const [slug,    setSlug]    = useState('');
  const [stats,   setStats]   = useState<Stats | null>(null);
  const [convs,   setConvs]   = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    hotelApi.list().then(r => {
      setHotels(r.data);
      if (r.data.length > 0) setSlug(r.data[0].slug);
    });
  }, []);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    Promise.all([analyticsApi.stats(slug), analyticsApi.conversations(slug, 1, 10)])
      .then(([s, c]) => { setStats(s.data); setConvs(c.data.items); })
      .finally(() => setLoading(false));
  }, [slug]);

  const s = stats?.summary;

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Thống kê</h1>
          <p className="text-gray-500 text-sm mt-0.5">30 ngày gần nhất</p>
        </div>
        <Select value={slug} onChange={e => setSlug(e.target.value)} className="w-56">
          {hotels.map(h => <option key={h.slug} value={h.slug}>{h.name}</option>)}
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Spinner /></div>
      ) : !stats ? (
        <Empty message="Chọn khách sạn để xem thống kê" />
      ) : (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: 'Tổng hội thoại', value: formatNumber(s?.total ?? 0), icon: MessageSquare, color: 'indigo' },
              { label: 'Thời gian TB',   value: formatDuration(s?.avg_duration_ms), icon: Clock, color: 'blue' },
              { label: 'RAG hit rate',   value: `${stats.ragHitRate}%`, icon: Brain, color: 'emerald' },
              { label: 'Tỉ lệ lỗi',     value: pct(s?.errors ?? 0, s?.total ?? 1), icon: Mic, color: 'red' },
            ].map(({ label, value, icon: Icon, color }) => (
              <Card key={label}>
                <CardContent className="flex items-center gap-4 py-4">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center bg-${color}-100`}>
                    <Icon className={`w-5 h-5 text-${color}-600`} />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-gray-900">{value}</p>
                    <p className="text-xs text-gray-500">{label}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Charts row */}
          <div className="grid grid-cols-3 gap-4">
            {/* Daily trend */}
            <Card className="col-span-2">
              <CardHeader><CardTitle>Hội thoại theo ngày (7 ngày)</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={stats.byDay}>
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={d => d.slice(5)} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: any) => [v, 'Hội thoại']} labelFormatter={l => `Ngày ${l}`} />
                    <Bar dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            {/* Language pie */}
            <Card>
              <CardHeader><CardTitle>Phân bổ ngôn ngữ</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={stats.byLang} dataKey="count" nameKey="lang" cx="50%" cy="50%" outerRadius={70} label={({ lang, percent }: any) => `${lang} ${(percent * 100).toFixed(0)}%`}>
                      {stats.byLang.map(l => (
                        <Cell key={l.lang} fill={LANG_COLORS[l.lang] ?? '#94a3b8'} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          {/* Provider + Performance */}
          <div className="grid grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle>LLM Provider</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {stats.byProvider.map(p => {
                    const total = stats.byProvider.reduce((a, b) => a + b.count, 0);
                    const pctVal = Math.round((p.count / total) * 100);
                    return (
                      <div key={p.provider}>
                        <div className="flex justify-between text-sm mb-1">
                          <span className="text-gray-700 capitalize">{p.provider}</span>
                          <span className="text-gray-500">{formatNumber(p.count)} ({pctVal}%)</span>
                        </div>
                        <div className="w-full bg-gray-100 rounded-full h-2">
                          <div className="bg-indigo-500 h-2 rounded-full" style={{ width: `${pctVal}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Thời gian xử lý trung bình</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {[
                    { label: 'STT (Speech-to-Text)', ms: s?.avg_stt_ms, color: 'bg-blue-500' },
                    { label: 'TTS (Text-to-Speech)', ms: s?.avg_tts_ms, color: 'bg-emerald-500' },
                    { label: 'Tổng pipeline', ms: s?.avg_duration_ms, color: 'bg-indigo-500' },
                  ].map(({ label, ms, color }) => (
                    <div key={label} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${color}`} />
                        <span className="text-sm text-gray-600">{label}</span>
                      </div>
                      <span className="text-sm font-mono font-medium text-gray-900">{formatDuration(ms)}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Recent conversations */}
          <Card>
            <CardHeader><CardTitle>Hội thoại gần đây</CardTitle></CardHeader>
            <CardContent className="p-0">
              {convs.length === 0 ? <Empty /> : (
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b border-gray-100">
                    <tr>
                      {['Thời gian', 'Ngôn ngữ', 'Câu hỏi', 'Câu trả lời', 'RAG', 'Thời lượng', 'Trạng thái'].map(h => (
                        <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {convs.map(c => (
                      <tr key={c.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-xs text-gray-400 whitespace-nowrap">{formatDate(c.createdAt)}</td>
                        <td className="px-4 py-3"><Badge variant="info">{c.lang}</Badge></td>
                        <td className="px-4 py-3 text-gray-700 max-w-[160px] truncate">{c.userText ?? <span className="text-gray-300 italic">ẩn</span>}</td>
                        <td className="px-4 py-3 text-gray-700 max-w-[160px] truncate">{c.botText ?? <span className="text-gray-300 italic">ẩn</span>}</td>
                        <td className="px-4 py-3">
                          <Badge variant={c.ragHit ? 'success' : 'gray'}>{c.ragHit ? `✓ ${c.ragChunks}` : '—'}</Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-gray-600">{formatDuration(c.totalDurationMs)}</td>
                        <td className="px-4 py-3">
                          <Badge variant={c.hadError ? 'danger' : 'success'}>{c.hadError ? 'Lỗi' : 'OK'}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
