'use client';

import { Fragment, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { hotelApi, type HotelUserMembership, type StaffWorkloadItem } from '@/api/client';
import type { Hotel, LocalizedText, ServiceRegistry, ServiceSubmission, ServiceSubmissionStatus } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { CheckCircle2, Clock3, ClipboardList, Download, RefreshCw, Search, Send, UserPlus, XCircle } from 'lucide-react';
import { formatDate } from '@/lib/utils';

type SortMode = 'newest' | 'oldest' | 'hotel' | 'service' | 'status';
type OperationTab = 'all' | 'submitted' | 'processing' | 'needs_action' | 'due_soon' | 'overdue' | 'completed_today';
type AssignmentFilter = 'all' | 'assigned' | 'unassigned';
type SubmissionStatusFilter = { value: ServiceSubmissionStatus; label: string; count?: number };
type SubmissionServiceFilter = Pick<ServiceRegistry, 'id' | 'hotelId' | 'serviceKey' | 'catalogKey' | 'name' | 'enabled' | 'priority'> & { count?: number };
type ServicePlaybook = {
  summary?: string;
  checklist?: Array<{ key?: string; label?: string }>;
  warnings?: string[];
  completionNoteTemplate?: string;
};
type DeadlineState = {
  label: string;
  variant: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'gray';
  timeText?: string;
  dueAt?: number;
};

const STATUS_META: Record<string, { label: string; variant: 'default' | 'success' | 'warning' | 'danger' | 'info' | 'gray'; icon?: any }> = {
  draft: { label: 'Nháp', variant: 'gray' },
  submitted: { label: 'Mới gửi', variant: 'info', icon: Send },
  acknowledged: { label: 'Đã nhận', variant: 'warning', icon: Clock3 },
  processing: { label: 'Đang xử lý', variant: 'default', icon: RefreshCw },
  completed: { label: 'Hoàn tất', variant: 'success', icon: CheckCircle2 },
  sent: { label: 'Đã gửi đi', variant: 'success' },
  failed: { label: 'Lỗi', variant: 'danger', icon: XCircle },
  cancelled: { label: 'Đã hủy', variant: 'gray', icon: XCircle },
};

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function formatPayloadValue(value: any) {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function csvEscape(value: any) {
  const text = formatPayloadValue(value).replace(/"/g, '""');
  return `"${text}"`;
}

function localDateValue(value?: string) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function getRoleValue(submission: ServiceSubmission, service: ServiceRegistry | undefined, role: string) {
  const field = service?.formSchema?.find(item => item.role === role);
  if (field?.key && submission.payload?.[field.key] !== undefined) return submission.payload[field.key];
  const fallbackKeys: Record<string, string[]> = {
    guest_name: ['guestName', 'guest_name', 'name', 'customerName'],
    room_number: ['roomNumber', 'room', 'room_no'],
    service_date: ['serviceDate', 'date', 'bookingDate', 'pickupDate'],
    service_time: ['serviceTime', 'time', 'bookingTime', 'pickupTime'],
  };
  const fallbackKey = (fallbackKeys[role] ?? []).find(key => submission.payload?.[key] !== undefined);
  return fallbackKey ? submission.payload[fallbackKey] : undefined;
}

function parseServiceTime(submission: ServiceSubmission, service: ServiceRegistry | undefined) {
  const rawDate = getRoleValue(submission, service, 'service_date');
  const rawTime = getRoleValue(submission, service, 'service_time');
  if (!rawTime) return null;
  const timeText = String(rawTime);
  if (/^\d{4}-\d{2}-\d{2}T/.test(timeText)) {
    const parsed = new Date(timeText).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }
  const dateText = rawDate ? String(rawDate) : new Date(submission.submittedAt ?? submission.createdAt).toISOString().slice(0, 10);
  const normalizedTime = /^\d{1,2}:\d{2}$/.test(timeText) ? timeText : '';
  if (!normalizedTime) return null;
  const parsed = new Date(`${dateText}T${normalizedTime}:00`).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function getDeadlineState(submission: ServiceSubmission, service: ServiceRegistry | undefined): DeadlineState {
  const metadata = service?.metadata ?? {};
  const sla = metadata.sla ?? {};
  const slaEnabled = sla.enabled !== false;
  if (slaEnabled && submission.status === 'submitted' && Number(sla.responseDueMin) > 0) {
    const submittedAt = localDateValue(submission.submittedAt ?? submission.createdAt);
    const responseDueAt = submittedAt + Number(sla.responseDueMin) * 60_000;
    const diffMin = Math.round((responseDueAt - Date.now()) / 60000);
    const timeText = new Date(responseDueAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
    if (diffMin < 0) return { label: `Quá hạn phản hồi ${Math.abs(diffMin)} phút`, variant: 'danger', timeText, dueAt: responseDueAt };
    if (diffMin <= Math.max(1, Math.min(5, Number(sla.responseDueMin)))) return { label: `Sắp quá hạn phản hồi (${diffMin} phút)`, variant: 'warning', timeText, dueAt: responseDueAt };
    return { label: `Chờ phản hồi (${diffMin} phút)`, variant: 'info', timeText, dueAt: responseDueAt };
  }
  const requiresServiceTime = metadata.requiresServiceTime !== false;
  const dueAt = parseServiceTime(submission, service);
  if (!dueAt) {
    return requiresServiceTime
      ? { label: 'Thiếu giờ phục vụ', variant: 'gray' }
      : { label: 'Không hẹn giờ', variant: 'gray' };
  }
  const warningBeforeMin = Number(sla.warningBeforeServiceMin ?? metadata.warningBeforeMin ?? 30);
  const urgentBeforeMin = Number(sla.urgentBeforeServiceMin ?? metadata.urgentBeforeMin ?? 10);
  const overdueAfterMin = Number(sla.overdueAfterServiceMin ?? metadata.overdueAfterMin ?? 0);
  const diffMin = Math.round((dueAt - Date.now()) / 60000);
  const terminal = ['completed', 'cancelled', 'failed'].includes(submission.status);
  const timeText = new Date(dueAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  if (terminal) return { label: 'Đã kết thúc', variant: 'success', timeText, dueAt };
  if (diffMin < -overdueAfterMin) return { label: `Quá hạn ${Math.abs(diffMin)} phút`, variant: 'danger', timeText, dueAt };
  if (diffMin <= urgentBeforeMin) return { label: diffMin <= 0 ? 'Đến hạn phục vụ' : `Còn ${diffMin} phút`, variant: 'warning', timeText, dueAt };
  if (diffMin <= warningBeforeMin) return { label: `Sắp tới hạn (${diffMin} phút)`, variant: 'warning', timeText, dueAt };
  return { label: `Còn ${diffMin} phút`, variant: 'info', timeText, dueAt };
}

function isTerminalStatus(status: string) {
  return ['completed', 'cancelled'].includes(status);
}

function isCompletedToday(submission: ServiceSubmission) {
  if (submission.status !== 'completed') return false;
  const value = submission.submittedAt ?? submission.createdAt;
  if (!value) return false;
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
}

function formatAssignment(submission: ServiceSubmission) {
  return submission.assignedUserName
    || submission.assignedUserId
    || submission.assignedDepartmentKey
    || '—';
}

function serviceFilterKey(service: ServiceRegistry | SubmissionServiceFilter | undefined, fallbackId = '') {
  return service?.catalogKey || service?.serviceKey || fallbackId;
}

function serviceDepartments(service: ServiceRegistry | undefined) {
  return Array.from(new Set([service?.departmentKey, ...(service?.departmentKeys ?? [])].filter(Boolean)));
}

function servicePlaybook(service: ServiceRegistry | undefined): ServicePlaybook | null {
  const playbook = service?.metadata?.playbook;
  if (!playbook || typeof playbook !== 'object') return null;
  const hasContent = Boolean(
    playbook.summary
    || playbook.completionNoteTemplate
    || playbook.checklist?.length
    || playbook.warnings?.length,
  );
  return hasContent ? playbook : null;
}

function ServiceSubmissionsContent() {
  const searchParams = useSearchParams();
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selectedHotel, setSelectedHotel] = useState('all');
  const [selectedService, setSelectedService] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [operationTab, setOperationTab] = useState<OperationTab>('all');
  const [assignmentFilter, setAssignmentFilter] = useState<AssignmentFilter>('all');
  const [assignedUserFilter, setAssignedUserFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [servicesByHotel, setServicesByHotel] = useState<Record<string, ServiceRegistry[]>>({});
  const [filterServices, setFilterServices] = useState<SubmissionServiceFilter[]>([]);
  const [filterStatuses, setFilterStatuses] = useState<SubmissionStatusFilter[]>([]);
  const [submissions, setSubmissions] = useState<ServiceSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const [updatingId, setUpdatingId] = useState('');
  const [assigningSubmission, setAssigningSubmission] = useState<ServiceSubmission | null>(null);
  const [hotelUsersBySlug, setHotelUsersBySlug] = useState<Record<string, HotelUserMembership[]>>({});
  const [staffWorkloadBySlug, setStaffWorkloadBySlug] = useState<Record<string, StaffWorkloadItem[]>>({});
  const [assignmentForm, setAssignmentForm] = useState({ userId: '', departmentKey: '', note: '' });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [workloadLoading, setWorkloadLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      load({ silent: true });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [autoRefresh]);

  useEffect(() => {
    const hotel = searchParams.get('hotel');
    const service = searchParams.get('service');
    const operation = searchParams.get('operation') as OperationTab | null;
    const status = searchParams.get('status');
    const assigned = searchParams.get('assigned') as AssignmentFilter | null;
    const assignedUserId = searchParams.get('assignedUserId');
    const department = searchParams.get('department');
    if (hotel) setSelectedHotel(hotel);
    if (service) setSelectedService(service);
    if (operation && ['all', 'submitted', 'processing', 'needs_action', 'due_soon', 'overdue', 'completed_today'].includes(operation)) setOperationTab(operation);
    if (status) setSelectedStatus(status);
    if (assigned && ['all', 'assigned', 'unassigned'].includes(assigned)) setAssignmentFilter(assigned);
    if (assignedUserId) setAssignedUserFilter(assignedUserId);
    if (department) setDepartmentFilter(department);
    if (searchParams.get('from')) setDateFrom(searchParams.get('from') ?? '');
    if (searchParams.get('to')) setDateTo(searchParams.get('to') ?? '');
    if (searchParams.get('search')) setSearch(searchParams.get('search') ?? '');
  }, [searchParams]);

  useEffect(() => {
    if (selectedHotel === 'all') return;
    refreshStaffWorkload(selectedHotel);
  }, [selectedHotel]);

  async function load(options: { silent?: boolean } = {}) {
    if (!options.silent) setLoading(true);
    try {
      const hotelsRes = await hotelApi.list();
      const hotelList: Hotel[] = Array.isArray(hotelsRes.data) ? hotelsRes.data : [];
      setHotels(hotelList);

      const servicePairs = await Promise.all(
        hotelList.map(async hotel => {
          const res = await hotelApi.listServices(hotel.slug).catch(() => ({ data: [] }));
          return [hotel.slug, Array.isArray(res.data) ? res.data : []] as const;
        }),
      );
      setServicesByHotel(Object.fromEntries(servicePairs));

      const metaRes = await hotelApi.serviceSubmissionMeta('all').catch(() => ({ data: { services: [], statuses: [] } }));
      setFilterServices(Array.isArray(metaRes.data?.services) ? metaRes.data.services : []);
      setFilterStatuses(Array.isArray(metaRes.data?.statuses) ? metaRes.data.statuses : []);

      const submissionLists = await Promise.all(
        hotelList.map(async hotel => {
          const res = await hotelApi.serviceSubmissions(hotel.slug).catch(() => ({ data: [] }));
          return Array.isArray(res.data) ? res.data : [];
        }),
      );
      setSubmissions(submissionLists.flat());
      setLastLoadedAt(new Date());
    } catch (err: any) {
      setToast({ msg: `Không tải được submissions: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      if (!options.silent) setLoading(false);
    }
  }

  const serviceById = useMemo(() => {
    const map = new Map<string, ServiceRegistry>();
    Object.values(servicesByHotel).flat().forEach(service => map.set(service.id, service));
    submissions.forEach(submission => {
      if (submission.service) map.set(submission.serviceId, submission.service);
    });
    return map;
  }, [servicesByHotel, submissions]);

  const hotelBySlug = useMemo(() => new Map(hotels.map(hotel => [hotel.slug, hotel])), [hotels]);

  const scopedSubmissions = useMemo(() => {
    return selectedHotel === 'all'
      ? submissions
      : submissions.filter(submission => submission.hotelId === selectedHotel);
  }, [selectedHotel, submissions]);

  const operationStats = useMemo(() => {
    return scopedSubmissions.reduce((acc, submission) => {
      const service = serviceById.get(submission.serviceId) ?? submission.service;
      const deadline = getDeadlineState(submission, service);
      if (submission.status === 'submitted') acc.submitted += 1;
      if (submission.status === 'failed') acc.failed += 1;
      if (['acknowledged', 'processing', 'sent'].includes(submission.status)) acc.processing += 1;
      if (!isTerminalStatus(submission.status) && deadline.variant === 'warning') acc.dueSoon += 1;
      if (!isTerminalStatus(submission.status) && deadline.variant === 'danger') acc.overdue += 1;
      if (isCompletedToday(submission)) acc.completedToday += 1;
      if (!isTerminalStatus(submission.status)) acc.open += 1;
      return acc;
    }, { submitted: 0, failed: 0, processing: 0, dueSoon: 0, overdue: 0, completedToday: 0, open: 0 });
  }, [scopedSubmissions, serviceById]);

  const visibleServices = useMemo(() => {
    if (selectedHotel !== 'all') return servicesByHotel[selectedHotel] ?? [];
    if (filterServices.length > 0) return filterServices;
    return Object.values(servicesByHotel).flat();
  }, [filterServices, selectedHotel, servicesByHotel]);

  const visibleStatuses = useMemo(() => {
    const counts = new Map<string, number>();
    scopedSubmissions.forEach(submission => counts.set(submission.status, (counts.get(submission.status) ?? 0) + 1));
    const merged = new Map<string, SubmissionStatusFilter>();
    filterStatuses.forEach(status => {
      merged.set(status.value, { ...status, count: counts.get(status.value) ?? status.count ?? 0 });
    });
    scopedSubmissions.forEach(submission => {
      if (!merged.has(submission.status)) {
        merged.set(submission.status, {
          value: submission.status,
          label: STATUS_META[submission.status]?.label ?? submission.status,
          count: counts.get(submission.status) ?? 0,
        });
      }
    });
    return Array.from(merged.values());
  }, [filterStatuses, scopedSubmissions]);

  const baseFiltered = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : Number.POSITIVE_INFINITY;

    return submissions.filter(submission => {
      if (selectedHotel !== 'all' && submission.hotelId !== selectedHotel) return false;
      if (selectedStatus !== 'all' && submission.status !== selectedStatus) return false;
      if (assignmentFilter === 'assigned' && !submission.assignedUserId && !submission.assignedDepartmentKey) return false;
      if (assignmentFilter === 'unassigned' && (submission.assignedUserId || submission.assignedDepartmentKey)) return false;
      if (assignedUserFilter && submission.assignedUserId !== assignedUserFilter) return false;
      const service = serviceById.get(submission.serviceId) ?? submission.service;
      if (departmentFilter) {
        const departments = new Set([submission.assignedDepartmentKey, ...serviceDepartments(service)].filter(Boolean));
        if (!departments.has(departmentFilter)) return false;
      }
      const deadline = getDeadlineState(submission, service);
      if (operationTab === 'submitted' && submission.status !== 'submitted') return false;
      if (operationTab === 'processing' && !['acknowledged', 'processing', 'sent'].includes(submission.status)) return false;
      if (operationTab === 'needs_action' && !['submitted', 'failed'].includes(submission.status)) return false;
      if (operationTab === 'due_soon' && (isTerminalStatus(submission.status) || deadline.variant !== 'warning')) return false;
      if (operationTab === 'overdue' && (isTerminalStatus(submission.status) || deadline.variant !== 'danger')) return false;
      if (operationTab === 'completed_today' && !isCompletedToday(submission)) return false;
      const submittedTime = localDateValue(submission.submittedAt ?? submission.createdAt);
      if (submittedTime < fromTime || submittedTime > toTime) return false;
      if (!normalizedSearch) return true;

      const serviceName = pickLocalizedText(service?.name).toLowerCase();
      const payloadText = JSON.stringify(submission.payload ?? {}).toLowerCase();
      return serviceName.includes(normalizedSearch)
        || payloadText.includes(normalizedSearch)
        || (submission.sessionId ?? '').toLowerCase().includes(normalizedSearch)
        || submission.hotelId.toLowerCase().includes(normalizedSearch);
    });
  }, [assignedUserFilter, assignmentFilter, dateFrom, dateTo, departmentFilter, operationTab, search, selectedHotel, selectedStatus, serviceById, submissions]);

  const serviceTabs = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    baseFiltered.forEach(submission => {
      const service = serviceById.get(submission.serviceId) ?? submission.service;
      const label = pickLocalizedText(service?.name) || service?.serviceKey || submission.serviceId;
      const id = serviceFilterKey(service, submission.serviceId);
      const current = map.get(id);
      map.set(id, {
        id,
        label,
        count: (current?.count ?? 0) + 1,
      });
    });
    return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [baseFiltered, serviceById]);

  const filtered = useMemo(() => {
    const rows = selectedService
      ? baseFiltered.filter(submission => {
        const service = serviceById.get(submission.serviceId) ?? submission.service;
        return serviceFilterKey(service, submission.serviceId) === selectedService;
      })
      : baseFiltered;

    return [...rows].sort((left, right) => {
      const leftService = pickLocalizedText((serviceById.get(left.serviceId) ?? left.service)?.name) || left.serviceId;
      const rightService = pickLocalizedText((serviceById.get(right.serviceId) ?? right.service)?.name) || right.serviceId;
      if (sortMode === 'oldest') return localDateValue(left.submittedAt ?? left.createdAt) - localDateValue(right.submittedAt ?? right.createdAt);
      if (sortMode === 'hotel') return left.hotelId.localeCompare(right.hotelId) || localDateValue(right.submittedAt ?? right.createdAt) - localDateValue(left.submittedAt ?? left.createdAt);
      if (sortMode === 'service') return leftService.localeCompare(rightService) || localDateValue(right.submittedAt ?? right.createdAt) - localDateValue(left.submittedAt ?? left.createdAt);
      if (sortMode === 'status') return left.status.localeCompare(right.status) || localDateValue(right.submittedAt ?? right.createdAt) - localDateValue(left.submittedAt ?? left.createdAt);
      return localDateValue(right.submittedAt ?? right.createdAt) - localDateValue(left.submittedAt ?? left.createdAt);
    });
  }, [baseFiltered, selectedService, serviceById, sortMode]);

  const payloadColumns = useMemo(() => {
    const keys: string[] = [];
    const seen = new Set<string>();
    filtered.forEach(submission => {
      Object.keys(submission.payload ?? {}).forEach(key => {
        if (!seen.has(key)) {
          seen.add(key);
          keys.push(key);
        }
      });
    });
    return keys;
  }, [filtered]);

  const selectedSubmissions = useMemo(() => {
    const selected = new Set(selectedIds);
    return submissions.filter(submission => selected.has(submission.id));
  }, [selectedIds, submissions]);

  const selectedHotelIds = useMemo(() => {
    return Array.from(new Set(selectedSubmissions.map(submission => submission.hotelId)));
  }, [selectedSubmissions]);

  const filteredIds = useMemo(() => filtered.map(submission => submission.id), [filtered]);
  const selectedFilteredCount = useMemo(() => filteredIds.filter(id => selectedIds.includes(id)).length, [filteredIds, selectedIds]);

  const counts = useMemo(() => {
    return scopedSubmissions.reduce<Record<string, number>>((acc, submission) => {
      acc[submission.status] = (acc[submission.status] ?? 0) + 1;
      return acc;
    }, {});
  }, [scopedSubmissions]);

  const statusOptions = useMemo(() => {
    const current = new Set(visibleStatuses.map(status => status.value));
    const preferred: ServiceSubmissionStatus[] = ['submitted', 'acknowledged', 'processing', 'completed', 'cancelled'];
    preferred.forEach(status => current.add(status));
    return Array.from(current).map(status => ({
      value: status,
      label: visibleStatuses.find(item => item.value === status)?.label ?? STATUS_META[status]?.label ?? status,
    }));
  }, [visibleStatuses]);

  const selectedHotelWorkload = useMemo(() => {
    return selectedHotel === 'all' ? [] : (staffWorkloadBySlug[selectedHotel] ?? []);
  }, [selectedHotel, staffWorkloadBySlug]);

  const workloadStats = useMemo(() => {
    return selectedHotelWorkload.reduce((acc, row) => {
      const status = row.availability?.status ?? 'unknown';
      if (['idle', 'available'].includes(status)) acc.available += 1;
      if (status === 'busy') acc.busy += 1;
      if (status === 'off_soon') acc.offSoon += 1;
      if (status === 'offwork') acc.offwork += 1;
      acc.open += Number(row.openCount ?? 0);
      return acc;
    }, { available: 0, busy: 0, offSoon: 0, offwork: 0, open: 0 });
  }, [selectedHotelWorkload]);

  function getPayloadColumnLabel(key: string) {
    if (!selectedService) return key;
    const service = Array.from(serviceById.values()).find(item => serviceFilterKey(item, item.id) === selectedService);
    const field = service?.formSchema?.find(item => item.key === key);
    const label = pickLocalizedText(field?.label);
    return label && label !== key ? `${label} (${key})` : key;
  }

  async function updateStatus(submission: ServiceSubmission, status: ServiceSubmissionStatus) {
    if (status === submission.status) return;
    const note = window.prompt('Ghi chú nội bộ cho lần đổi trạng thái này (không bắt buộc):') ?? undefined;
    setUpdatingId(submission.id);
    try {
      const res = await hotelApi.updateServiceSubmissionStatus(submission.hotelId, submission.id, status, note?.trim() || undefined);
      setSubmissions(prev => prev.map(item => item.id === submission.id ? res.data : item));
      setToast({ msg: `Đã chuyển sang "${STATUS_META[status]?.label ?? status}"`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Lỗi cập nhật trạng thái: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setUpdatingId('');
    }
  }

  function membershipLabel(row: HotelUserMembership) {
    const user = row.user;
    return user?.displayName || user?.username || user?.email || user?.phone || row.userId;
  }

  function activeHotelUsers(hotelId: string) {
    const workloadUsers = (staffWorkloadBySlug[hotelId] ?? [])
      .map(row => ({ ...row.membership, user: row.user ?? row.membership.user }))
      .filter(row => row.isActive && row.user?.isActive !== false);
    if (workloadUsers.length) return workloadUsers;
    return (hotelUsersBySlug[hotelId] ?? [])
      .filter(row => row.isActive && row.user?.isActive !== false)
      .sort((left, right) => membershipLabel(left).localeCompare(membershipLabel(right)));
  }

  function workloadForUser(hotelId: string, userId: string) {
    return (staffWorkloadBySlug[hotelId] ?? []).find(row => row.membership.userId === userId);
  }

  function workloadOptionLabel(hotelId: string, row: HotelUserMembership) {
    const workload = workloadForUser(hotelId, row.userId);
    if (!workload) return membershipLabel(row);
    const recommended = workload.recommended ? ' - Goi y' : '';
    return `${membershipLabel(row)}${recommended} - ${availabilityLabel(workload.availability?.status)} - ${workload.openCount} viec mo`;
  }

  function availabilityLabel(status?: string) {
    if (status === 'idle') return 'dang roi';
    if (status === 'available') return 'dang nhan viec';
    if (status === 'busy') return 'ban';
    if (status === 'off_soon') return 'sap nghi';
    if (status === 'offwork') return 'offwork';
    if (status === 'upcoming_on') return 'sap on';
    return 'chua ro';
  }

  async function ensureHotelUsers(hotelId: string) {
    if (hotelUsersBySlug[hotelId]) return hotelUsersBySlug[hotelId];
    const res = await hotelApi.listHotelUsers(hotelId);
    const rows = Array.isArray(res.data) ? res.data : [];
    setHotelUsersBySlug(prev => ({ ...prev, [hotelId]: rows }));
    return rows;
  }

  async function ensureStaffWorkload(hotelId: string, departmentKey?: string) {
    const res = await hotelApi.listStaffWorkload(hotelId, departmentKey);
    const rows = Array.isArray(res.data) ? res.data : [];
    setStaffWorkloadBySlug(prev => ({ ...prev, [hotelId]: rows }));
    return rows;
  }

  async function refreshStaffWorkload(hotelId: string) {
    setWorkloadLoading(true);
    try {
      await ensureStaffWorkload(hotelId);
    } catch (err: any) {
      setToast({ msg: `Không tải được workload: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setWorkloadLoading(false);
    }
  }

  async function openAssignModal(submission: ServiceSubmission) {
    setAssigningSubmission(submission);
    setAssignmentForm({
      userId: submission.assignedUserId ?? '',
      departmentKey: submission.assignedDepartmentKey ?? '',
      note: '',
    });
    try {
      const [rows, workloadRows] = await Promise.all([
        ensureHotelUsers(submission.hotelId),
        ensureStaffWorkload(submission.hotelId, submission.assignedDepartmentKey),
      ]);
      if (!submission.assignedUserId && rows.length === 1) {
        const onlyUser = rows[0];
        setAssignmentForm(current => ({
          ...current,
          userId: onlyUser.userId,
          departmentKey: current.departmentKey || onlyUser.departmentKeys?.[0] || '',
        }));
      } else if (!submission.assignedUserId) {
        const recommended = workloadRows.find(row => row.recommended);
        if (recommended) {
          setAssignmentForm(current => ({
            ...current,
            userId: recommended.membership.userId,
            departmentKey: current.departmentKey || recommended.membership.departmentKeys?.[0] || '',
          }));
        }
      }
    } catch (err: any) {
      setToast({ msg: `Không tải được danh sách user: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function saveAssignment() {
    if (!assigningSubmission) return;
    const users = activeHotelUsers(assigningSubmission.hotelId);
    const selectedUser = users.find(row => row.userId === assignmentForm.userId);
    setUpdatingId(assigningSubmission.id);
    try {
      const res = await hotelApi.assignServiceSubmission(assigningSubmission.hotelId, assigningSubmission.id, {
        assignedUserId: selectedUser?.userId || undefined,
        assignedUserName: selectedUser ? membershipLabel(selectedUser) : undefined,
        assignedDepartmentKey: assignmentForm.departmentKey || selectedUser?.departmentKeys?.[0] || undefined,
        note: assignmentForm.note.trim() || undefined,
      });
      setSubmissions(prev => prev.map(item => item.id === assigningSubmission.id ? res.data : item));
      setToast({ msg: 'Đã gán người xử lý', type: 'success' });
      setAssigningSubmission(null);
      setAssignmentForm({ userId: '', departmentKey: '', note: '' });
    } catch (err: any) {
      setToast({ msg: `Không gán được người xử lý: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setUpdatingId('');
    }
  }

  function toggleSelected(id: string, checked: boolean) {
    setSelectedIds(prev => checked ? Array.from(new Set([...prev, id])) : prev.filter(item => item !== id));
  }

  function toggleAllFiltered(checked: boolean) {
    setSelectedIds(prev => checked
      ? Array.from(new Set([...prev, ...filteredIds]))
      : prev.filter(id => !filteredIds.includes(id)));
  }

  async function openBulkAssignModal() {
    if (!selectedIds.length) return;
    if (selectedHotelIds.length !== 1) {
      setToast({ msg: 'Ch\u1ec9 c\u00f3 th\u1ec3 chuy\u1ec3n giao nhi\u1ec1u y\u00eau c\u1ea7u trong c\u00f9ng m\u1ed9t kh\u00e1ch s\u1ea1n.', type: 'error' });
      return;
    }
    setAssignmentForm({ userId: '', departmentKey: '', note: '' });
    setBulkAssignOpen(true);
    try {
      const [rows, workloadRows] = await Promise.all([
        ensureHotelUsers(selectedHotelIds[0]),
        ensureStaffWorkload(selectedHotelIds[0]),
      ]);
      if (rows.length === 1) {
        const onlyUser = rows[0];
        setAssignmentForm(current => ({
          ...current,
          userId: onlyUser.userId,
          departmentKey: current.departmentKey || onlyUser.departmentKeys?.[0] || '',
        }));
      } else {
        const recommended = workloadRows.find(row => row.recommended);
        if (recommended) {
          setAssignmentForm(current => ({
            ...current,
            userId: recommended.membership.userId,
            departmentKey: current.departmentKey || recommended.membership.departmentKeys?.[0] || '',
          }));
        }
      }
    } catch (err: any) {
      setToast({ msg: `Kh\u00f4ng t\u1ea3i \u0111\u01b0\u1ee3c danh s\u00e1ch user: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function saveBulkAssignment() {
    const hotelId = selectedHotelIds[0];
    if (!hotelId || selectedHotelIds.length !== 1) return;
    const users = activeHotelUsers(hotelId);
    const selectedUser = users.find(row => row.userId === assignmentForm.userId);
    setUpdatingId('bulk-assign');
    try {
      const res = await hotelApi.bulkAssignServiceSubmissions(hotelId, {
        submissionIds: selectedIds,
        assignedUserId: selectedUser?.userId || undefined,
        assignedUserName: selectedUser ? membershipLabel(selectedUser) : undefined,
        assignedDepartmentKey: assignmentForm.departmentKey || selectedUser?.departmentKeys?.[0] || undefined,
        note: assignmentForm.note.trim() || undefined,
      });
      const updated: ServiceSubmission[] = Array.isArray(res.data) ? res.data : [];
      const updatedById = new Map(updated.map(item => [item.id, item]));
      setSubmissions(prev => prev.map(item => updatedById.get(item.id) ?? item));
      setToast({ msg: `\u0110\u00e3 chuy\u1ec3n giao ${updated.length} y\u00eau c\u1ea7u`, type: 'success' });
      setBulkAssignOpen(false);
      setSelectedIds([]);
      setAssignmentForm({ userId: '', departmentKey: '', note: '' });
    } catch (err: any) {
      setToast({ msg: `Kh\u00f4ng chuy\u1ec3n giao \u0111\u01b0\u1ee3c: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setUpdatingId('');
    }
  }

  function exportCsv() {
    const headers = [
      ...(!selectedService ? ['service'] : []),
      'hotel',
      'submitted_at',
      'service_deadline',
      'source',
      'status',
      'internal_note',
      ...payloadColumns,
      'submission_id',
    ];
    const rows = filtered.map(submission => {
      const service = serviceById.get(submission.serviceId) ?? submission.service;
      return [
        ...(!selectedService ? [pickLocalizedText(service?.name) || service?.serviceKey || submission.serviceId] : []),
        hotelBySlug.get(submission.hotelId)?.name ?? submission.hotelId,
        submission.submittedAt ?? submission.createdAt,
        getDeadlineState(submission, service).label,
        submission.sourceApiKeyLabel ?? '',
        STATUS_META[submission.status]?.label ?? submission.status,
        submission.internalNote ?? '',
        ...payloadColumns.map(key => submission.payload?.[key]),
        submission.id,
      ].map(csvEscape).join(',');
    });
    const csv = ['\uFEFF' + headers.map(csvEscape).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `service-submissions-${Date.now()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Service Submissions</h1>
          <p className="text-sm text-gray-500 mt-1">Inbox vận hành cho các form dịch vụ khách đã gửi từ tablet.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={autoRefresh ? 'default' : 'outline'} onClick={() => setAutoRefresh(value => !value)}>
            Auto {autoRefresh ? 'ON' : 'OFF'}
          </Button>
          {lastLoadedAt && (
            <span className="text-xs text-gray-500">
              {lastLoadedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <Button variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download className="w-4 h-4" /> CSV
          </Button>
          <Button variant="outline" onClick={openBulkAssignModal} disabled={selectedIds.length === 0}>
            <UserPlus className="w-4 h-4" /> Chuy&#7875;n giao ({selectedIds.length})
          </Button>
          <Button variant="outline" onClick={() => load()} loading={loading}>
            <RefreshCw className="w-4 h-4" /> Làm mới
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-3">
        {[
          { key: 'submitted' as OperationTab, label: 'Mới gửi', value: operationStats.submitted, variant: 'info' as const, icon: Send },
          { key: 'processing' as OperationTab, label: 'Đang xử lý', value: operationStats.processing, variant: 'default' as const, icon: ClipboardList },
          { key: 'due_soon' as OperationTab, label: 'Sắp tới hạn', value: operationStats.dueSoon, variant: 'warning' as const, icon: Clock3 },
          { key: 'overdue' as OperationTab, label: 'Quá hạn', value: operationStats.overdue, variant: 'danger' as const, icon: XCircle },
          { key: 'completed_today' as OperationTab, label: 'Hoàn tất hôm nay', value: operationStats.completedToday, variant: 'success' as const, icon: CheckCircle2 },
        ].map(item => {
          const Icon = item.icon;
          return (
            <Card
              key={item.key}
              className={`cursor-pointer hover:border-indigo-200 ${operationTab === item.key ? 'border-indigo-300 bg-indigo-50/40' : ''}`}
              onClick={() => { setOperationTab(item.key); setSelectedStatus('all'); }}
            >
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <Badge variant={item.variant}>{item.label}</Badge>
                  <Icon className="w-4 h-4 text-gray-400" />
                </div>
                <p className="mt-3 text-2xl font-bold text-gray-900">{item.value}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {selectedHotel !== 'all' && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <CardTitle className="flex items-center gap-2">
                <UserPlus className="w-4 h-4" /> Workload nhân sự
              </CardTitle>
              <Button variant="outline" size="sm" onClick={() => refreshStaffWorkload(selectedHotel)} loading={workloadLoading}>
                <RefreshCw className="w-4 h-4" /> Tải lại workload
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-5 gap-3">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                <p className="text-xs text-gray-500">Nhân sự</p>
                <p className="mt-1 text-xl font-bold text-gray-900">{selectedHotelWorkload.length}</p>
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3">
                <p className="text-xs text-emerald-700">Sẵn sàng</p>
                <p className="mt-1 text-xl font-bold text-emerald-800">{workloadStats.available}</p>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50 p-3">
                <p className="text-xs text-amber-700">Bận</p>
                <p className="mt-1 text-xl font-bold text-amber-800">{workloadStats.busy}</p>
              </div>
              <div className="rounded-xl border border-orange-100 bg-orange-50 p-3">
                <p className="text-xs text-orange-700">Sắp nghỉ</p>
                <p className="mt-1 text-xl font-bold text-orange-800">{workloadStats.offSoon}</p>
              </div>
              <div className="rounded-xl border border-indigo-100 bg-indigo-50 p-3">
                <p className="text-xs text-indigo-700">Việc đang mở</p>
                <p className="mt-1 text-xl font-bold text-indigo-800">{workloadStats.open}</p>
              </div>
            </div>

            {selectedHotelWorkload.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 p-4 text-sm text-gray-500">
                Chưa có dữ liệu workload. Hãy kiểm tra user membership hoặc bấm tải lại.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {selectedHotelWorkload.slice(0, 6).map(row => {
                  const membership = row.membership;
                  const name = row.user?.displayName || row.user?.username || row.user?.email || row.user?.phone || membership.userId;
                  return (
                    <div key={membership.id} className={`rounded-xl border p-4 ${row.recommended ? 'border-emerald-200 bg-emerald-50/60' : 'border-gray-200 bg-white'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-semibold text-gray-900">{name}</p>
                          <p className="mt-1 text-xs text-gray-500">{membership.departmentKeys?.join(', ') || 'all'}</p>
                        </div>
                        {row.recommended && <Badge variant="success">Gợi ý</Badge>}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-gray-100 px-2 py-1 text-gray-700">{availabilityLabel(row.availability?.status)}</span>
                        <span className="rounded-full bg-indigo-100 px-2 py-1 text-indigo-700">{row.openCount} việc mở</span>
                        {row.warning && <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-700">Cảnh báo</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4" /> Danh sách đăng ký ({filtered.length})
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedHotel('all');
                setSelectedService('');
                setSelectedStatus('all');
                setSearch('');
                setDateFrom('');
                setDateTo('');
                setSortMode('newest');
                setOperationTab('all');
                setAssignmentFilter('all');
                setAssignedUserFilter('');
                setDepartmentFilter('');
              }}
            >
              Xóa lọc
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'all' as OperationTab, label: 'Tất cả' },
              { key: 'needs_action' as OperationTab, label: 'Cần xử lý' },
              { key: 'due_soon' as OperationTab, label: 'Sắp tới hạn' },
              { key: 'overdue' as OperationTab, label: 'Quá hạn' },
              { key: 'completed_today' as OperationTab, label: 'Hoàn tất hôm nay' },
            ].map(item => (
              <button
                key={item.key}
                type="button"
                onClick={() => { setOperationTab(item.key); setSelectedStatus('all'); }}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  operationTab === item.key ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[1.1fr_1.1fr_1fr_1.6fr] gap-3">
            <Select value={selectedHotel} onChange={event => { setSelectedHotel(event.target.value); setSelectedService(''); }}>
              <option value="all">Tất cả khách sạn</option>
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
            <Select value={selectedService} onChange={event => setSelectedService(event.target.value)}>
              <option value="">Tất cả dịch vụ</option>
              {visibleServices.map(service => (
                <option key={`${service.hotelId}-${service.id}`} value={serviceFilterKey(service, service.id)}>
                  {pickLocalizedText(service.name) || service.serviceKey}{Number((service as SubmissionServiceFilter).count ?? 0) > 1 ? ` (${(service as SubmissionServiceFilter).count})` : ''}
                </option>
              ))}
            </Select>
            <Select value={selectedStatus} onChange={event => { setSelectedStatus(event.target.value); setOperationTab('all'); }}>
              <option value="all">Tất cả trạng thái</option>
              {visibleStatuses.map(status => (
                <option key={status.value} value={status.value}>
                  {status.label}{status.count !== undefined ? ` (${status.count})` : ''}
                </option>
              ))}
            </Select>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm theo payload, session, khách sạn..." className="pl-9" />
            </div>
          </div>

          <div className="grid grid-cols-[1fr_1fr_1fr_1fr_1fr] gap-3">
            <Input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} title="Từ ngày" />
            <Input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} title="Đến ngày" />
            <Select value={sortMode} onChange={event => setSortMode(event.target.value as SortMode)}>
              <option value="newest">Mới nhất trước</option>
              <option value="oldest">Cũ nhất trước</option>
              <option value="hotel">Sắp xếp theo khách sạn</option>
              <option value="service">Sắp xếp theo dịch vụ</option>
              <option value="status">Sắp xếp theo trạng thái</option>
            </Select>
            <Select value={assignmentFilter} onChange={event => setAssignmentFilter(event.target.value as AssignmentFilter)}>
              <option value="all">Tất cả phân công</option>
              <option value="assigned">Đã gán</option>
              <option value="unassigned">Chưa gán</option>
            </Select>
            <Input value={assignedUserFilter} onChange={event => setAssignedUserFilter(event.target.value)} placeholder="Lọc theo User ID" />
          </div>

          <div className="grid grid-cols-[1fr_4fr] gap-3">
            <Input value={departmentFilter} onChange={event => setDepartmentFilter(event.target.value)} placeholder="Lọc theo department key" />
            <div className="rounded-xl border border-dashed border-gray-200 px-3 py-2 text-xs text-gray-500">
              Link từ báo cáo có thể tự điền User ID / department để drill-down nhanh.
            </div>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setSelectedService('')}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${!selectedService ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
            >
              Tất cả ({baseFiltered.length})
            </button>
            {serviceTabs.map(service => (
              <button
                key={service.id}
                onClick={() => setSelectedService(service.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${selectedService === service.id ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                {service.label} ({service.count})
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : filtered.length === 0 ? (
            <Empty message="Chưa có đăng ký dịch vụ phù hợp" />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="px-4 py-3 text-left">
                      <input
                        type="checkbox"
                        checked={filtered.length > 0 && selectedFilteredCount === filtered.length}
                        onChange={event => toggleAllFiltered(event.target.checked)}
                      />
                    </th>
                    {!selectedService && <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Dịch vụ</th>}
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Khách sạn</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Thời gian</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Hạn phục vụ</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Nguồn</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Người xử lý</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Trạng thái</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">Ghi chú nội bộ</th>
                    {payloadColumns.map(key => (
                      <th key={key} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 whitespace-nowrap">
                        {getPayloadColumnLabel(key)}
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {filtered.map(submission => {
                    const meta = STATUS_META[submission.status] ?? STATUS_META.submitted;
                    const hotel = hotelBySlug.get(submission.hotelId);
                    const service = serviceById.get(submission.serviceId) ?? submission.service;
                    const deadline = getDeadlineState(submission, service);
                    const playbook = servicePlaybook(service);
                    return (
                      <Fragment key={submission.id}>
                        <tr className="hover:bg-gray-50">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(submission.id)}
                              onChange={event => toggleSelected(submission.id, event.target.checked)}
                            />
                          </td>
                          {!selectedService && (
                            <td className="px-4 py-3 whitespace-nowrap font-medium text-gray-900">
                              {pickLocalizedText(service?.name) || service?.serviceKey || submission.serviceId}
                            </td>
                          )}
                          <td className="px-4 py-3 whitespace-nowrap text-gray-700">{hotel?.name ?? submission.hotelId}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-gray-600">{formatDate(submission.submittedAt ?? submission.createdAt)}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex flex-col gap-1">
                              <Badge variant={deadline.variant}>{deadline.label}</Badge>
                              {deadline.timeText && <span className="text-xs text-gray-400">{deadline.timeText}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-gray-700">
                            <div className="text-sm">{submission.sourceApiKeyLabel ?? '—'}</div>
                            {submission.sourceApiKeyType && <div className="text-xs text-gray-400">{submission.sourceApiKeyType}</div>}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-gray-700">
                            <div className="text-sm">{formatAssignment(submission)}</div>
                            {submission.assignedAt && <div className="text-xs text-gray-400">{formatDate(submission.assignedAt)}</div>}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap"><Badge variant={meta.variant}>{meta.label}</Badge></td>
                          <td className="px-4 py-3 max-w-[260px] truncate text-gray-700" title={submission.internalNote ?? ''}>
                            {submission.internalNote || '—'}
                          </td>
                          {payloadColumns.map(key => (
                            <td key={key} className="px-4 py-3 max-w-[240px] truncate text-gray-800" title={formatPayloadValue(submission.payload?.[key])}>
                              {formatPayloadValue(submission.payload?.[key])}
                            </td>
                          ))}
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => openAssignModal(submission)}
                                disabled={updatingId === submission.id}
                              >
                                <UserPlus className="w-4 h-4" /> Gán
                              </Button>
                              <Select
                                value={submission.status}
                                onChange={event => updateStatus(submission, event.target.value as ServiceSubmissionStatus)}
                                disabled={updatingId === submission.id || isTerminalStatus(submission.status)}
                                className="w-36"
                              >
                                {statusOptions.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                              </Select>
                            </div>
                          </td>
                        </tr>
                        {playbook && (
                          <tr className="bg-sky-50/40">
                            <td colSpan={payloadColumns.length + (selectedService ? 9 : 10)} className="px-4 py-3">
                              <div className="rounded-xl border border-sky-100 bg-white p-3 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge variant="info">Playbook</Badge>
                                  <span className="font-semibold text-gray-900">Hướng dẫn xử lý</span>
                                </div>
                                {playbook.summary && <p className="mt-2 text-gray-700">{playbook.summary}</p>}
                                {Boolean(playbook.checklist?.length) && (
                                  <ul className="mt-2 grid gap-1 md:grid-cols-2">
                                    {playbook.checklist?.map((step, stepIndex) => (
                                      <li key={`${submission.id}-pb-${step.key || stepIndex}`} className="flex gap-2 text-gray-700">
                                        <span className="text-sky-600">•</span>
                                        <span>{step.label || step.key}</span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {Boolean(playbook.warnings?.length) && (
                                  <div className="mt-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                                    {playbook.warnings?.join(' · ')}
                                  </div>
                                )}
                                {playbook.completionNoteTemplate && (
                                  <p className="mt-2 text-xs text-gray-500">Mẫu note: {playbook.completionNoteTemplate}</p>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {assigningSubmission && (() => {
        const users = activeHotelUsers(assigningSubmission.hotelId);
        const selectedUser = users.find(row => row.userId === assignmentForm.userId);
        const departments = Array.from(new Set([
          ...(selectedUser?.departmentKeys ?? []),
          assigningSubmission.assignedDepartmentKey,
        ].filter(Boolean) as string[]));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-gray-900">Gán người xử lý</h2>
                <p className="mt-1 text-sm text-gray-500">
                  Chọn user thuộc khách sạn {hotelBySlug.get(assigningSubmission.hotelId)?.name ?? assigningSubmission.hotelId}.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">User</label>
                  <Select
                    value={assignmentForm.userId}
                    onChange={event => {
                      const userId = event.target.value;
                      const user = users.find(row => row.userId === userId);
                      setAssignmentForm(current => ({
                        ...current,
                        userId,
                        departmentKey: user?.departmentKeys?.[0] ?? current.departmentKey,
                      }));
                    }}
                  >
                    <option value="">Chưa gán user cụ thể</option>
                    {users.map(row => (
                      <option key={row.id} value={row.userId}>
                        {workloadOptionLabel(assigningSubmission.hotelId, row)}
                      </option>
                    ))}
                  </Select>
                  {selectedUser && workloadForUser(assigningSubmission.hotelId, selectedUser.userId)?.warning && (
                    <p className="mt-1 text-xs text-amber-600">
                      Staff warning: {availabilityLabel(workloadForUser(assigningSubmission.hotelId, selectedUser.userId)?.availability?.status)}.
                    </p>
                  )}
                  {!users.length && (
                    <p className="mt-1 text-xs text-amber-600">Khách sạn này chưa có user active hoặc tài khoản hiện tại không có quyền xem user.</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Bộ phận xử lý</label>
                  <Select
                    value={assignmentForm.departmentKey}
                    onChange={event => setAssignmentForm(current => ({ ...current, departmentKey: event.target.value }))}
                  >
                    <option value="">Không gán bộ phận</option>
                    {departments.map(department => <option key={department} value={department}>{department}</option>)}
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Ghi chú audit</label>
                  <Input
                    value={assignmentForm.note}
                    onChange={event => setAssignmentForm(current => ({ ...current, note: event.target.value }))}
                    placeholder="VD: Giao lễ tân xử lý ngay"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setAssigningSubmission(null);
                    setAssignmentForm({ userId: '', departmentKey: '', note: '' });
                  }}
                >
                  Hủy
                </Button>
                <Button onClick={saveAssignment} loading={updatingId === assigningSubmission.id}>
                  Lưu gán xử lý
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {bulkAssignOpen && (() => {
        const hotelId = selectedHotelIds[0];
        const users = hotelId ? activeHotelUsers(hotelId) : [];
        const selectedUser = users.find(row => row.userId === assignmentForm.userId);
        const departments = Array.from(new Set((selectedUser?.departmentKeys ?? []).filter(Boolean)));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-gray-900">Chuy&#7875;n giao nhi&#7873;u y&#234;u c&#7847;u</h2>
                <p className="mt-1 text-sm text-gray-500">
                  &#272;ang ch&#7885;n {selectedIds.length} y&#234;u c&#7847;u trong kh&#225;ch s&#7841;n {hotelBySlug.get(hotelId)?.name ?? hotelId}.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">User</label>
                  <Select
                    value={assignmentForm.userId}
                    onChange={event => {
                      const userId = event.target.value;
                      const user = users.find(row => row.userId === userId);
                      setAssignmentForm(current => ({
                        ...current,
                        userId,
                        departmentKey: user?.departmentKeys?.[0] ?? current.departmentKey,
                      }));
                    }}
                  >
                    <option value="">Ch&#432;a g&#225;n user c&#7909; th&#7875;</option>
                    {users.map(row => (
                      <option key={row.id} value={row.userId}>
                        {workloadOptionLabel(hotelId, row)}
                      </option>
                    ))}
                  </Select>
                  {selectedUser && workloadForUser(hotelId, selectedUser.userId)?.warning && (
                    <p className="mt-1 text-xs text-amber-600">
                      Staff warning: {availabilityLabel(workloadForUser(hotelId, selectedUser.userId)?.availability?.status)}.
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">B&#7897; ph&#7853;n x&#7917; l&#253;</label>
                  <Select
                    value={assignmentForm.departmentKey}
                    onChange={event => setAssignmentForm(current => ({ ...current, departmentKey: event.target.value }))}
                  >
                    <option value="">Kh&#244;ng g&#225;n b&#7897; ph&#7853;n</option>
                    {departments.map(department => <option key={department} value={department}>{department}</option>)}
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Ghi ch&#250; audit</label>
                  <Input
                    value={assignmentForm.note}
                    onChange={event => setAssignmentForm(current => ({ ...current, note: event.target.value }))}
                    placeholder="VD: Chuy&#7875;n giao cho ca ti&#7871;p theo"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    setBulkAssignOpen(false);
                    setAssignmentForm({ userId: '', departmentKey: '', note: '' });
                  }}
                >
                  H&#7911;y
                </Button>
                <Button onClick={saveBulkAssignment} loading={updatingId === 'bulk-assign'}>
                  L&#432;u chuy&#7875;n giao
                </Button>
              </div>
            </div>
          </div>
        );
      })()}

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

export default function ServiceSubmissionsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center p-8"><Spinner /></div>}>
      <ServiceSubmissionsContent />
    </Suspense>
  );
}
