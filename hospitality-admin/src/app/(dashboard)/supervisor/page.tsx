'use client';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { hotelApi, type StaffWorkloadItem } from '@/api/client';
import type { DepartmentCatalog, Hotel, LocalizedText, MiniAppCatalog, ServiceSubmission } from '@/types';
import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, Label, Select, Toast,
} from '@/components/ui';
import { AlertTriangle, Clock3, RefreshCw, ShieldCheck, UserCog, Users } from 'lucide-react';

const ACTIVE_STATUSES = ['submitted', 'acknowledged', 'processing', 'sent'];
const ENDED_TASK_STATUSES = ['completed', 'cancelled', 'failed', 'duplicate', 'no_show'];
type WorkloadTask = NonNullable<StaffWorkloadItem['tasks']>[number];
type SupervisorTask = {
  id: string;
  source: 'service' | 'miniapp';
  kind: WorkloadTask['kind'];
  title: string;
  status: string;
  departments: string[];
  serviceKey: string;
  serviceLabel: string;
  userId?: string;
  userLabel?: string;
  createdAt?: string;
  updatedAt?: string;
  dueAt?: string;
  note?: string | null;
  url: string;
};
type BreakdownMetric = {
  key: string;
  label: string;
  total: number;
  warning: number;
  overdue: number;
  unassigned: number;
};

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function serviceName(submission: ServiceSubmission) {
  return pickLocalizedText(submission.service?.name) || submission.service?.serviceKey || submission.serviceId;
}

function serviceDepartments(submission: ServiceSubmission) {
  return Array.from(new Set([
    submission.assignedDepartmentKey,
    submission.service?.departmentKey,
    ...(submission.service?.departmentKeys ?? []),
  ].filter(Boolean))) as string[];
}

function isActiveSubmission(submission: ServiceSubmission) {
  return ACTIVE_STATUSES.includes(submission.status);
}

function isUnassigned(submission: ServiceSubmission) {
  return isActiveSubmission(submission) && !submission.assignedUserId;
}

function isOld(submission: ServiceSubmission, minutes: number) {
  const created = new Date(submission.submittedAt ?? submission.createdAt).getTime();
  return Number.isFinite(created) && Date.now() - created > minutes * 60_000;
}

function isTaskOld(task: SupervisorTask, minutes: number) {
  const created = new Date(task.createdAt ?? task.updatedAt ?? '').getTime();
  return Number.isFinite(created) && Date.now() - created > minutes * 60_000;
}

function slaState(value?: string): 'none' | 'ok' | 'warning' | 'overdue' {
  if (!value) return 'none';
  const dueTime = new Date(value).getTime();
  if (!Number.isFinite(dueTime)) return 'none';
  const minutesLeft = Math.round((dueTime - Date.now()) / 60000);
  if (minutesLeft < 0) return 'overdue';
  return minutesLeft <= 30 ? 'warning' : 'ok';
}

function formatTime(value?: string) {
  if (!value) return '—';
  return new Date(value).toLocaleString('vi-VN');
}

function actorLabel(item: StaffWorkloadItem) {
  return item.user?.displayName || item.user?.username || item.user?.email || item.membership.userId;
}

function availabilityLabel(status?: string) {
  const labels: Record<string, string> = {
    available: 'Đang nhận việc',
    idle: 'Đang rỗi',
    busy: 'Bận',
    off_soon: 'Sắp nghỉ',
    offwork: 'Offwork',
    upcoming_on: 'Sắp On',
  };
  return labels[status ?? ''] ?? status ?? 'Không rõ';
}

function availabilityVariant(status?: string): 'success' | 'warning' | 'danger' | 'gray' {
  if (status === 'available' || status === 'idle') return 'success';
  if (status === 'busy' || status === 'off_soon') return 'warning';
  if (status === 'offwork') return 'danger';
  return 'gray';
}

function workTaskKindLabel(kind: string | undefined, miniApps: MiniAppCatalog[]) {
  const catalog = miniApps.find(app => app.statusDomain === kind || app.appKey === kind);
  const catalogName = pickLocalizedText(catalog?.name);
  if (catalogName) return catalogName;
  const labels: Record<string, string> = {
    service_submission: 'Dịch vụ',
    food_order: 'Đặt món',
    laundry_order: 'Giặt là',
  };
  return labels[kind ?? ''] ?? kind ?? 'Công việc';
}

function workTaskStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    draft: 'Chờ xác nhận',
    submitted: 'Mới gửi',
    acknowledged: 'Đã nhận',
    accepted: 'Đã nhận',
    processing: 'Đang xử lý',
    sent: 'Đã gửi',
    preparing: 'Đang chuẩn bị',
    ready: 'Sẵn sàng',
    served: 'Đã phục vụ',
    delivered: 'Đã giao',
    awaiting_guest: 'Chờ khách xác nhận giá',
    inspected: 'Đã lấy & kiểm đồ',
    completed: 'Hoàn tất',
    cancelled: 'Đã hủy',
    failed: 'Lỗi',
  };
  return labels[status ?? ''] ?? status ?? 'Không rõ';
}

function workTaskUrl(task: NonNullable<StaffWorkloadItem['tasks']>[number], miniApps: MiniAppCatalog[]) {
  const catalog = miniApps.find(app => app.statusDomain === task.kind || app.appKey === task.kind);
  const configured = catalog?.metadata?.adminPath || catalog?.ui?.adminPath;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  if (task.kind === 'food_order') return '/restaurant';
  if (task.kind === 'laundry_order') return '/laundry';
  if (task.kind === 'transport_request') return '/transport';
  if (task.kind === 'maintenance_ticket') return '/maintenance';
  return `/service-submissions?search=${task.id}`;
}

function serviceSubmissionDueAt(submission: ServiceSubmission) {
  const payload = submission.payload ?? {};
  const fieldByRole = (role: string) => submission.service?.formSchema?.find((item: any) => item?.role === role)?.key;
  const dateValue = payload[fieldByRole('service_date') ?? ''] ?? payload.serviceDate ?? payload.date ?? payload.bookingDate ?? payload.pickupDate ?? payload.tourDate;
  const timeValue = payload[fieldByRole('service_time') ?? ''] ?? payload.serviceTime ?? payload.time ?? payload.bookingTime ?? payload.pickupTime ?? payload.tourTime;
  if (timeValue) {
    const timeText = String(timeValue);
    if (/^\d{4}-\d{2}-\d{2}T/.test(timeText)) return timeText;
    if (/^\d{1,2}:\d{2}$/.test(timeText)) {
      const dateText = dateValue ? String(dateValue) : new Date(submission.submittedAt ?? submission.createdAt).toISOString().slice(0, 10);
      return `${dateText}T${timeText}:00`;
    }
  }
  const responseDueMin = Number(submission.service?.metadata?.sla?.responseDueMin ?? 0);
  if (responseDueMin <= 0) return undefined;
  return new Date(new Date(submission.submittedAt ?? submission.createdAt).getTime() + responseDueMin * 60_000).toISOString();
}

function ensureBreakdown(map: Map<string, BreakdownMetric>, key: string, label: string) {
  const current = map.get(key);
  if (current) return current;
  const next = { key, label, total: 0, warning: 0, overdue: 0, unassigned: 0 };
  map.set(key, next);
  return next;
}

function applyBreakdown(metric: BreakdownMetric, task: SupervisorTask) {
  const state = slaState(task.dueAt);
  metric.total += 1;
  if (!task.userId) metric.unassigned += 1;
  if (state === 'warning') metric.warning += 1;
  if (state === 'overdue') metric.overdue += 1;
}

export default function SupervisorPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [miniApps, setMiniApps] = useState<MiniAppCatalog[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [department, setDepartment] = useState('all');
  const [submissions, setSubmissions] = useState<ServiceSubmission[]>([]);
  const [workload, setWorkload] = useState<StaffWorkloadItem[]>([]);
  const [availability, setAvailability] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    Promise.all([hotelApi.list(), hotelApi.listDepartmentCatalogs(), hotelApi.listMiniAppCatalogs().catch(() => ({ data: [] }))])
      .then(([hotelRes, departmentRes, miniAppRes]) => {
        const hotelRows = Array.isArray(hotelRes.data) ? hotelRes.data : [];
        setHotels(hotelRows);
        setHotelSlug(current => current || hotelRows[0]?.slug || '');
        setDepartments(Array.isArray(departmentRes.data) ? departmentRes.data.filter((item: DepartmentCatalog) => item.enabled) : []);
        setMiniApps(Array.isArray(miniAppRes.data) ? miniAppRes.data.filter((item: MiniAppCatalog) => item.enabled !== false) : []);
      })
      .catch((err: any) => setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tải được cấu hình', type: 'error' }));
  }, []);

  useEffect(() => {
    if (hotelSlug) void load();
  }, [hotelSlug, department]);

  async function load() {
    if (!hotelSlug) return;
    setLoading(true);
    try {
      const departmentParam = department !== 'all' ? department : undefined;
      const [submissionRes, workloadRes, availabilityRes] = await Promise.all([
        hotelApi.serviceSubmissions(hotelSlug),
        hotelApi.listStaffWorkload(hotelSlug, departmentParam).catch(() => ({ data: [] })),
        hotelApi.listStaffAvailability(hotelSlug, departmentParam).catch(() => ({ data: [] })),
      ]);
      setSubmissions(Array.isArray(submissionRes.data) ? submissionRes.data : []);
      setWorkload(Array.isArray(workloadRes.data) ? workloadRes.data : []);
      setAvailability(Array.isArray(availabilityRes.data) ? availabilityRes.data : []);
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không tải được supervisor view', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  const filteredSubmissions = useMemo(() => submissions.filter(submission => {
    if (!isActiveSubmission(submission)) return false;
    if (department === 'all') return true;
    return serviceDepartments(submission).includes(department);
  }), [department, submissions]);

  const assignedMiniAppTasks = useMemo<SupervisorTask[]>(() => workload.flatMap(item => (item.tasks ?? [])
    .filter(task => task.kind !== 'service_submission' && !ENDED_TASK_STATUSES.includes(task.status))
    .map(task => ({
      id: task.id,
      source: 'miniapp' as const,
      kind: task.kind,
      title: task.title,
      status: task.status,
      departments: task.departmentKeys?.length ? task.departmentKeys : ['all'],
      serviceKey: task.kind,
      serviceLabel: workTaskKindLabel(task.kind, miniApps),
      userId: item.membership.userId,
      userLabel: actorLabel(item),
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      dueAt: task.dueAt,
      note: task.note,
      url: workTaskUrl(task, miniApps),
    }))), [miniApps, workload]);

  const supervisorTasks = useMemo<SupervisorTask[]>(() => [
    ...filteredSubmissions.map(submission => ({
      id: submission.id,
      source: 'service' as const,
      kind: 'service_submission' as const,
      title: serviceName(submission),
      status: submission.status,
      departments: serviceDepartments(submission),
      serviceKey: submission.service?.catalogKey || submission.service?.serviceKey || submission.serviceId,
      serviceLabel: serviceName(submission),
      userId: submission.assignedUserId,
      userLabel: submission.assignedUserName || submission.assignedUserId,
      createdAt: submission.submittedAt ?? submission.createdAt,
      updatedAt: submission.updatedAt,
      dueAt: serviceSubmissionDueAt(submission),
      note: submission.internalNote,
      url: `/service-submissions?hotel=${submission.hotelId}&search=${submission.id}`,
    })),
    ...assignedMiniAppTasks,
  ], [assignedMiniAppTasks, filteredSubmissions]);

  const breakdown = useMemo(() => {
    const byDepartment = new Map<string, BreakdownMetric>();
    const byService = new Map<string, BreakdownMetric>();
    const byUser = new Map<string, BreakdownMetric>();
    supervisorTasks.forEach(task => {
      task.departments.forEach(key => applyBreakdown(ensureBreakdown(byDepartment, key, key), task));
      applyBreakdown(ensureBreakdown(byService, task.serviceKey, task.serviceLabel), task);
      applyBreakdown(ensureBreakdown(byUser, task.userId || 'unassigned', task.userLabel || 'Chưa có người nhận'), task);
    });
    const sortRows = (rows: BreakdownMetric[]) => rows.sort((a, b) => b.overdue - a.overdue || b.warning - a.warning || b.total - a.total);
    return {
      byDepartment: sortRows(Array.from(byDepartment.values())),
      byService: sortRows(Array.from(byService.values())),
      byUser: sortRows(Array.from(byUser.values())),
    };
  }, [supervisorTasks]);

  const unassigned = filteredSubmissions.filter(isUnassigned);
  const staleUnassigned = unassigned.filter(item => isOld(item, 15));
  const longProcessing = filteredSubmissions.filter(item => ['acknowledged', 'processing', 'sent'].includes(item.status) && isOld(item, 60));
  const warningTasks = supervisorTasks.filter(task => slaState(task.dueAt) === 'warning');
  const overdueTasks = supervisorTasks.filter(task => slaState(task.dueAt) === 'overdue');
  const longRunningTasks = supervisorTasks.filter(task => !['submitted'].includes(task.status) && isTaskOld(task, 60));
  const urgentTasks = [
    ...supervisorTasks.filter(task => slaState(task.dueAt) === 'overdue'),
    ...supervisorTasks.filter(task => slaState(task.dueAt) === 'warning'),
    ...supervisorTasks.filter(task => !task.userId && isTaskOld(task, 15)),
    ...supervisorTasks.filter(task => task.userId && !['submitted'].includes(task.status) && isTaskOld(task, 60)),
  ].filter((task, index, rows) => rows.findIndex(item => `${item.source}:${item.id}` === `${task.source}:${task.id}`) === index);
  const unavailableStaff = workload.filter(item => ['busy', 'off_soon', 'offwork'].includes(item.availability?.status ?? ''));
  const openTotal = supervisorTasks.length;
  const pendingOffworkRequests = availability.filter((item: any) => item.pendingOverride?.statusOverride === 'offwork');

  async function decideOffworkRequest(item: any, decision: 'approved' | 'rejected') {
    if (!hotelSlug || !item?.userId || !item?.pendingOverride?.id) return;
    const managerNote = window.prompt(decision === 'approved' ? 'Ghi chú duyệt Offwork (nếu có)' : 'Lý do từ chối Offwork') || undefined;
    if (decision === 'rejected' && !managerNote) return;
    setLoading(true);
    try {
      await hotelApi.decideStaffOffworkRequest(hotelSlug, item.userId, item.pendingOverride.id, {
        department: item.pendingOverride.departmentKey || item.departmentKey || 'all',
        decision,
        managerNote,
      });
      setToast({ msg: decision === 'approved' ? 'Đã duyệt Offwork' : 'Đã từ chối Offwork', type: 'success' });
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? err.message ?? 'Không xử lý được yêu cầu Offwork', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Supervisor View</h1>
          <p className="text-sm text-gray-500">Màn giám sát việc đang mở, workload nhân viên và cảnh báo cần quản lý can thiệp.</p>
        </div>
        <Button variant="outline" onClick={load} loading={loading}>
          <RefreshCw className="h-4 w-4" /> Làm mới
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-3 pt-4 md:grid-cols-2">
          <div>
            <Label>Khách sạn</Label>
            <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)}>
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>Bộ phận</Label>
            <Select value={department} onChange={e => setDepartment(e.target.value)}>
              <option value="all">Tất cả bộ phận</option>
              {departments.map(item => (
                <option key={item.departmentKey} value={item.departmentKey}>{pickLocalizedText(item.name)} ({item.departmentKey})</option>
              ))}
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-4">
        <Metric title="Việc đang mở" value={openTotal} icon={<ShieldCheck className="h-5 w-5" />} />
        <Metric title="Chưa nhận" value={unassigned.length} icon={<Users className="h-5 w-5" />} danger={unassigned.length > 0} />
        <Metric title="Sắp quá SLA" value={warningTasks.length} icon={<Clock3 className="h-5 w-5" />} danger={warningTasks.length > 0} />
        <Metric title="Đã quá SLA" value={overdueTasks.length} icon={<AlertTriangle className="h-5 w-5" />} danger={overdueTasks.length > 0} />
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Metric title="Quá 15 phút chưa nhận" value={staleUnassigned.length} icon={<AlertTriangle className="h-5 w-5" />} danger={staleUnassigned.length > 0} />
        <Metric title="Xử lý trên 60 phút" value={longRunningTasks.length} icon={<Clock3 className="h-5 w-5" />} danger={longRunningTasks.length > 0} />
        <Metric title="Nhân sự bận/sắp nghỉ/off" value={unavailableStaff.length} icon={<UserCog className="h-5 w-5" />} danger={unavailableStaff.length > 0} />
        <Metric title="Offwork chờ duyệt" value={pendingOffworkRequests.length} icon={<Users className="h-5 w-5" />} danger={pendingOffworkRequests.length > 0} />
      </div>

      <Card className={pendingOffworkRequests.length > 0 ? 'border-orange-200 bg-orange-50/40' : ''}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserCog className="h-5 w-5 text-orange-600" /> Yêu cầu Offwork chờ duyệt
          </CardTitle>
        </CardHeader>
        <CardContent>
          {pendingOffworkRequests.length === 0 ? (
            <Empty text="Không có yêu cầu Offwork đang chờ duyệt." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {pendingOffworkRequests.map((item: any) => (
                <div key={item.pendingOverride.id} className="rounded-2xl border border-orange-200 bg-white p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="font-semibold text-gray-900">{item.user?.displayName || item.user?.username || item.userId}</p>
                      <p className="mt-1 text-sm text-gray-600">{item.departmentKey || 'all'} · {formatTime(item.pendingOverride.createdAt)}</p>
                      {item.pendingOverride.reason && (
                        <p className="mt-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-800">Lý do: {item.pendingOverride.reason}</p>
                      )}
                    </div>
                    <Badge variant="warning">Chờ duyệt</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button onClick={() => decideOffworkRequest(item, 'approved')} loading={loading}>Duyệt Offwork</Button>
                    <Button variant="outline" onClick={() => decideOffworkRequest(item, 'rejected')} loading={loading}>Từ chối</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" /> Cần quản lý để ý
            </CardTitle>
          </CardHeader>
          <CardContent>
            {urgentTasks.length === 0 ? (
              <Empty text="Chưa có việc nóng theo bộ lọc hiện tại." />
            ) : (
              <div className="space-y-3">
                {urgentTasks.slice(0, 12).map(item => (
                  <div key={`${item.source}-${item.id}`} className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                      <div>
                        <p className="font-semibold text-gray-900">{item.title}</p>
                        <p className="mt-1 text-sm text-gray-600">
                          {item.userLabel || 'Chưa có người nhận'} · {formatTime(item.createdAt)}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Badge variant={!item.userId ? 'warning' : 'info'}>{workTaskStatusLabel(item.status)}</Badge>
                          {slaState(item.dueAt) !== 'none' && <Badge variant={slaState(item.dueAt) === 'overdue' ? 'danger' : 'warning'}>{slaState(item.dueAt) === 'overdue' ? 'Quá SLA' : 'Sắp quá SLA'}</Badge>}
                          {item.dueAt && <Badge variant="gray">Hạn {formatTime(item.dueAt)}</Badge>}
                          {item.departments.map(key => <Badge key={key} variant="gray">{key}</Badge>)}
                        </div>
                      </div>
                      <Link className="text-sm font-semibold text-indigo-700 hover:underline" href={item.url}>
                        Mở xử lý
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCog className="h-5 w-5" /> Workload nhân viên
            </CardTitle>
          </CardHeader>
          <CardContent>
            {workload.length === 0 ? (
              <Empty text="Chưa có dữ liệu workload." />
            ) : (
              <div className="space-y-3">
                {workload
                  .slice()
                  .sort((a, b) => b.openCount - a.openCount)
                  .map(item => (
                    <div key={`${item.membership.hotelId}-${item.membership.userId}`} className="rounded-2xl border border-gray-200 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-gray-900">{actorLabel(item)}</p>
                          <p className="mt-1 text-xs text-gray-500">{item.membership.departmentKeys?.join(', ') || 'all'}</p>
                        </div>
                        <Badge variant={availabilityVariant(item.availability?.status)}>{availabilityLabel(item.availability?.status)}</Badge>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                        <div className="rounded-xl bg-gray-50 p-3">
                          <p className="text-gray-500">Việc mở</p>
                          <p className="text-xl font-bold text-gray-900">{item.openCount}</p>
                        </div>
                        <div className="rounded-xl bg-gray-50 p-3">
                          <p className="text-gray-500">Điểm tải</p>
                          <p className="text-xl font-bold text-gray-900">{item.score}</p>
                        </div>
                      </div>
                      {item.warning && <p className="mt-2 text-xs text-amber-700">{item.warning}</p>}
                      {(item.tasks ?? []).length > 0 && (
                        <div className="mt-3 space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Việc đang nhận</p>
                          {(item.tasks ?? []).slice(0, 5).map(task => (
                            <Link key={`${task.kind}-${task.id}`} href={workTaskUrl(task, miniApps)} className="block rounded-xl border border-gray-100 bg-gray-50 p-3 transition hover:border-indigo-200 hover:bg-indigo-50">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-gray-900">{task.title}</p>
                                  <p className="mt-1 text-xs text-gray-500">
                                    {workTaskKindLabel(task.kind, miniApps)} {task.code ? `· ${task.code}` : ''} · cập nhật {formatTime(task.updatedAt)}
                                  </p>
                                  {task.note && <p className="mt-1 line-clamp-2 text-xs text-gray-600">{task.note}</p>}
                                </div>
                                <Badge variant="info">{workTaskStatusLabel(task.status)}</Badge>
                              </div>
                            </Link>
                          ))}
                          {(item.tasks ?? []).length > 5 && (
                            <p className="text-xs text-gray-500">Còn {(item.tasks ?? []).length - 5} việc khác.</p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <BreakdownCard title="Theo bộ phận" rows={breakdown.byDepartment} />
        <BreakdownCard title="Theo dịch vụ / mini-app" rows={breakdown.byService} />
        <BreakdownCard title="Theo nhân sự" rows={breakdown.byUser} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Trạng thái nhân sự ({availability.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {availability.length === 0 ? (
            <Empty text="Chưa có dữ liệu trạng thái nhân sự." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {availability.map((item: any, index) => (
                <div key={`${item.userId ?? index}-${item.departmentKey ?? 'all'}`} className="rounded-2xl border border-gray-200 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-gray-900">{item.user?.displayName || item.user?.username || item.userId}</p>
                      <p className="mt-1 text-xs text-gray-500">{item.departmentKey || 'all'}</p>
                    </div>
                    <Badge variant={availabilityVariant(item.status)}>{availabilityLabel(item.status)}</Badge>
                  </div>
                  <p className="mt-3 text-sm text-gray-600">
                    On {item.effective?.onTime ?? '—'} · Off {item.effective?.offTime ?? '—'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

function Metric({ title, value, icon, danger }: { title: string; value: number; icon: ReactNode; danger?: boolean }) {
  return (
    <Card className={danger ? 'border-amber-200 bg-amber-50/50' : ''}>
      <CardContent className="flex items-center gap-4 pt-4">
        <div className={danger ? 'rounded-2xl bg-amber-100 p-3 text-amber-700' : 'rounded-2xl bg-indigo-100 p-3 text-indigo-700'}>{icon}</div>
        <div>
          <p className="text-sm text-gray-500">{title}</p>
          <p className="text-2xl font-bold text-gray-900">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function BreakdownCard({ title, rows }: { title: string; rows: BreakdownMetric[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <Empty text="Chưa có dữ liệu." />
        ) : (
          <div className="space-y-2">
            {rows.slice(0, 10).map(row => (
              <div key={row.key} className="rounded-2xl border border-gray-100 bg-white p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-gray-900" title={row.label}>{row.label}</p>
                    <p className="mt-1 text-xs text-gray-500">Chưa nhận: {row.unassigned}</p>
                  </div>
                  <Badge variant={row.overdue > 0 ? 'danger' : row.warning > 0 ? 'warning' : 'gray'}>{row.total} việc</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge variant={row.warning > 0 ? 'warning' : 'gray'}>Sắp SLA {row.warning}</Badge>
                  <Badge variant={row.overdue > 0 ? 'danger' : 'gray'}>Quá SLA {row.overdue}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-xl bg-gray-50 p-8 text-center text-sm text-gray-500">{text}</div>;
}
