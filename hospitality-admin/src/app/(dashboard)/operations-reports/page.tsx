'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { hotelApi, type HotelUserMembership } from '@/api/client';
import type { DepartmentCatalog, Hotel, LocalizedText, MiniAppCatalog, ServiceCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { BarChart3, Bot, ClipboardList, Mic, RefreshCw, Sparkles, UserCog, UsersRound } from 'lucide-react';

type GroupBy = 'day' | 'month' | 'quarter';
type Metric = {
  key: string;
  label: string;
  total: number;
  submitted: number;
  assigned: number;
  unassigned: number;
  open: number;
  acknowledged: number;
  processing: number;
  completed: number;
  cancelled: number;
  failed: number;
  slaBreached: number;
  openSlaWarning?: number;
  openSlaOverdue?: number;
  completionRate?: number;
  cancelRate?: number;
  failureRate?: number;
  avgFirstResponseMinutes?: number;
  avgCompletionMinutes?: number;
};
type ReportData = {
  filters?: Record<string, any>;
  summary: Metric;
  byPeriod: Metric[];
  byDepartment: Metric[];
  byUser: Metric[];
  byService: Metric[];
};
type ReportCatalogOption = {
  key: string;
  label: string;
  departments: string[];
};
type InsightResult = {
  answer: string;
  provider?: string;
  evidence?: {
    operations?: {
      topServices?: Metric[];
      topDepartments?: Metric[];
      topUsers?: Metric[];
    };
  };
};

function dateText(offsetDays: number) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function metricValue(value: number | undefined) {
  return Number(value ?? 0).toLocaleString('vi-VN');
}

function minutesText(value: number | undefined) {
  const minutes = Number(value ?? 0);
  if (minutes <= 0) return '0 phút';
  if (minutes < 60) return `${metricValue(minutes)} phút`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours.toLocaleString('vi-VN')} giờ`;
}

function membershipLabel(row: HotelUserMembership) {
  const user = row.user;
  return user?.displayName || user?.username || user?.email || user?.phone || row.userId;
}

function periodRange(key: string, groupBy: GroupBy) {
  if (groupBy === 'day') return { from: key, to: key };
  if (groupBy === 'month') {
    const [yearText, monthText] = key.split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    if (!year || !month) return {};
    const start = `${yearText}-${monthText}-01`;
    const end = new Date(year, month, 0).toISOString().slice(0, 10);
    return { from: start, to: end };
  }
  const match = key.match(/^(\d{4})-Q([1-4])$/);
  if (!match) return {};
  const year = Number(match[1]);
  const quarter = Number(match[2]);
  const startMonth = (quarter - 1) * 3;
  const start = new Date(year, startMonth, 1).toISOString().slice(0, 10);
  const end = new Date(year, startMonth + 3, 0).toISOString().slice(0, 10);
  return { from: start, to: end };
}

export default function OperationsReportsPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [serviceCatalogs, setServiceCatalogs] = useState<ServiceCatalog[]>([]);
  const [miniAppCatalogs, setMiniAppCatalogs] = useState<MiniAppCatalog[]>([]);
  const [departmentCatalogs, setDepartmentCatalogs] = useState<DepartmentCatalog[]>([]);
  const [hotelUsers, setHotelUsers] = useState<HotelUserMembership[]>([]);
  const [selectedHotel, setSelectedHotel] = useState('all');
  const [selectedService, setSelectedService] = useState('');
  const [departmentKey, setDepartmentKey] = useState('all');
  const [userId, setUserId] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [from, setFrom] = useState(dateText(-30));
  const [to, setTo] = useState(dateText(0));
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [insightQuestion, setInsightQuestion] = useState('Tuần này dịch vụ nào đang quá SLA nhiều nhất?');
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightResult, setInsightResult] = useState<InsightResult | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { loadBootstrap(); }, []);
  useEffect(() => { loadReport(); }, [selectedHotel, selectedService, departmentKey, userId, groupBy, from, to]);
  useEffect(() => { loadHotelUsers(); }, [selectedHotel]);

  async function loadBootstrap() {
    try {
      const [hotelsRes, serviceCatalogRes, miniAppCatalogRes, departmentCatalogRes] = await Promise.all([
        hotelApi.list(),
        hotelApi.listServiceCatalogs().catch(() => ({ data: [] })),
        hotelApi.listMiniAppCatalogs().catch(() => ({ data: [] })),
        hotelApi.listDepartmentCatalogs().catch(() => ({ data: [] })),
      ]);
      const hotelList: Hotel[] = Array.isArray(hotelsRes.data) ? hotelsRes.data : [];
      setHotels(hotelList);
      setServiceCatalogs(Array.isArray(serviceCatalogRes.data) ? serviceCatalogRes.data : []);
      setMiniAppCatalogs(Array.isArray(miniAppCatalogRes.data) ? miniAppCatalogRes.data : []);
      setDepartmentCatalogs(Array.isArray(departmentCatalogRes.data) ? departmentCatalogRes.data : []);
    } catch (error: any) {
      setToast({ msg: `Không tải được dữ liệu nền: ${error.response?.data?.message ?? error.message}`, type: 'error' });
    }
  }

  async function loadReport() {
    setLoading(true);
    try {
      const res = await hotelApi.serviceOperationsReport({
        hotelSlug: selectedHotel === 'all' ? undefined : selectedHotel,
        serviceId: selectedService || undefined,
        departmentKey: departmentKey === 'all' ? undefined : departmentKey,
        userId: userId.trim() || undefined,
        groupBy,
        from,
        to,
      });
      setReport(res.data);
    } catch (error: any) {
      setToast({ msg: `Không tải được báo cáo: ${error.response?.data?.message ?? error.message}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadHotelUsers() {
    setHotelUsers([]);
    if (selectedHotel === 'all') return;
    const res = await hotelApi.listHotelUsers(selectedHotel).catch(() => ({ data: [] }));
    setHotelUsers(Array.isArray(res.data) ? res.data : []);
  }

  async function askInsight(questionText = insightQuestion) {
    const question = questionText.trim();
    if (!question) {
      setToast({ msg: 'Vui lòng nhập câu hỏi cho Bot Admin', type: 'error' });
      return;
    }
    setInsightLoading(true);
    try {
      const res = await hotelApi.adminInsightAsk({
        question,
        hotelSlug: selectedHotel === 'all' ? undefined : selectedHotel,
        from,
        to,
        lang: 'vi',
      });
      setInsightResult(res.data);
      setInsightQuestion(question);
    } catch (error: any) {
      setToast({ msg: `Bot Admin chưa trả lời được: ${error.response?.data?.message ?? error.message}`, type: 'error' });
    } finally {
      setInsightLoading(false);
    }
  }

  function startInsightVoice() {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setToast({ msg: 'Trình duyệt chưa hỗ trợ nhập giọng nói cho ô hỏi Bot Admin', type: 'error' });
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'vi-VN';
    recognition.interimResults = false;
    recognition.onresult = (event: any) => {
      const text = event.results?.[0]?.[0]?.transcript ?? '';
      if (text) {
        setInsightQuestion(text);
        askInsight(text);
      }
    };
    recognition.onerror = () => setToast({ msg: 'Không nhận được giọng nói, bạn thử nhập text nhé', type: 'error' });
    recognition.start();
  }

  const services = useMemo<ReportCatalogOption[]>(() => {
    const serviceOptions = serviceCatalogs
      .filter(item => item.enabled !== false)
      .map(item => ({
        key: `service:${item.serviceKey}`,
        label: pickLocalizedText(item.name) || item.serviceKey,
        departments: [item.departmentKey, ...(item.departmentKeys ?? [])].filter(Boolean) as string[],
      }));
    const miniAppOptions = miniAppCatalogs
      .filter(item => item.enabled !== false)
      .map(item => ({
        key: `miniapp:${item.appKey}`,
        label: `${pickLocalizedText(item.name) || item.appKey} · Mini-app`,
        departments: [item.departmentKey, ...(item.departmentKeys ?? [])].filter(Boolean) as string[],
      }));
    return [...serviceOptions, ...miniAppOptions].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  }, [serviceCatalogs, miniAppCatalogs]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    departmentCatalogs.filter(item => item.enabled !== false).forEach(item => set.add(item.departmentKey));
    services.forEach(service => {
      service.departments.forEach(item => item && set.add(item));
    });
    return Array.from(set).sort();
  }, [services, departmentCatalogs]);

  const summary = report?.summary;
  const selectedServiceSubmissionKey = useMemo(() => {
    if (!selectedService.startsWith('service:')) return '';
    return selectedService.slice('service:'.length);
  }, [selectedService]);

  function submissionUrl(extra: Record<string, string | undefined>) {
    const query = new URLSearchParams();
    if (selectedHotel !== 'all') query.set('hotel', selectedHotel);
    if (selectedServiceSubmissionKey) query.set('service', selectedServiceSubmissionKey);
    if (departmentKey !== 'all') query.set('department', departmentKey);
    if (userId) query.set('assignedUserId', userId);
    if (from) query.set('from', from);
    if (to) query.set('to', to);
    Object.entries(extra).forEach(([key, value]) => {
      if (!value) return;
      query.set(key, value);
    });
    return `/service-submissions?${query.toString()}`;
  }

  function serviceRowUrl(row: Metric) {
    if (row.key.startsWith('miniapp:')) {
      const appKey = row.key.replace(/^miniapp:/, '');
      return miniAppAdminPath(miniAppCatalogs.find(app => app.appKey === appKey)) || submissionUrl({});
    }
    return submissionUrl({ service: row.key.replace(/^service:/, '') });
  }

  return (
    <div className="p-8 space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <BarChart3 className="h-6 w-6 text-indigo-600" /> Báo cáo vận hành
          </h1>
          <p className="mt-1 text-sm text-gray-500">Theo dõi số việc, quá hạn/SLA, hiệu suất theo bộ phận, user, dịch vụ và thời gian.</p>
        </div>
        <Button variant="outline" onClick={loadReport} loading={loading}>
          <RefreshCw className="h-4 w-4" /> Làm mới
        </Button>
      </div>

      <Card>
        <CardHeader><CardTitle>Bộ lọc báo cáo</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-7">
            <Select value={selectedHotel} onChange={event => { setSelectedHotel(event.target.value); setSelectedService(''); setDepartmentKey('all'); setUserId(''); }}>
              <option value="all">Tất cả khách sạn</option>
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
            <Select value={selectedService} onChange={event => setSelectedService(event.target.value)}>
              <option value="">Tất cả dịch vụ</option>
              {services.map(service => <option key={service.key} value={service.key}>{service.label}</option>)}
            </Select>
            <Select value={departmentKey} onChange={event => setDepartmentKey(event.target.value)}>
              <option value="all">Tất cả bộ phận</option>
              {departments.map(department => <option key={department} value={department}>{department}</option>)}
            </Select>
            <Select value={groupBy} onChange={event => setGroupBy(event.target.value as GroupBy)}>
              <option value="day">Theo ngày</option>
              <option value="month">Theo tháng</option>
              <option value="quarter">Theo quý</option>
            </Select>
            <Input type="date" value={from} onChange={event => setFrom(event.target.value)} />
            <Input type="date" value={to} onChange={event => setTo(event.target.value)} />
            <Select value={userId} onChange={event => setUserId(event.target.value)} disabled={selectedHotel === 'all'}>
              <option value="">{selectedHotel === 'all' ? 'Chọn khách sạn để lọc user' : 'Tất cả nhân sự'}</option>
              {hotelUsers.map(row => <option key={row.id} value={row.userId}>{membershipLabel(row)}</option>)}
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-indigo-600" /> Bot Admin phân tích dashboard
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
            <textarea
              value={insightQuestion}
              onChange={event => setInsightQuestion(event.target.value)}
              rows={3}
              className="w-full rounded-2xl border border-indigo-100 bg-white px-4 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              placeholder="Ví dụ: Tuần này dịch vụ nào bị quá SLA nhiều nhất?"
            />
            <div className="flex gap-2 lg:flex-col">
              <Button onClick={() => askInsight()} loading={insightLoading}>
                <Sparkles className="h-4 w-4" /> Hỏi AI
              </Button>
              <Button variant="outline" onClick={startInsightVoice} disabled={insightLoading}>
                <Mic className="h-4 w-4" /> Nói
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              'Tuần này dịch vụ nào đang quá SLA nhiều nhất?',
              'Bộ phận nào đang tải cao nhất?',
              'Món nào bán chạy nhất tuần qua?',
            ].map(question => (
              <button
                key={question}
                type="button"
                onClick={() => askInsight(question)}
                className="rounded-full border border-indigo-100 bg-white px-3 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
              >
                {question}
              </button>
            ))}
          </div>
          {insightResult && (
            <div className="rounded-2xl border border-indigo-100 bg-white p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900">Câu trả lời</p>
                {insightResult.provider && <Badge variant="gray">{insightResult.provider}</Badge>}
              </div>
              <div className="whitespace-pre-line text-sm leading-6 text-gray-700">{insightResult.answer}</div>
              <InsightEvidence result={insightResult} />
            </div>
          )}
        </CardContent>
      </Card>

      {loading && !report ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : !report || !summary ? (
        <Empty message="Chưa có dữ liệu báo cáo" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <SummaryCard title="Tổng việc" value={summary.total} icon={<ClipboardList className="h-4 w-4" />} href={submissionUrl({})} />
            <SummaryCard title="Việc mở" value={summary.open} tone="info" href={submissionUrl({ operation: 'needs_action' })} />
            <SummaryCard title="Hoàn tất" value={summary.completed} tone="success" href={submissionUrl({ status: 'completed' })} />
            <SummaryCard title="Quá hạn/SLA" value={summary.slaBreached} tone="danger" href={submissionUrl({ operation: 'overdue' })} />
            <SummaryCard title="Chưa gán" value={summary.unassigned} tone="warning" href={submissionUrl({ assigned: 'unassigned' })} />
            <SummaryCard title="Tỷ lệ hoàn tất" value={`${summary.completionRate ?? 0}%`} tone="success" />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <SummaryCard title="Sắp quá hạn" value={summary.openSlaWarning ?? 0} tone="warning" />
            <SummaryCard title="Đang quá hạn" value={summary.openSlaOverdue ?? 0} tone="danger" href={submissionUrl({ operation: 'overdue' })} />
            <SummaryCard title="Phản hồi TB" value={minutesText(summary.avgFirstResponseMinutes)} tone="info" />
            <SummaryCard title="Hoàn tất TB" value={minutesText(summary.avgCompletionMinutes)} tone="default" />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <MetricTable title="Theo thời gian" rows={report.byPeriod} hrefForRow={row => submissionUrl(periodRange(row.key, groupBy))} />
            <MetricTable title="Theo bộ phận" rows={report.byDepartment} empty="Chưa có dữ liệu bộ phận" hrefForRow={row => submissionUrl({ department: row.key })} />
            <MetricTable title="Theo nhân sự" rows={report.byUser} empty="Chưa có dữ liệu nhân sự" icon={<UserCog className="h-4 w-4" />} hrefForRow={row => submissionUrl(row.key === 'unassigned' ? { assigned: 'unassigned' } : { assignedUserId: row.key })} />
            <MetricTable title="Theo dịch vụ" rows={report.byService} empty="Chưa có dữ liệu dịch vụ" icon={<UsersRound className="h-4 w-4" />} hrefForRow={serviceRowUrl} />
          </div>
        </>
      )}
    </div>
  );
}

function InsightEvidence({ result }: { result: InsightResult }) {
  const groups = [
    { title: 'Dịch vụ đáng chú ý', rows: result.evidence?.operations?.topServices ?? [] },
    { title: 'Bộ phận đáng chú ý', rows: result.evidence?.operations?.topDepartments ?? [] },
    { title: 'Nhân sự đáng chú ý', rows: result.evidence?.operations?.topUsers ?? [] },
  ].filter(group => group.rows.length);
  if (!groups.length) return null;
  return (
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      {groups.map(group => (
        <div key={group.title} className="rounded-xl bg-gray-50 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{group.title}</p>
          <div className="space-y-2">
            {group.rows.slice(0, 3).map(row => (
              <div key={row.key} className="text-xs text-gray-700">
                <div className="font-medium text-gray-900">{row.label}</div>
                <div>Tổng {metricValue(row.total)} · SLA {metricValue(row.slaBreached)} · Mở {metricValue(row.open)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function miniAppAdminPath(app?: MiniAppCatalog) {
  const configured = app?.metadata?.adminPath || app?.ui?.adminPath;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  if (app?.appKey === 'food_order') return '/restaurant';
  if (app?.appKey === 'laundry') return '/laundry';
  if (app?.appKey === 'transport') return '/transport';
  if (app?.appKey === 'maintenance') return '/maintenance';
  return '';
}

function SummaryCard({ title, value, tone = 'default', icon, href }: { title: string; value: number | string; tone?: 'default' | 'info' | 'success' | 'warning' | 'danger'; icon?: ReactNode; href?: string }) {
  const variants = {
    default: 'border-gray-200 bg-white text-gray-900',
    info: 'border-blue-100 bg-blue-50 text-blue-900',
    success: 'border-emerald-100 bg-emerald-50 text-emerald-900',
    warning: 'border-amber-100 bg-amber-50 text-amber-900',
    danger: 'border-red-100 bg-red-50 text-red-900',
  };
  const content = (
    <Card className={`${variants[tone]} ${href ? 'transition hover:-translate-y-0.5 hover:shadow-md' : ''}`}>
      <CardContent className="py-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wide opacity-70">{title}</p>
          {icon}
        </div>
        <p className="mt-2 text-2xl font-bold">{typeof value === 'number' ? metricValue(value) : value}</p>
      </CardContent>
    </Card>
  );
  return href ? <Link href={href}>{content}</Link> : content;
}

function MetricTable({ title, rows, empty = 'Chưa có dữ liệu', icon, hrefForRow }: { title: string; rows: Metric[]; empty?: string; icon?: ReactNode; hrefForRow?: (row: Metric) => string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">{icon}{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {!rows.length ? <Empty message={empty} /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                  <th className="py-2 pr-3">Nhóm</th>
                  <th className="py-2 pr-3 text-right">Tổng</th>
                  <th className="py-2 pr-3 text-right">Mở</th>
                  <th className="py-2 pr-3 text-right">Hoàn tất</th>
                  <th className="py-2 pr-3 text-right">SLA</th>
                  <th className="py-2 pr-3 text-right">Cảnh báo</th>
                  <th className="py-2 pr-3 text-right">Hủy/Lỗi</th>
                  <th className="py-2 pr-3 text-right">Phản hồi TB</th>
                  <th className="py-2 text-right">Tỷ lệ</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 12).map(row => (
                  <tr key={row.key} className="border-b border-gray-50">
                    <td className="max-w-[260px] truncate py-2 pr-3 font-medium text-gray-900" title={row.label}>
                      {hrefForRow ? <Link href={hrefForRow(row)} className="text-indigo-600 hover:underline">{row.label}</Link> : row.label}
                    </td>
                    <td className="py-2 pr-3 text-right text-gray-700">{metricValue(row.total)}</td>
                    <td className="py-2 pr-3 text-right text-gray-700">{metricValue(row.open)}</td>
                    <td className="py-2 pr-3 text-right text-gray-700">{metricValue(row.completed)}</td>
                    <td className="py-2 pr-3 text-right">
                      <Badge variant={row.slaBreached > 0 ? 'danger' : 'gray'}>{metricValue(row.slaBreached)}</Badge>
                    </td>
                    <td className="py-2 pr-3 text-right">
                      <Badge variant={(row.openSlaWarning ?? 0) + (row.openSlaOverdue ?? 0) > 0 ? 'warning' : 'gray'}>
                        {metricValue((row.openSlaWarning ?? 0) + (row.openSlaOverdue ?? 0))}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 text-right text-gray-700">{metricValue(row.cancelled + row.failed)}</td>
                    <td className="py-2 pr-3 text-right text-gray-700">{minutesText(row.avgFirstResponseMinutes)}</td>
                    <td className="py-2 text-right text-gray-700">{row.completionRate ?? 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
