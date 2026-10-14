'use client';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { hotelApi, internalRagApi } from '@/api/client';
import type { Hotel, LocalizedText, ServiceRegistry } from '@/types';
import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, Label, Select, Toast,
} from '@/components/ui';
import { AlertTriangle, BookMarked, CheckCircle2, FileWarning, RefreshCw, ShieldCheck } from 'lucide-react';

type QualityReport = {
  summary: {
    totalChunks: number;
    totalDocuments: number;
    duplicateChunks: number;
    tooShortChunks: number;
    tooLongChunks: number;
    missingHotelIdChunks: number;
    foreignHotelIdChunks: number;
    encodingIssueChunks: number;
    score: number;
  };
  issues: Array<{
    type: string;
    severity: 'danger' | 'warning';
    documentId: string;
    filename: string;
    hotelId?: string | null;
    chunkIndex?: number;
    message: string;
    preview?: string;
  }>;
  documents: Array<{
    documentId: string;
    filename: string;
    hotelId?: string | null;
    chunks: number;
    issues: number;
    queryHint?: string;
  }>;
};

type ServiceIssue = {
  id: string;
  hotelId: string;
  serviceKey: string;
  serviceName: string;
  type: 'missing_department' | 'missing_playbook' | 'weak_playbook' | 'missing_sla';
  message: string;
  severity: 'danger' | 'warning';
};

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function serviceDepartments(service: ServiceRegistry) {
  return Array.from(new Set([service.departmentKey, ...(service.departmentKeys ?? [])].filter(Boolean)));
}

function servicePlaybook(service: ServiceRegistry) {
  const playbook = service.metadata?.playbook;
  if (!playbook || typeof playbook !== 'object') return null;
  return playbook;
}

function hasSla(service: ServiceRegistry) {
  const sla = service.metadata?.sla;
  return Boolean(sla && typeof sla === 'object' && Object.keys(sla).length > 0);
}

export default function WikiQualityPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelId, setHotelId] = useState('all');
  const [quality, setQuality] = useState<QualityReport | null>(null);
  const [services, setServices] = useState<ServiceRegistry[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    hotelApi.list()
      .then(res => {
        const rows = Array.isArray(res.data) ? res.data : [];
        setHotels(rows);
      })
      .catch((err: any) => setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tải được khách sạn', type: 'error' }));
  }, []);

  useEffect(() => {
    void loadQuality();
  }, [hotelId, hotels.length]);

  async function loadQuality() {
    setLoading(true);
    try {
      const [qualityRes, serviceRows] = await Promise.all([
        internalRagApi.quality({ hotelId }),
        loadServicesForScope(hotelId),
      ]);
      setQuality(qualityRes.data);
      setServices(serviceRows);
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tải được quality dashboard', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadServicesForScope(scopeHotelId: string) {
    if (scopeHotelId !== 'all') {
      const res = await hotelApi.listServices(scopeHotelId);
      return Array.isArray(res.data) ? res.data : [];
    }
    const rows = await Promise.all(hotels.map(hotel => hotelApi.listServices(hotel.slug).catch(() => ({ data: [] }))));
    return rows.flatMap(res => Array.isArray(res.data) ? res.data : []);
  }

  const serviceIssues = useMemo<ServiceIssue[]>(() => services.flatMap(service => {
    const issues: ServiceIssue[] = [];
    const name = pickLocalizedText(service.name) || service.serviceKey;
    const base = {
      id: service.id,
      hotelId: service.hotelId,
      serviceKey: service.serviceKey,
      serviceName: name,
    };
    if (serviceDepartments(service).length === 0) {
      issues.push({ ...base, type: 'missing_department', severity: 'warning', message: 'Service chưa gắn bộ phận phụ trách.' });
    }
    const playbook = servicePlaybook(service);
    if (!playbook) {
      issues.push({ ...base, type: 'missing_playbook', severity: 'warning', message: 'Service chưa có playbook xử lý.' });
    } else if (!playbook.summary && !playbook.checklist?.length) {
      issues.push({ ...base, type: 'weak_playbook', severity: 'warning', message: 'Playbook còn mỏng, thiếu tóm tắt hoặc checklist.' });
    }
    if (!hasSla(service)) {
      issues.push({ ...base, type: 'missing_sla', severity: 'warning', message: 'Service chưa có SLA trong metadata.' });
    }
    return issues;
  }), [services]);

  const ragDanger = quality?.issues.filter(issue => issue.severity === 'danger') ?? [];
  const ragWarning = quality?.issues.filter(issue => issue.severity === 'warning') ?? [];
  const totalIssues = (quality?.issues.length ?? 0) + serviceIssues.length;
  const score = quality?.summary.score ?? 0;

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Wiki Quality Dashboard</h1>
          <p className="text-sm text-gray-500">Kiểm tra sức khỏe Internal RAG, Playbook và metadata vận hành của service.</p>
        </div>
        <Button variant="outline" onClick={loadQuality} loading={loading}>
          <RefreshCw className="h-4 w-4" /> Làm mới
        </Button>
      </div>

      <Card>
        <CardContent className="pt-4">
          <div className="max-w-md">
            <Label>Khách sạn</Label>
            <Select value={hotelId} onChange={e => setHotelId(e.target.value)}>
              <option value="all">Tất cả khách sạn</option>
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-4">
        <Metric title="Quality score" value={`${score}/100`} good={score >= 80} icon={<ShieldCheck className="h-5 w-5" />} />
        <Metric title="Tổng issues" value={totalIssues} good={totalIssues === 0} icon={<AlertTriangle className="h-5 w-5" />} />
        <Metric title="RAG danger" value={ragDanger.length} good={ragDanger.length === 0} icon={<FileWarning className="h-5 w-5" />} />
        <Metric title="Service issues" value={serviceIssues.length} good={serviceIssues.length === 0} icon={<BookMarked className="h-5 w-5" />} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileWarning className="h-5 w-5 text-amber-600" /> Internal RAG issues
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!quality ? (
              <Empty text="Chưa có dữ liệu quality." />
            ) : quality.issues.length === 0 ? (
              <Healthy text="Internal RAG chưa phát hiện vấn đề." />
            ) : (
              <div className="space-y-3">
                {quality.issues.slice(0, 20).map((issue, index) => (
                  <div key={`${issue.documentId}-${issue.chunkIndex}-${index}`} className="rounded-2xl border border-gray-200 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={issue.severity === 'danger' ? 'danger' : 'warning'}>{issue.type}</Badge>
                      <span className="text-xs text-gray-500">{issue.filename}</span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-gray-900">{issue.message}</p>
                    {issue.preview && <p className="mt-2 text-sm text-gray-600">{issue.preview}</p>}
                    <Link href="/internal-knowledge" className="mt-2 inline-block text-sm font-semibold text-indigo-700 hover:underline">
                      Mở Internal RAG
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookMarked className="h-5 w-5 text-indigo-600" /> Playbook & service issues
            </CardTitle>
          </CardHeader>
          <CardContent>
            {serviceIssues.length === 0 ? (
              <Healthy text="Service/Playbook chưa phát hiện vấn đề." />
            ) : (
              <div className="space-y-3">
                {serviceIssues.slice(0, 30).map((issue, index) => (
                  <div key={`${issue.id}-${issue.type}-${index}`} className="rounded-2xl border border-gray-200 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={issue.severity === 'danger' ? 'danger' : 'warning'}>{issue.type}</Badge>
                      <span className="text-xs text-gray-500">{issue.hotelId}</span>
                    </div>
                    <p className="mt-2 font-semibold text-gray-900">{issue.serviceName}</p>
                    <p className="mt-1 text-sm text-gray-600">{issue.message}</p>
                    <Link href={`/hotels/${issue.hotelId}`} className="mt-2 inline-block text-sm font-semibold text-indigo-700 hover:underline">
                      Mở cấu hình service
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Tổng quan tài liệu</CardTitle>
        </CardHeader>
        <CardContent>
          {!quality ? (
            <Empty text="Chưa có dữ liệu tài liệu." />
          ) : (
            <div className="grid gap-3 md:grid-cols-4">
              <MiniStat label="Documents" value={quality.summary.totalDocuments} />
              <MiniStat label="Chunks" value={quality.summary.totalChunks} />
              <MiniStat label="Trùng" value={quality.summary.duplicateChunks} warning={quality.summary.duplicateChunks > 0} />
              <MiniStat label="Encoding" value={quality.summary.encodingIssueChunks} danger={quality.summary.encodingIssueChunks > 0} />
            </div>
          )}
        </CardContent>
      </Card>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

function Metric({ title, value, icon, good }: { title: string; value: string | number; icon: ReactNode; good: boolean }) {
  return (
    <Card className={good ? 'border-emerald-200 bg-emerald-50/40' : 'border-amber-200 bg-amber-50/40'}>
      <CardContent className="flex items-center gap-4 pt-4">
        <div className={good ? 'rounded-2xl bg-emerald-100 p-3 text-emerald-700' : 'rounded-2xl bg-amber-100 p-3 text-amber-700'}>{icon}</div>
        <div>
          <p className="text-sm text-gray-500">{title}</p>
          <p className="text-2xl font-bold text-gray-900">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function MiniStat({ label, value, warning, danger }: { label: string; value: number; warning?: boolean; danger?: boolean }) {
  return (
    <div className={danger ? 'rounded-2xl bg-red-50 p-4' : warning ? 'rounded-2xl bg-amber-50 p-4' : 'rounded-2xl bg-gray-50 p-4'}>
      <p className="text-sm text-gray-500">{label}</p>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function Healthy({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-700">
      <CheckCircle2 className="h-5 w-5" /> {text}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-xl bg-gray-50 p-8 text-center text-sm text-gray-500">{text}</div>;
}
