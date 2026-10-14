'use client';

import { useEffect, useMemo, useState } from 'react';
import { hotelApi } from '@/api/client';
import type { Hotel, LocalizedText, ServiceRegistry, ServiceSubmissionEvent, ServiceSubmissionStatus } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { AlertCircle, ChevronDown, ChevronRight, Clock3, History, RefreshCw, Search, ShieldCheck, TabletSmartphone, UserCog } from 'lucide-react';
import { formatDate } from '@/lib/utils';

const STATUS_META: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'gray' }> = {
  draft: { label: 'Nháp', variant: 'gray' },
  submitted: { label: 'Mới gửi', variant: 'info' },
  acknowledged: { label: 'Đã nhận', variant: 'warning' },
  processing: { label: 'Đang xử lý', variant: 'default' },
  completed: { label: 'Hoàn tất', variant: 'success' },
  sent: { label: 'Đã gửi đi', variant: 'success' },
  failed: { label: 'Lỗi', variant: 'danger' },
  cancelled: { label: 'Đã hủy', variant: 'gray' },
};

const EVENT_META: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'gray' }> = {
  submitted: { label: 'Khách gửi yêu cầu', variant: 'info' },
  'assignment.updated': { label: 'Gán/chuyển người xử lý', variant: 'default' },
  'status.submitted': { label: 'Đưa về mới gửi', variant: 'info' },
  'status.acknowledged': { label: 'Đã nhận yêu cầu', variant: 'warning' },
  'status.processing': { label: 'Bắt đầu xử lý', variant: 'default' },
  'status.completed': { label: 'Hoàn tất yêu cầu', variant: 'success' },
  'status.sent': { label: 'Đã gửi đi', variant: 'success' },
  'status.failed': { label: 'Xử lý lỗi', variant: 'danger' },
  'status.cancelled': { label: 'Hủy yêu cầu', variant: 'gray' },
  'service.escalation.assignee_unavailable': { label: 'Người xử lý sắp nghỉ/offwork', variant: 'warning' },
};

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function formatValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function actorLabel(event: ServiceSubmissionEvent) {
  const actor = event.payload?.actor ?? {};
  const actorName = actor.displayName || actor.username || actor.email || actor.userId || actor.label || actor.apiKeyId;
  const tabletName = actor.label || event.submission?.sourceApiKeyLabel || actor.apiKeyId || event.submission?.sourceApiKeyId;
  if (actor.source === 'user') return actorName ? `User: ${actorName}` : 'User nội bộ';
  if (actor.source === 'env_admin' || actor.source === 'admin') return actorName ? `Admin: ${actorName}` : 'Admin';
  if (actor.source === 'tablet' || event.eventType === 'submitted') return tabletName ? `Tablet khách: ${tabletName}` : 'Tablet khách';
  if (actor.source === 'api_key' || actor.source === 'api' || actor.source === 'staff_device') return actorName ? `API/Staff: ${actorName}` : 'API/Staff';
  if (actor.source === 'system') return 'Hệ thống';
  if (actor.source) return `${actor.source}${actorName ? `: ${actorName}` : ''}`;
  return 'Hệ thống';
}

function actorIcon(event: ServiceSubmissionEvent) {
  const source = event.payload?.actor?.source;
  if (source === 'admin' || source === 'env_admin' || source === 'user') return UserCog;
  if (source === 'tablet' || event.eventType === 'submitted') return TabletSmartphone;
  if (source === 'api' || source === 'api_key' || source === 'staff_device') return ShieldCheck;
  return Clock3;
}

function eventTitle(event: ServiceSubmissionEvent) {
  const meta = EVENT_META[event.eventType];
  if (meta) return meta.label;
  if (event.eventType.startsWith('status.')) return `Đổi trạng thái: ${event.eventType.replace('status.', '')}`;
  if (event.eventType.startsWith('service.escalation.')) return `Cảnh báo: ${event.eventType.replace('service.escalation.', '')}`;
  return event.eventType;
}

function changedStatusText(event: ServiceSubmissionEvent) {
  const previousStatus = event.payload?.previousStatus;
  const nextStatus = event.payload?.status;
  if (!previousStatus && !nextStatus) return '';
  const previousLabel = previousStatus ? STATUS_META[previousStatus]?.label ?? previousStatus : '—';
  const nextLabel = nextStatus ? STATUS_META[nextStatus]?.label ?? nextStatus : '—';
  if (previousStatus && nextStatus && previousStatus !== nextStatus) return `${previousLabel} → ${nextLabel}`;
  return nextLabel;
}

function summarizePayload(event: ServiceSubmissionEvent) {
  const payload = event.payload ?? {};
  const note = payload.note ?? payload.reason;
  if (event.eventType === 'assignment.updated') {
    const assignment = payload.assignment ?? {};
    const name = assignment.assignedUserName || assignment.assignedUserId || assignment.assignedDepartmentKey;
    return name ? `Gán cho ${name}${note ? ` · ${note}` : ''}` : formatValue(note);
  }
  return formatValue(note);
}
type TimelineGroup = {
  key: string;
  latestEvent: ServiceSubmissionEvent;
  events: ServiceSubmissionEvent[];
};

export default function ServiceAuditPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [servicesByHotel, setServicesByHotel] = useState<Record<string, ServiceRegistry[]>>({});
  const [events, setEvents] = useState<ServiceSubmissionEvent[]>([]);
  const [selectedHotel, setSelectedHotel] = useState('all');
  const [selectedService, setSelectedService] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedSource, setSelectedSource] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit] = useState(200);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    loadBootstrap();
  }, []);

  useEffect(() => {
    loadAudit();
  }, [selectedHotel, selectedService, selectedStatus, selectedSource, dateFrom, dateTo, page]);

  async function loadBootstrap() {
    setLoading(true);
    try {
      const hotelsRes = await hotelApi.list();
      const hotelList: Hotel[] = Array.isArray(hotelsRes.data) ? hotelsRes.data : [];
      setHotels(hotelList);
      const servicePairs = await Promise.all(
        hotelList.map(async hotel => {
          try {
            const res = await hotelApi.listServices(hotel.slug);
            return [hotel.slug, Array.isArray(res.data) ? res.data : []] as const;
          } catch {
            return [hotel.slug, []] as const;
          }
        }),
      );
      setServicesByHotel(Object.fromEntries(servicePairs));
    } catch (error: any) {
      setToast({ msg: `Không tải được dữ liệu nền: ${error.response?.data?.message ?? error.message}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadAudit(nextPage = page) {
    try {
      setLoading(true);
      const res = await hotelApi.serviceAudit({
        hotelSlug: selectedHotel === 'all' ? undefined : selectedHotel,
        serviceId: selectedService || undefined,
        status: selectedStatus || undefined,
        source: selectedSource || undefined,
        search: search.trim() || undefined,
        from: dateFrom || undefined,
        to: dateTo || undefined,
        page: nextPage,
        limit,
      });
      setEvents(Array.isArray(res.data?.items) ? res.data.items : []);
      setTotal(Number(res.data?.total ?? 0));
      setPage(Number(res.data?.page ?? nextPage));
    } catch (error: any) {
      setToast({ msg: `Không tải được audit: ${error.response?.data?.message ?? error.message}`, type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  const hotelBySlug = useMemo(() => new Map(hotels.map(hotel => [hotel.slug, hotel])), [hotels]);

  const services = useMemo(() => {
    if (selectedHotel === 'all') return Object.values(servicesByHotel).flat();
    return servicesByHotel[selectedHotel] ?? [];
  }, [selectedHotel, servicesByHotel]);

  const pageCount = Math.max(1, Math.ceil(total / limit));

  const stats = useMemo(() => {
    return events.reduce((acc, event) => {
      acc.total += 1;
      if (event.eventType === 'submitted') acc.submitted += 1;
      if (event.eventType.startsWith('status.')) acc.statusChanged += 1;
      if (event.eventType === 'status.cancelled') acc.cancelled += 1;
      return acc;
    }, { total: 0, submitted: 0, statusChanged: 0, cancelled: 0 });
  }, [events]);

  const timelineGroups = useMemo<TimelineGroup[]>(() => {
    const map = new Map<string, TimelineGroup>();
    for (const event of events) {
      const key = event.submission?.id ?? event.submissionId ?? event.id;
      const current = map.get(key);
      if (current) {
        current.events.push(event);
        if (new Date(event.createdAt).getTime() > new Date(current.latestEvent.createdAt).getTime()) {
          current.latestEvent = event;
        }
      } else {
        map.set(key, { key, latestEvent: event, events: [event] });
      }
    }

    return Array.from(map.values())
      .map(group => ({
        ...group,
        events: group.events.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      }))
      .sort((a, b) => new Date(b.latestEvent.createdAt).getTime() - new Date(a.latestEvent.createdAt).getTime());
  }, [events]);

  if (loading && hotels.length === 0) {
    return <div className="flex items-center justify-center h-96"><Spinner /></div>;
  }

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <History className="w-6 h-6 text-indigo-600" />
            Service timeline / audit
          </h1>
          <p className="text-gray-500 mt-1">
            Theo dõi lịch sử yêu cầu dịch vụ: khách gửi, user/admin đổi trạng thái, tablet hủy và các ghi chú vận hành.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={() => loadAudit()} loading={loading}>
          <RefreshCw className="w-4 h-4" />
          Làm mới
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {[
          ['Event đang xem', stats.total, 'info'],
          ['Khách gửi mới', stats.submitted, 'default'],
          ['Đổi trạng thái', stats.statusChanged, 'warning'],
          ['Đã hủy', stats.cancelled, 'gray'],
        ].map(([label, value, variant]) => (
          <Card key={String(label)}>
            <CardContent className="py-4">
              <p className="text-xs uppercase tracking-wide text-gray-500">{label}</p>
              <div className="mt-2 flex items-end justify-between">
                <p className="text-2xl font-bold text-gray-900">{value}</p>
                <Badge variant={variant as any}>audit</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Bộ lọc audit</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 lg:grid-cols-7 gap-3">
            <Select value={selectedHotel} onChange={event => { setSelectedHotel(event.target.value); setSelectedService(''); setPage(1); }}>
              <option value="all">Tất cả khách sạn</option>
              {hotels.map(hotel => (
                <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>
              ))}
            </Select>
            <Select value={selectedService} onChange={event => { setSelectedService(event.target.value); setPage(1); }}>
              <option value="">Tất cả dịch vụ</option>
              {services.map(service => (
                <option key={service.id} value={service.id}>
                  {pickLocalizedText(service.name) || service.serviceKey}
                </option>
              ))}
            </Select>
            <Select value={selectedStatus} onChange={event => { setSelectedStatus(event.target.value); setPage(1); }}>
              <option value="">Tất cả trạng thái</option>
              {Object.entries(STATUS_META).map(([value, meta]) => (
                <option key={value} value={value}>{meta.label}</option>
              ))}
            </Select>
            <Select value={selectedSource} onChange={event => { setSelectedSource(event.target.value); setPage(1); }}>
              <option value="">Tất cả nguồn</option>
              <option value="admin">Admin</option>
              <option value="env_admin">Env admin</option>
              <option value="user">User nội bộ</option>
              <option value="tablet">Tablet khách</option>
              <option value="api">API</option>
              <option value="api_key">API key</option>
              <option value="staff_device">Staff device</option>
            </Select>
            <Input type="date" value={dateFrom} onChange={event => { setDateFrom(event.target.value); setPage(1); }} />
            <Input type="date" value={dateTo} onChange={event => { setDateTo(event.target.value); setPage(1); }} />
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
                <Input
                  className="pl-9"
                  placeholder="Tìm session, tablet, user, ghi chú..."
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter') {
                      setPage(1);
                      loadAudit(1);
                    }
                  }}
                />
              </div>
              <Button type="button" onClick={() => { setPage(1); loadAudit(1); }}>
                Lọc
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Timeline theo yêu cầu dịch vụ</CardTitle>
            <span className="text-sm text-gray-500">{timelineGroups.length} yêu cầu · {total} events · trang {page}/{pageCount}</span>
          </div>
        </CardHeader>
        <CardContent>
          {timelineGroups.length === 0 ? (
            <Empty message="Chưa có audit event phù hợp" />
          ) : (
            <div className="space-y-4">
              {timelineGroups.map(group => {
                const event = group.latestEvent;
                const submission = event.submission;
                const service = submission?.service;
                const hotel = submission ? hotelBySlug.get(submission.hotelId) : undefined;
                const finalStatus = submission?.status ?? event.payload?.status ?? 'submitted';
                const finalMeta = STATUS_META[finalStatus] ?? STATUS_META.submitted;
                const Icon = actorIcon(event);
                const expanded = expandedGroups.has(group.key);
                const visibleEvents = expanded ? group.events : group.events.slice(0, 1);
                return (
                  <div key={group.key} className="relative rounded-2xl border border-gray-200 bg-white p-4 hover:border-indigo-200 hover:shadow-sm transition">
                    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,0.95fr)_minmax(420px,1.2fr)] gap-5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-gray-900">{finalMeta.label}</p>
                            <Badge variant={finalMeta.variant}>Trạng thái cuối</Badge>
                          </div>
                          <p className="text-sm text-gray-600 mt-1">
                            {pickLocalizedText(service?.name) || service?.serviceKey || submission?.serviceId || 'Không rõ dịch vụ'}
                            {' · '}
                            {hotel?.name ?? submission?.hotelId ?? 'Không rõ khách sạn'}
                          </p>
                          <div className="mt-2 grid grid-cols-1 md:grid-cols-3 gap-2 text-xs text-gray-500">
                            <span>Cập nhật cuối: {formatDate(event.createdAt)}</span>
                            <span>Người/nguồn cuối: {actorLabel(event)}</span>
                            <span>Nguồn tablet/API: {submission?.sourceApiKeyLabel ?? '—'}</span>
                          </div>
                          <div className="mt-3 rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              <p>Submission: <span className="font-mono">{submission?.id ?? event.submissionId ?? group.key}</span></p>
                              <p>Session: <span className="font-mono">{submission?.sessionId ?? '—'}</span></p>
                              <p>Số event: <span className="font-semibold text-gray-800">{group.events.length}</span></p>
                              <p>Event mới nhất: <span className="font-mono">{event.eventType}</span></p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="mt-3"
                            onClick={() => setExpandedGroups(current => {
                              const next = new Set(current);
                              if (next.has(group.key)) next.delete(group.key);
                              else next.add(group.key);
                              return next;
                            })}
                          >
                            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            {expanded ? 'Thu gọn timeline' : `Xem đầy đủ ${group.events.length} event`}
                          </Button>
                        </div>
                      </div>

                      <div className="rounded-xl bg-gray-50 p-4">
                        <div className="flex items-center justify-between gap-3 mb-2">
                          <div className="flex items-center gap-1.5 font-medium text-gray-700">
                            <AlertCircle className="w-3.5 h-3.5" />
                            {expanded ? 'Timeline đầy đủ' : 'Sự kiện mới nhất'}
                          </div>
                          {!expanded && group.events.length > 1 && (
                            <span className="text-xs text-gray-500">Còn {group.events.length - 1} event đã ẩn</span>
                          )}
                        </div>
                        <div className="space-y-3">
                          {visibleEvents.map(item => {
                            const meta = EVENT_META[item.eventType] ?? { variant: 'gray' as const };
                            const statusText = changedStatusText(item);
                            const note = summarizePayload(item);
                            return (
                              <div key={item.id} className="rounded-lg bg-white border border-gray-100 p-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant={meta.variant}>{eventTitle(item)}</Badge>
                                  {statusText && <Badge variant={STATUS_META[item.payload?.status]?.variant ?? 'gray'}>{statusText}</Badge>}
                                  <span className="text-xs text-gray-500 ml-auto">{formatDate(item.createdAt)}</span>
                                </div>
                                <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-gray-500">
                                  <span>Nguồn: {actorLabel(item)}</span>
                                  <span>Event: <span className="font-mono">{item.eventType}</span></span>
                                </div>
                                <p className="mt-2 text-sm text-gray-700">
                                  Ghi chú: {note}
                                </p>
                                {expanded && (
                                  <details className="mt-3">
                                    <summary className="cursor-pointer text-xs font-medium text-indigo-600">Xem payload chi tiết</summary>
                                    <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-gray-950 p-3 text-xs text-gray-100">
                                      {JSON.stringify(item.payload ?? {}, null, 2)}
                                    </pre>
                                  </details>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between pt-4 mt-4 border-t border-gray-100">
            <Button
              type="button"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage(current => Math.max(1, current - 1))}
            >
              Trang trước
            </Button>
            <span className="text-sm text-gray-500">
              Hiển thị tối đa {limit} event mỗi trang
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={page >= pageCount}
              onClick={() => setPage(current => Math.min(pageCount, current + 1))}
            >
              Trang sau
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
