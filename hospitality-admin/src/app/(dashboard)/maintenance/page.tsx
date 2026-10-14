'use client';

import { useEffect, useMemo, useState } from 'react';
import { expenseApi, hotelApi, maintenanceApi } from '@/api/client';
import type { Hotel, LocalizedText, StatusCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { Activity, ChevronLeft, ChevronRight, ClipboardCheck, FileText, ImagePlus, Plus, RefreshCw, Save, Trash2, Wrench, X } from 'lucide-react';

type Tab = 'tickets' | 'worklog' | 'categories' | 'reports' | 'knowledge';
type MaintenanceCategory = { id: string; key: string; name: LocalizedText; description?: LocalizedText; enabled?: boolean; priority?: number };
type MaintenanceTicket = {
  id: string;
  ticketCode: string;
  categoryId?: string;
  title?: LocalizedText;
  description?: string;
  severity: string;
  locationType: string;
  roomNumber?: string;
  area?: string;
  assetCode?: string;
  reporterName?: string;
  reporterPhone?: string;
  status: string;
  assignedUserName?: string;
  assignedDepartmentKey?: string;
  responseDueAt?: string;
  completionDueAt?: string;
  respondedAt?: string;
  approvalStatus?: string;
  materials?: Array<Record<string, any>>;
  laborItems?: Array<Record<string, any>>;
  costSummary?: Record<string, any>;
  checklistState?: Record<string, any>;
  attachments?: Array<Record<string, any>>;
  metadata?: Record<string, any>;
  events?: MaintenanceEvent[];
  createdAt?: string;
  updatedAt?: string;
};
type MaintenanceEvent = {
  id: string;
  eventType: string;
  fromStatus?: string;
  toStatus?: string;
  stage?: string;
  actor?: string;
  note?: string;
  attachments?: Array<Record<string, any>>;
  materials?: Array<Record<string, any>>;
  laborItems?: Array<Record<string, any>>;
  cost?: Record<string, any>;
  approval?: Record<string, any>;
  checklist?: Record<string, any>;
  createdAt?: string;
};
type MaintenanceReport = {
  totalTickets: number;
  activeTickets: number;
  byStatus: Record<string, number>;
  bySeverity: Record<string, number>;
};
type MaintenanceMedia = { type?: string; url: string; publicId?: string; resourceType?: string; originalName?: string };
type ExpenseRecord = { id: string; sourceId: string; category: string; status: string; amount: string | number; currency?: string; itemName?: string; createdAt?: string };
type ExpenseApproval = { id: string; sourceId: string; status: string; amount: string | number; currency?: string; createdAt?: string };
type TicketExpenseSummary = { total: number; pending: number; approved: number; rejected: number; currency: string; hasPending: boolean; recordCount: number; approvalCount: number };
type MaintenanceKnowledgeCase = {
  id: string;
  hotelId: string;
  sourceTicketId: string;
  categoryId?: string;
  status: string;
  title?: LocalizedText;
  problemSummary?: string;
  symptoms?: string[];
  rootCause?: string;
  diagnosisSteps?: string[];
  solutionSteps?: string[];
  checklist?: Array<Record<string, any>>;
  tools?: Array<Record<string, any>>;
  materials?: Array<Record<string, any>>;
  safetyNotes?: string;
  estimatedTimeMinutes?: number;
  costRange?: Record<string, any>;
  applicability?: Record<string, any>;
  sourceSnapshot?: Record<string, any>;
  publications?: Array<Record<string, any>>;
  createdBy?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  publishedAt?: string;
  createdAt?: string;
  updatedAt?: string;
};
type KnowledgeEditForm = {
  titleVi: string;
  titleEn: string;
  problemSummary: string;
  symptoms: string;
  rootCause: string;
  diagnosisSteps: string;
  solutionSteps: string;
  checklist: string;
  tools: string;
  materials: string;
  safetyNotes: string;
  estimatedTimeMinutes: string;
};

const STATUSES = [
  'submitted', 'triaged', 'inspection_started', 'inspected', 'approval_required', 'approved', 'rejected',
  'accepted', 'inspecting', 'repair_started', 'waiting_parts', 'fixing', 'repaired', 'verification_required',
  'resolved', 'verified', 'completed', 'cancelled', 'cannot_access_room', 'duplicate', 'external_vendor_required', 'on_hold',
];
const STAGES = ['triage', 'inspection', 'approval', 'repair', 'parts', 'verification', 'completion', 'general'];
const SEVERITIES = ['low', 'medium', 'high', 'urgent'];
const LOCATION_TYPES = ['room', 'public_area', 'restaurant', 'back_of_house', 'other'];
const ENDED_TICKET_STATUSES = ['completed', 'cancelled', 'duplicate'];
const FALLBACK_ALLOWED_NEXT: Record<string, string[]> = {
  submitted: ['accepted', 'triaged', 'cancelled', 'duplicate'],
  triaged: ['accepted', 'inspection_started', 'inspecting', 'cancelled', 'duplicate'],
  accepted: ['inspection_started', 'inspecting', 'cannot_access_room', 'on_hold', 'cancelled'],
  inspection_started: ['inspecting', 'inspected', 'cannot_access_room', 'on_hold'],
  inspecting: ['inspected', 'approval_required', 'repair_started', 'waiting_parts', 'external_vendor_required', 'cannot_access_room', 'on_hold'],
  inspected: ['approval_required', 'approved', 'repair_started', 'waiting_parts', 'external_vendor_required', 'on_hold'],
  approval_required: ['approved', 'rejected'],
  approved: ['repair_started', 'waiting_parts', 'external_vendor_required'],
  rejected: ['inspecting', 'inspected', 'on_hold', 'cancelled'],
  waiting_parts: ['repair_started', 'fixing', 'external_vendor_required', 'on_hold'],
  external_vendor_required: ['waiting_parts', 'repair_started', 'fixing', 'on_hold'],
  repair_started: ['fixing', 'waiting_parts', 'on_hold'],
  fixing: ['repaired', 'resolved', 'waiting_parts', 'on_hold'],
  repaired: ['verification_required', 'resolved', 'verified'],
  resolved: ['verification_required', 'verified', 'completed'],
  verification_required: ['verified', 'fixing', 'on_hold'],
  verified: ['completed'],
  cannot_access_room: ['inspection_started', 'inspecting', 'on_hold', 'cancelled'],
  on_hold: ['triaged', 'accepted', 'inspecting', 'waiting_parts', 'repair_started', 'fixing', 'cancelled'],
};

const STATUS_LABEL: Record<string, string> = {
  submitted: 'Mới báo lỗi',
  triaged: 'Đã phân loại',
  inspection_started: 'Bắt đầu kiểm tra',
  inspected: 'Đã kiểm tra',
  approval_required: 'Cần duyệt chi phí',
  approved: 'Đã duyệt',
  rejected: 'Từ chối duyệt',
  accepted: 'Đã nhận xử lý',
  inspecting: 'Đang kiểm tra',
  repair_started: 'Bắt đầu sửa',
  waiting_parts: 'Chờ vật tư',
  fixing: 'Đang sửa',
  repaired: 'Đã sửa',
  verification_required: 'Chờ nghiệm thu',
  resolved: 'Đã xử lý',
  verified: 'Đã nghiệm thu',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
  cannot_access_room: 'Chưa vào được phòng',
  duplicate: 'Ticket trùng',
  external_vendor_required: 'Cần nhà cung cấp',
  on_hold: 'Tạm dừng',
};
const STAGE_LABEL: Record<string, string> = {
  triage: 'Phân loại',
  inspection: 'Kiểm tra lỗi',
  approval: 'Duyệt chi phí',
  repair: 'Sửa chữa',
  parts: 'Vật tư/Nhà cung cấp',
  verification: 'Nghiệm thu',
  completion: 'Hoàn tất',
  general: 'Ghi chú chung',
};
const SEVERITY_LABEL: Record<string, string> = {
  low: 'Nhẹ',
  medium: 'Bình thường',
  high: 'Cần xử lý sớm',
  urgent: 'Khẩn cấp',
};
const LOCATION_LABEL: Record<string, string> = {
  room: 'Trong phòng',
  public_area: 'Khu vực chung',
  restaurant: 'Nhà hàng',
  back_of_house: 'Khu nội bộ',
  other: 'Khác',
};
const EXPENSE_CATEGORY_LABEL: Record<string, string> = {
  material: 'Vật tư',
  labor: 'Công sửa chữa',
  vendor: 'Nhà cung cấp',
  service: 'Dịch vụ',
  other: 'Khác',
};

function pickText(value: LocalizedText | undefined) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function dateTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN') : '—';
}

function ticketLocationText(ticket: Pick<MaintenanceTicket, 'locationType' | 'roomNumber' | 'area'>) {
  if (ticket.locationType === 'room' && ticket.roomNumber) return `Phòng ${ticket.roomNumber}`;
  return ticket.area || LOCATION_LABEL[ticket.locationType] || '—';
}

function money(value: string | number | undefined, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

function knowledgeEntryText(item: any) {
  if (typeof item === 'string') return item;
  return item?.text ?? item?.label ?? item?.name ?? item?.title ?? JSON.stringify(item);
}

function knowledgeEntriesText(items?: any[]) {
  return (items ?? []).map(knowledgeEntryText).filter(Boolean).join('\n');
}

function textLines(value: string) {
  return value.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
}

function namedKnowledgeItems(value: string) {
  return textLines(value).map(name => ({ name }));
}

function checklistKnowledgeItems(value: string) {
  return textLines(value).map((text, index) => ({ key: `step_${index + 1}`, text }));
}

function emptyKnowledgeForm(): KnowledgeEditForm {
  return {
    titleVi: '',
    titleEn: '',
    problemSummary: '',
    symptoms: '',
    rootCause: '',
    diagnosisSteps: '',
    solutionSteps: '',
    checklist: '',
    tools: '',
    materials: '',
    safetyNotes: '',
    estimatedTimeMinutes: '',
  };
}

function knowledgeFormFromCase(item: MaintenanceKnowledgeCase): KnowledgeEditForm {
  return {
    titleVi: typeof item.title === 'string' ? item.title : item.title?.vi ?? '',
    titleEn: typeof item.title === 'string' ? '' : item.title?.en ?? '',
    problemSummary: item.problemSummary ?? '',
    symptoms: (item.symptoms ?? []).join('\n'),
    rootCause: item.rootCause ?? '',
    diagnosisSteps: (item.diagnosisSteps ?? []).join('\n'),
    solutionSteps: (item.solutionSteps ?? []).join('\n'),
    checklist: knowledgeEntriesText(item.checklist),
    tools: knowledgeEntriesText(item.tools),
    materials: knowledgeEntriesText(item.materials),
    safetyNotes: item.safetyNotes ?? '',
    estimatedTimeMinutes: item.estimatedTimeMinutes ? String(item.estimatedTimeMinutes) : '',
  };
}

function hasInternalRagPublication(item: MaintenanceKnowledgeCase) {
  return (item.publications ?? []).some(publication => publication.targetType === 'internal_rag');
}

function knowledgeSourceActors(item: MaintenanceKnowledgeCase) {
  return item.applicability?.sourceActors ?? item.sourceSnapshot?.sourceActors ?? {};
}

function knowledgeActorsText(item: MaintenanceKnowledgeCase) {
  const actors = knowledgeSourceActors(item);
  const rows = [
    ['Người biên soạn', item.createdBy],
    ['Người review', item.reviewedBy],
    ['Người đã từng xử lý', actors.participants],
    ['Người kiểm tra', actors.inspectors],
    ['Người sửa chữa', actors.repairers],
    ['Người duyệt', actors.approvers],
    ['Người nghiệm thu', actors.verifiers],
    ['Người xử lý gần nhất', actors.lastHandledBy],
  ];
  return rows
    .map(([label, value]) => {
      const text = Array.isArray(value) ? value.filter(Boolean).join(', ') : String(value ?? '').trim();
      return `${label}: ${text || '—'}`;
    })
    .join('\n');
}

function dueDistance(value?: string) {
  if (!value) return '';
  const diff = new Date(value).getTime() - Date.now();
  const absMinutes = Math.max(1, Math.round(Math.abs(diff) / 60_000));
  if (absMinutes < 60) return diff >= 0 ? `còn ${absMinutes} phút` : `quá ${absMinutes} phút`;
  const hours = Math.round(absMinutes / 60);
  if (hours < 48) return diff >= 0 ? `còn ${hours} giờ` : `quá ${hours} giờ`;
  const days = Math.round(hours / 24);
  return diff >= 0 ? `còn ${days} ngày` : `quá ${days} ngày`;
}

function dueVariant(value?: string, done?: boolean): 'success' | 'warning' | 'danger' | 'info' | 'gray' {
  if (done) return 'success';
  if (!value) return 'gray';
  const diff = new Date(value).getTime() - Date.now();
  if (diff < 0) return 'danger';
  if (diff <= 30 * 60_000) return 'warning';
  return 'info';
}

function isTicketEnded(status: string) {
  return ENDED_TICKET_STATUSES.includes(status);
}

function countSla(tickets: MaintenanceTicket[]) {
  const now = Date.now();
  return tickets.reduce((acc, ticket) => {
    const responded = Boolean(ticket.respondedAt || ticket.status !== 'submitted');
    if (!responded && ticket.responseDueAt && new Date(ticket.responseDueAt).getTime() < now) acc.responseOverdue += 1;
    if (!isTicketEnded(ticket.status) && ticket.completionDueAt && new Date(ticket.completionDueAt).getTime() < now) acc.completionOverdue += 1;
    return acc;
  }, { responseOverdue: 0, completionOverdue: 0 });
}

function compactParams<T extends Record<string, any>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== '' && item !== undefined)) as T;
}

function emptyExpenseSummary(): TicketExpenseSummary {
  return { total: 0, pending: 0, approved: 0, rejected: 0, currency: 'VND', hasPending: false, recordCount: 0, approvalCount: 0 };
}

function buildExpenseSummaryMap(tickets: MaintenanceTicket[], records: ExpenseRecord[], approvals: ExpenseApproval[]) {
  const map = new Map<string, TicketExpenseSummary>();
  for (const record of records) {
    const current = map.get(record.sourceId) ?? emptyExpenseSummary();
    const amount = Number(record.amount ?? 0);
    current.total += amount;
    current.currency = record.currency ?? current.currency;
    current.recordCount += 1;
    if (record.status === 'pending_approval') current.pending += amount;
    if (record.status === 'approved' || record.status === 'auto_approved') current.approved += amount;
    if (record.status === 'rejected') current.rejected += amount;
    current.hasPending = current.hasPending || record.status === 'pending_approval';
    map.set(record.sourceId, current);
  }
  for (const approval of approvals) {
    const current = map.get(approval.sourceId) ?? emptyExpenseSummary();
    current.approvalCount += 1;
    current.hasPending = current.hasPending || approval.status === 'pending';
    if (approval.status === 'pending' && current.pending === 0) current.pending += Number(approval.amount ?? 0);
    map.set(approval.sourceId, current);
  }
  for (const ticket of tickets) {
    if (!map.has(ticket.id)) map.set(ticket.id, estimateTicketExpense(ticket));
  }
  return map;
}

function estimateTicketExpense(ticket: MaintenanceTicket): TicketExpenseSummary {
  const materialCost = (ticket.materials ?? []).reduce((sum, item) => sum + Number(item.totalCost ?? item.amount ?? (Number(item.unitCost ?? item.cost ?? 0) * Number(item.quantity ?? 1))), 0);
  const laborCost = (ticket.laborItems ?? []).reduce((sum, item) => sum + Number(item.totalCost ?? item.amount ?? item.cost ?? 0), 0);
  const summaryCost = Object.values(ticket.costSummary ?? {}).reduce((sum, value) => sum + (Number.isFinite(Number(value)) ? Number(value) : 0), 0);
  const total = Math.max(materialCost + laborCost, summaryCost);
  return { ...emptyExpenseSummary(), total, hasPending: ticket.approvalStatus === 'required', pending: ticket.approvalStatus === 'required' ? total : 0 };
}

function normalizeMediaList(items?: Array<Record<string, any>>): MaintenanceMedia[] {
  return (items ?? [])
    .map(item => ({
      type: item.type,
      url: item.url,
      publicId: item.publicId,
      resourceType: item.resourceType,
      originalName: item.originalName,
    }))
    .filter(item => Boolean(item.url));
}

function fallbackStatusCatalogs(): StatusCatalog[] {
  return STATUSES.map((value, index) => ({
    id: value,
    domain: 'maintenance_ticket',
    value,
    label: { vi: STATUS_LABEL[value] ?? value, en: value },
    group: ['completed', 'cancelled', 'duplicate'].includes(value) ? 'ended' : 'active',
    terminal: ['completed', 'cancelled', 'duplicate'].includes(value),
    priority: index * 10,
    metadata: { allowedTo: FALLBACK_ALLOWED_NEXT[value] ?? [] },
    createdAt: '',
    updatedAt: '',
  }));
}

function statusLabel(value: string, statuses: StatusCatalog[]) {
  const status = statuses.find(item => item.value === value);
  return pickText(status?.label) || STATUS_LABEL[value] || value;
}

function nextStatusesFor(current: string, statuses: StatusCatalog[], statusByValue: Map<string, StatusCatalog>) {
  const rows = statuses.length ? statuses : fallbackStatusCatalogs();
  const currentRow = statusByValue.get(current) ?? rows.find(item => item.value === current);
  const allowedTo = Array.isArray(currentRow?.metadata?.allowedTo) ? currentRow.metadata.allowedTo : [];
  if (allowedTo.length) {
    return allowedTo
      .map(value => rows.find(item => item.value === value))
      .filter(Boolean) as StatusCatalog[];
  }
  return rows.filter(item => item.value !== current && Number(item.priority ?? 0) > Number(currentRow?.priority ?? 0));
}

export default function MaintenancePage() {
  const [tab, setTab] = useState<Tab>('tickets');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [categories, setCategories] = useState<MaintenanceCategory[]>([]);
  const [statusCatalogs, setStatusCatalogs] = useState<StatusCatalog[]>([]);
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [knowledgeCases, setKnowledgeCases] = useState<MaintenanceKnowledgeCase[]>([]);
  const [expenseRecords, setExpenseRecords] = useState<ExpenseRecord[]>([]);
  const [expenseApprovals, setExpenseApprovals] = useState<ExpenseApproval[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<MaintenanceTicket | null>(null);
  const [report, setReport] = useState<MaintenanceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);
  const [ticketFilter, setTicketFilter] = useState({ status: '', severity: '', from: '', to: '' });
  const [knowledgeFilter, setKnowledgeFilter] = useState({ status: '' });
  const [reportFilter, setReportFilter] = useState({ from: '', to: '' });
  const [categoryForm, setCategoryForm] = useState({ key: '', nameVi: '', nameEn: '', descriptionVi: '', priority: '100' });
  const [ticketForm, setTicketForm] = useState({ categoryId: '', severity: 'medium', locationType: 'room', roomNumber: '', area: '', assetCode: '', reporterName: '', reporterPhone: '', description: '' });
  const [statusForm, setStatusForm] = useState({ status: 'triaged', note: '' });
  const [worklogForm, setWorklogForm] = useState({ stage: 'inspection', nextStatus: '', note: '', materialName: '', materialQty: '1', materialCost: '', laborCost: '', approvalStatus: '' });
  const [ticketAttachments, setTicketAttachments] = useState<MaintenanceMedia[]>([]);
  const [worklogAttachments, setWorklogAttachments] = useState<MaintenanceMedia[]>([]);
  const [uploadingTarget, setUploadingTarget] = useState<'ticket' | 'worklog' | ''>('');

  const categoryById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);
  const statusByValue = useMemo(() => new Map(statusCatalogs.map(status => [status.value, status])), [statusCatalogs]);
  const expenseByTicket = useMemo(() => buildExpenseSummaryMap(tickets, expenseRecords, expenseApprovals), [tickets, expenseRecords, expenseApprovals]);

  useEffect(() => {
    hotelApi.list().then(res => {
      const rows = res.data ?? [];
      const queryHotel = new URLSearchParams(window.location.search).get('hotel');
      setHotels(rows);
      setHotelSlug(rows.find((hotel: Hotel) => hotel.slug === queryHotel)?.slug ?? rows[0]?.slug ?? '');
    }).catch(() => setHotels([]));
  }, []);

  useEffect(() => {
    if (hotelSlug) loadData();
  }, [hotelSlug]);

  async function loadData() {
    setLoading(true);
    try {
      const [categoryRes, statusRes, ticketRes, reportRes, expenseRecordRes, expenseApprovalRes] = await Promise.all([
        maintenanceApi.listCategories(hotelSlug),
        hotelApi.listStatusCatalogs('maintenance_ticket'),
        maintenanceApi.listTickets(hotelSlug, compactParams(ticketFilter)),
        maintenanceApi.reportSummary(hotelSlug, compactParams(reportFilter)),
        expenseApi.listRecords(hotelSlug, { sourceType: 'maintenance_ticket' }),
        expenseApi.listApprovals(hotelSlug, { sourceType: 'maintenance_ticket' }),
      ]);
      setCategories(categoryRes.data ?? []);
      setStatusCatalogs(statusRes.data ?? []);
      setTickets(ticketRes.data ?? []);
      setReport(reportRes.data ?? null);
      setExpenseRecords(expenseRecordRes.data ?? []);
      setExpenseApprovals(expenseApprovalRes.data ?? []);
      maintenanceApi.listKnowledgeCases(hotelSlug, compactParams(knowledgeFilter))
        .then(res => setKnowledgeCases(res.data ?? []))
        .catch(() => setKnowledgeCases([]));
      const queryTicket = new URLSearchParams(window.location.search).get('ticket');
      if (queryTicket && queryTicket !== selectedTicket?.id) {
        await openTicket(queryTicket);
        setTab('worklog');
      }
      if (selectedTicket) {
        const next = ticketRes.data?.find((ticket: MaintenanceTicket) => ticket.id === selectedTicket.id);
        if (!next) setSelectedTicket(null);
      }
    } finally {
      setLoading(false);
    }
  }

  async function reloadTickets() {
    const [res, expenseRecordRes, expenseApprovalRes] = await Promise.all([
      maintenanceApi.listTickets(hotelSlug, compactParams(ticketFilter)),
      expenseApi.listRecords(hotelSlug, { sourceType: 'maintenance_ticket' }),
      expenseApi.listApprovals(hotelSlug, { sourceType: 'maintenance_ticket' }),
    ]);
    setTickets(res.data ?? []);
    setExpenseRecords(expenseRecordRes.data ?? []);
    setExpenseApprovals(expenseApprovalRes.data ?? []);
  }

  async function reloadReport() {
    const [res, expenseRecordRes, expenseApprovalRes] = await Promise.all([
      maintenanceApi.reportSummary(hotelSlug, compactParams(reportFilter)),
      expenseApi.listRecords(hotelSlug, { sourceType: 'maintenance_ticket', ...compactParams(reportFilter) }),
      expenseApi.listApprovals(hotelSlug, { sourceType: 'maintenance_ticket', ...compactParams(reportFilter) }),
    ]);
    setReport(res.data ?? null);
    setExpenseRecords(expenseRecordRes.data ?? []);
    setExpenseApprovals(expenseApprovalRes.data ?? []);
  }

  async function reloadKnowledgeCases() {
    try {
      const res = await maintenanceApi.listKnowledgeCases(hotelSlug, compactParams(knowledgeFilter));
      setKnowledgeCases(res.data ?? []);
    } catch {
      setKnowledgeCases([]);
      setToast({ msg: 'Cannot load maintenance knowledge cases.', type: 'error' });
    }
  }

  async function createKnowledgeCase(ticketId: string) {
    setSaving(true);
    try {
      await maintenanceApi.createKnowledgeCaseFromTicket(hotelSlug, ticketId);
      await reloadKnowledgeCases();
      setTab('knowledge');
      setToast({ msg: 'Knowledge case draft created', type: 'success' });
    } catch (error: any) {
      const status = error?.response?.status;
      const message = status === 400
        ? 'Cannot create knowledge case. Ticket must be verified or completed.'
        : 'Cannot create knowledge case. Please check backend logs or database migration.';
      setToast({ msg: message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function updateKnowledgeStatus(id: string, status: string) {
    await maintenanceApi.updateKnowledgeCaseStatus(hotelSlug, id, status);
    await reloadKnowledgeCases();
  }

  async function updateKnowledgeCase(id: string, data: Partial<MaintenanceKnowledgeCase>) {
    setSaving(true);
    try {
      await maintenanceApi.updateKnowledgeCase(hotelSlug, id, data);
      await reloadKnowledgeCases();
      setToast({ msg: 'Đã cập nhật knowledge case', type: 'success' });
    } catch {
      setToast({ msg: 'Không thể cập nhật knowledge case', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function deleteKnowledgeCase(id: string) {
    if (!window.confirm('Xóa knowledge case này?')) return;
    setSaving(true);
    try {
      await maintenanceApi.deleteKnowledgeCase(hotelSlug, id);
      await reloadKnowledgeCases();
      setToast({ msg: 'Đã xóa knowledge case', type: 'success' });
    } catch {
      setToast({ msg: 'Không thể xóa knowledge case', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function publishKnowledgeCase(id: string, targetType: string) {
    await maintenanceApi.publishKnowledgeCase(hotelSlug, id, { targetType });
    await reloadKnowledgeCases();
    setToast({ msg: targetType === 'internal_rag' ? 'Đã publish vào Internal RAG' : 'Đã publish knowledge case', type: 'success' });
  }

  async function createCategory() {
    if (!categoryForm.key.trim() || !categoryForm.nameVi.trim()) return;
    setSaving(true);
    try {
      await maintenanceApi.createCategory(hotelSlug, {
        key: categoryForm.key.trim(),
        name: { vi: categoryForm.nameVi.trim(), en: categoryForm.nameEn.trim() },
        description: { vi: categoryForm.descriptionVi.trim() },
        priority: Number(categoryForm.priority || 100),
      });
      setCategoryForm({ key: '', nameVi: '', nameEn: '', descriptionVi: '', priority: '100' });
      await loadData();
      setToast({ msg: 'Đã tạo nhóm lỗi/bảo trì', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được nhóm lỗi', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function createTicket() {
    if (!ticketForm.description.trim()) return;
    setSaving(true);
    try {
      const res = await maintenanceApi.createTicket(hotelSlug, {
        categoryId: ticketForm.categoryId || undefined,
        severity: ticketForm.severity,
        locationType: ticketForm.locationType,
        roomNumber: ticketForm.locationType === 'room' ? ticketForm.roomNumber : undefined,
        area: ticketForm.locationType !== 'room' ? ticketForm.area : undefined,
        assetCode: ticketForm.assetCode || undefined,
        reporterName: ticketForm.reporterName || undefined,
        reporterPhone: ticketForm.reporterPhone || undefined,
        description: ticketForm.description,
        attachments: ticketAttachments,
      });
      setTicketForm({ categoryId: '', severity: 'medium', locationType: 'room', roomNumber: '', area: '', assetCode: '', reporterName: '', reporterPhone: '', description: '' });
      setTicketAttachments([]);
      await loadData();
      await openTicket(res.data.id);
      setTab('worklog');
      setToast({ msg: 'Đã tạo ticket bảo trì', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được ticket', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function deleteCategory(id: string) {
    if (!confirm('Xóa nhóm lỗi này? Nếu đã được dùng, hệ thống sẽ chuyển sang ẩn.')) return;
    await maintenanceApi.deleteCategory(hotelSlug, id);
    await loadData();
  }

  async function openTicket(id: string) {
    const res = await maintenanceApi.getTicket(hotelSlug, id);
    setSelectedTicket(res.data);
  }

  async function updateStatus() {
    if (!selectedTicket) return;
    await maintenanceApi.updateTicketStatus(hotelSlug, selectedTicket.id, statusForm.status, statusForm.note || undefined);
    setStatusForm(form => ({ ...form, note: '' }));
    await openTicket(selectedTicket.id);
    await reloadTickets();
  }

  async function addWorkLog() {
    if (!selectedTicket) return;
    const allowedNextStatuses = nextStatusesFor(selectedTicket.status, statusCatalogs, statusByValue);
    const nextStatus = allowedNextStatuses.some(status => status.value === worklogForm.nextStatus)
      ? worklogForm.nextStatus
      : '';
    const materialQty = Number(worklogForm.materialQty || 1);
    const materialCost = Number(worklogForm.materialCost || 0);
    const laborCost = Number(worklogForm.laborCost || 0);
    const materials = worklogForm.materialName.trim() ? [{
      name: worklogForm.materialName.trim(),
      quantity: Number.isFinite(materialQty) && materialQty > 0 ? materialQty : 1,
      unitCost: Number.isFinite(materialCost) ? materialCost : 0,
      totalCost: Number.isFinite(materialCost) ? materialCost * (Number.isFinite(materialQty) && materialQty > 0 ? materialQty : 1) : 0,
    }] : undefined;
    await maintenanceApi.addWorkLog(hotelSlug, selectedTicket.id, {
      stage: worklogForm.stage,
      nextStatus: nextStatus || undefined,
      note: worklogForm.note || undefined,
      attachments: worklogAttachments.length ? worklogAttachments : undefined,
      materials,
      laborItems: laborCost > 0 ? [{ name: 'Công sửa chữa', cost: laborCost }] : undefined,
      cost: {
        materialCost: materials?.[0]?.totalCost,
        laborCost: laborCost > 0 ? laborCost : undefined,
      },
      approval: worklogForm.approvalStatus ? { status: worklogForm.approvalStatus } : undefined,
    });
    setWorklogForm({ stage: worklogForm.stage, nextStatus: '', note: '', materialName: '', materialQty: '1', materialCost: '', laborCost: '', approvalStatus: '' });
    setWorklogAttachments([]);
    await openTicket(selectedTicket.id);
    await reloadTickets();
  }

  async function uploadMedia(files: FileList | null, target: 'ticket' | 'worklog') {
    if (!files?.length) return;
    setUploadingTarget(target);
    try {
      const rows: MaintenanceMedia[] = [];
      for (const file of Array.from(files)) {
        const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
        const res = await maintenanceApi.uploadMedia(hotelSlug, file, resourceType);
        rows.push(res.data);
      }
      if (target === 'ticket') setTicketAttachments(current => [...current, ...rows]);
      if (target === 'worklog') setWorklogAttachments(current => [...current, ...rows]);
      setToast({ msg: `Đã upload ${rows.length} ảnh/video`, type: 'success' });
    } catch {
      setToast({ msg: 'Không upload được ảnh/video lên Cloudinary', type: 'error' });
    } finally {
      setUploadingTarget('');
    }
  }

  async function removeMedia(target: 'ticket' | 'worklog', media: MaintenanceMedia, index: number) {
    if (target === 'ticket') setTicketAttachments(current => current.filter((_, itemIndex) => itemIndex !== index));
    if (target === 'worklog') setWorklogAttachments(current => current.filter((_, itemIndex) => itemIndex !== index));
    if (!media.publicId) return;
    try {
      await maintenanceApi.deleteMedia(hotelSlug, { publicId: media.publicId, resourceType: media.resourceType });
    } catch {
      setToast({ msg: 'Đã bỏ khỏi form, nhưng chưa xóa được media trên Cloudinary', type: 'error' });
    }
  }

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Mini app / Work order</p>
          <h1 className="flex items-center gap-2 text-3xl font-bold text-gray-900"><Wrench className="h-8 w-8 text-amber-600" /> Bảo trì</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý ticket từ lúc báo lỗi, kiểm tra, duyệt chi phí, sửa chữa đến nghiệm thu.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="w-72">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadData} disabled={!hotelSlug || loading}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl bg-gray-100 p-2">
        <TabButton active={tab === 'tickets'} onClick={() => setTab('tickets')}>Tickets</TabButton>
        <TabButton active={tab === 'worklog'} onClick={() => setTab('worklog')}>Worklog & Timeline</TabButton>
        <TabButton active={tab === 'categories'} onClick={() => setTab('categories')}>Danh mục lỗi</TabButton>
        <TabButton active={tab === 'reports'} onClick={() => setTab('reports')}>Báo cáo</TabButton>
        <TabButton active={tab === 'knowledge'} onClick={() => setTab('knowledge')}>Knowledge</TabButton>
      </div>

      {loading ? <Spinner /> : (
        <>
          {tab === 'tickets' && (
            <TicketsTab
              tickets={tickets}
              categories={categories}
              categoryById={categoryById}
              statusCatalogs={statusCatalogs}
              expenseByTicket={expenseByTicket}
              filter={ticketFilter}
              form={ticketForm}
              saving={saving}
              onFilter={setTicketFilter}
              onForm={setTicketForm}
              attachments={ticketAttachments}
              uploading={uploadingTarget === 'ticket'}
              onReload={reloadTickets}
              onCreate={createTicket}
              onUpload={files => uploadMedia(files, 'ticket')}
              onRemoveMedia={(media, index) => removeMedia('ticket', media, index)}
              onOpen={async id => { await openTicket(id); setTab('worklog'); }}
            />
          )}
          {tab === 'worklog' && (
            <WorklogTab
              ticket={selectedTicket}
              tickets={tickets}
              categories={categories}
              statusCatalogs={statusCatalogs}
              statusByValue={statusByValue}
              expenseByTicket={expenseByTicket}
              statusForm={statusForm}
              worklogForm={worklogForm}
              attachments={worklogAttachments}
              uploading={uploadingTarget === 'worklog'}
              onSelect={openTicket}
              onStatusForm={setStatusForm}
              onWorklogForm={setWorklogForm}
              onUpload={files => uploadMedia(files, 'worklog')}
              onRemoveMedia={(media, index) => removeMedia('worklog', media, index)}
              onUpdateStatus={updateStatus}
              onAddWorklog={addWorkLog}
              onCreateKnowledgeCase={createKnowledgeCase}
            />
          )}
          {tab === 'categories' && (
            <CategoriesTab
              categories={categories}
              form={categoryForm}
              saving={saving}
              onForm={setCategoryForm}
              onCreate={createCategory}
              onDelete={deleteCategory}
            />
          )}
          {tab === 'reports' && (
            <ReportsTab
              report={report}
              tickets={tickets}
              expenseRecords={expenseRecords}
              filter={reportFilter}
              onFilter={setReportFilter}
              onReload={reloadReport}
            />
          )}
          {tab === 'knowledge' && (
            <KnowledgeTab
              cases={knowledgeCases}
              tickets={tickets}
              categories={categories}
              categoryById={categoryById}
              filter={knowledgeFilter}
              saving={saving}
              onFilter={setKnowledgeFilter}
              onReload={reloadKnowledgeCases}
              onCreateFromTicket={createKnowledgeCase}
              onUpdate={updateKnowledgeCase}
              onDelete={deleteKnowledgeCase}
              onStatus={updateKnowledgeStatus}
              onPublish={publishKnowledgeCase}
            />
          )}
        </>
      )}
    </div>
  );
}

function TicketsTab(props: {
  tickets: MaintenanceTicket[];
  categories: MaintenanceCategory[];
  categoryById: Map<string, MaintenanceCategory>;
  statusCatalogs: StatusCatalog[];
  expenseByTicket: Map<string, TicketExpenseSummary>;
  filter: { status: string; severity: string; from: string; to: string };
  form: { categoryId: string; severity: string; locationType: string; roomNumber: string; area: string; assetCode: string; reporterName: string; reporterPhone: string; description: string };
  attachments: MaintenanceMedia[];
  uploading: boolean;
  saving: boolean;
  onFilter: (filter: { status: string; severity: string; from: string; to: string }) => void;
  onForm: (form: { categoryId: string; severity: string; locationType: string; roomNumber: string; area: string; assetCode: string; reporterName: string; reporterPhone: string; description: string }) => void;
  onUpload: (files: FileList | null) => void;
  onRemoveMedia: (media: MaintenanceMedia, index: number) => void;
  onReload: () => void;
  onCreate: () => void;
  onOpen: (id: string) => void;
}) {
  const { tickets, categories, categoryById, statusCatalogs, expenseByTicket, filter, form, attachments, uploading, saving, onFilter, onForm, onUpload, onRemoveMedia, onReload, onCreate, onOpen } = props;
  const statusOptions = statusCatalogs.length ? statusCatalogs : fallbackStatusCatalogs();
  return (
    <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Plus className="h-5 w-5" /> Tạo phiếu báo lỗi</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Select value={form.categoryId} onChange={e => onForm({ ...form, categoryId: e.target.value })}>
            <option value="">Chưa chọn nhóm lỗi</option>
            {categories.map(category => <option key={category.id} value={category.id}>{pickText(category.name)}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <Select value={form.severity} onChange={e => onForm({ ...form, severity: e.target.value })}>
              {SEVERITIES.map(item => <option key={item} value={item}>{SEVERITY_LABEL[item]}</option>)}
            </Select>
            <Select value={form.locationType} onChange={e => onForm({ ...form, locationType: e.target.value })}>
              {LOCATION_TYPES.map(item => <option key={item} value={item}>{LOCATION_LABEL[item]}</option>)}
            </Select>
          </div>
          {form.locationType === 'room'
            ? <Input placeholder="Số phòng" value={form.roomNumber} onChange={e => onForm({ ...form, roomNumber: e.target.value })} />
            : <Input placeholder="Khu vực cụ thể" value={form.area} onChange={e => onForm({ ...form, area: e.target.value })} />}
          <Input placeholder="Mã thiết bị nếu có" value={form.assetCode} onChange={e => onForm({ ...form, assetCode: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <Input placeholder="Người báo" value={form.reporterName} onChange={e => onForm({ ...form, reporterName: e.target.value })} />
            <Input placeholder="SĐT" value={form.reporterPhone} onChange={e => onForm({ ...form, reporterPhone: e.target.value })} />
          </div>
          <textarea className="min-h-28 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-500" placeholder="Mô tả lỗi ban đầu..." value={form.description} onChange={e => onForm({ ...form, description: e.target.value })} />
          <MediaUploader
            title="Ảnh phiếu báo lỗi"
            attachments={attachments}
            uploading={uploading}
            onUpload={onUpload}
            onRemove={onRemoveMedia}
          />
          <Button onClick={onCreate} loading={saving} className="w-full"><Save className="h-4 w-4" /> Tạo phiếu báo lỗi</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5" /> Danh sách ticket</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-5">
            <Select value={filter.status} onChange={e => onFilter({ ...filter, status: e.target.value })}>
              <option value="">Tất cả trạng thái</option>
              {statusOptions.map(status => <option key={status.value} value={status.value}>{pickText(status.label) || STATUS_LABEL[status.value] || status.value}</option>)}
            </Select>
            <Select value={filter.severity} onChange={e => onFilter({ ...filter, severity: e.target.value })}>
              <option value="">Tất cả mức độ</option>
              {SEVERITIES.map(item => <option key={item} value={item}>{SEVERITY_LABEL[item]}</option>)}
            </Select>
            <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
            <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
            <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Lọc</Button>
          </div>
          <DataTable
            empty="Chưa có ticket bảo trì"
            headers={['Ticket', 'Vị trí/Lỗi', 'Mức độ', 'Trạng thái', 'SLA', 'Chi phí', 'Người xử lý', '']}
            rows={tickets.map(ticket => {
              const expense = expenseByTicket.get(ticket.id) ?? emptyExpenseSummary();
              return [
                <div key="code"><p className="font-semibold">{ticket.ticketCode}</p><p className="text-xs text-gray-500">{dateTime(ticket.createdAt)}</p></div>,
                <div key="location"><p>{ticketLocationText(ticket)}</p><p className="line-clamp-2 text-xs text-gray-500">{pickText(categoryById.get(ticket.categoryId ?? '')?.name) || ticket.description}</p></div>,
                <Badge key="severity" variant={ticket.severity === 'urgent' ? 'danger' : ticket.severity === 'high' ? 'warning' : 'gray'}>{SEVERITY_LABEL[ticket.severity] ?? ticket.severity}</Badge>,
                <Badge key="status" variant={statusVariant(ticket.status)}>{statusLabel(ticket.status, statusCatalogs)}</Badge>,
                <TicketSlaCell key="sla" ticket={ticket} />,
                <TicketCostCell key="cost" expense={expense} approvalStatus={ticket.approvalStatus} />,
                ticket.assignedUserName || ticket.assignedDepartmentKey || '—',
                <Button key="open" variant="outline" onClick={() => onOpen(ticket.id)}>Mở</Button>,
              ];
            })}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function WorklogTab(props: {
  ticket: MaintenanceTicket | null;
  tickets: MaintenanceTicket[];
  categories: MaintenanceCategory[];
  statusCatalogs: StatusCatalog[];
  statusByValue: Map<string, StatusCatalog>;
  expenseByTicket: Map<string, TicketExpenseSummary>;
  statusForm: { status: string; note: string };
  worklogForm: { stage: string; nextStatus: string; note: string; materialName: string; materialQty: string; materialCost: string; laborCost: string; approvalStatus: string };
  attachments: MaintenanceMedia[];
  uploading: boolean;
  onSelect: (id: string) => void;
  onStatusForm: (form: { status: string; note: string }) => void;
  onWorklogForm: (form: { stage: string; nextStatus: string; note: string; materialName: string; materialQty: string; materialCost: string; laborCost: string; approvalStatus: string }) => void;
  onUpload: (files: FileList | null) => void;
  onRemoveMedia: (media: MaintenanceMedia, index: number) => void;
  onUpdateStatus: () => void;
  onAddWorklog: () => void;
  onCreateKnowledgeCase: (ticketId: string) => void;
}) {
  const { ticket, tickets, statusCatalogs, statusByValue, expenseByTicket, statusForm, worklogForm, attachments, uploading, onSelect, onStatusForm, onWorklogForm, onUpload, onRemoveMedia, onUpdateStatus, onAddWorklog, onCreateKnowledgeCase } = props;
  const ticketExpense = ticket ? expenseByTicket.get(ticket.id) ?? emptyExpenseSummary() : emptyExpenseSummary();
  const statusOptions = statusCatalogs.length ? statusCatalogs : fallbackStatusCatalogs();
  const nextStatusOptions = ticket ? nextStatusesFor(ticket.status, statusCatalogs, statusByValue) : statusOptions;
  useEffect(() => {
    if (!ticket || nextStatusOptions.length === 0) return;
    if (!nextStatusOptions.some(status => status.value === statusForm.status)) {
      onStatusForm({ ...statusForm, status: nextStatusOptions[0].value });
    }
    if (worklogForm.nextStatus && !nextStatusOptions.some(status => status.value === worklogForm.nextStatus)) {
      onWorklogForm({ ...worklogForm, nextStatus: '' });
    }
  }, [ticket?.id, ticket?.status, nextStatusOptions.map(status => status.value).join('|')]);
  return (
    <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
      <Card>
        <CardHeader><CardTitle>Chọn ticket</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Select value={ticket?.id ?? ''} onChange={e => e.target.value && onSelect(e.target.value)}>
            <option value="">Chọn ticket để xử lý</option>
            {tickets.map(item => <option key={item.id} value={item.id}>{item.ticketCode} · {statusLabel(item.status, statusCatalogs)}</option>)}
          </Select>
          {!ticket ? <Empty message="Chọn một ticket để xem timeline và ghi worklog" /> : (
            <div className="space-y-3 rounded-2xl border bg-gray-50 p-4 text-sm">
              <div><span className="text-gray-500">Mã:</span> <strong>{ticket.ticketCode}</strong></div>
              <div><span className="text-gray-500">Vị trí:</span> <strong>{ticketLocationText(ticket)}</strong></div>
              <div><span className="text-gray-500">Trạng thái:</span> <Badge variant={statusVariant(ticket.status)}>{statusLabel(ticket.status, statusCatalogs)}</Badge></div>
              <div>
                <span className="text-gray-500">SLA:</span>
                <div className="mt-2">
                  <TicketSlaCell ticket={ticket} />
                </div>
              </div>
              <div><span className="text-gray-500">Duyệt:</span> <strong>{ticket.approvalStatus || '—'}</strong></div>
              <div><span className="text-gray-500">Chi phí:</span> <strong>{money(ticketExpense.total, ticketExpense.currency)}</strong>{ticketExpense.hasPending ? <p className="mt-1 text-xs font-medium text-amber-600">Có chi phí chưa duyệt: {money(ticketExpense.pending, ticketExpense.currency)}</p> : null}</div>
              <div><span className="text-gray-500">Vật tư:</span> <strong>{ticket.materials?.length ?? 0}</strong></div>
              <div><span className="text-gray-500">Mô tả:</span><p className="mt-1 whitespace-pre-wrap">{ticket.description || '—'}</p></div>
              {ticket.attachments?.length ? (
                <div>
                  <p className="mb-2 text-gray-500">Ảnh lỗi ban đầu:</p>
                  <MediaGallery items={normalizeMediaList(ticket.attachments)} size="medium" />
                </div>
              ) : null}
              {['verified', 'completed'].includes(ticket.status) ? (
                <Button variant="outline" className="w-full" onClick={() => onCreateKnowledgeCase(ticket.id)}>
                  <FileText className="h-4 w-4" /> Create knowledge case
                </Button>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="h-5 w-5" /> Cập nhật trạng thái nhanh</CardTitle></CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-[220px_1fr_auto]">
            <Select value={statusForm.status} onChange={e => onStatusForm({ ...statusForm, status: e.target.value })} disabled={!ticket}>
              {nextStatusOptions.map(status => <option key={status.value} value={status.value}>{pickText(status.label) || STATUS_LABEL[status.value] || status.value}</option>)}
            </Select>
            <Input placeholder="Ghi chú chuyển trạng thái" value={statusForm.note} onChange={e => onStatusForm({ ...statusForm, note: e.target.value })} disabled={!ticket} />
            <Button onClick={onUpdateStatus} disabled={!ticket}><Save className="h-4 w-4" /> Cập nhật</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" /> Ghi worklog theo giai đoạn</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <Label>Giai đoạn</Label>
                <Select value={worklogForm.stage} onChange={e => onWorklogForm({ ...worklogForm, stage: e.target.value })} disabled={!ticket}>
                  {STAGES.map(stage => <option key={stage} value={stage}>{STAGE_LABEL[stage]}</option>)}
                </Select>
              </div>
              <div>
                <Label>Trạng thái tiếp theo</Label>
                <Select value={worklogForm.nextStatus} onChange={e => onWorklogForm({ ...worklogForm, nextStatus: e.target.value })} disabled={!ticket}>
                  <option value="">Không đổi trạng thái</option>
                  {nextStatusOptions.map(status => <option key={status.value} value={status.value}>{pickText(status.label) || STATUS_LABEL[status.value] || status.value}</option>)}
                </Select>
              </div>
              <div>
                <Label>Duyệt chi phí</Label>
                <Select value={worklogForm.approvalStatus} onChange={e => onWorklogForm({ ...worklogForm, approvalStatus: e.target.value })} disabled={!ticket}>
                  <option value="">Không cập nhật</option>
                  <option value="required">Cần duyệt</option>
                  <option value="approved">Đã duyệt</option>
                  <option value="rejected">Từ chối</option>
                </Select>
              </div>
            </div>
            <textarea className="min-h-24 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-500" placeholder="Ghi chú kiểm tra/sửa chữa/nghiệm thu..." value={worklogForm.note} onChange={e => onWorklogForm({ ...worklogForm, note: e.target.value })} disabled={!ticket} />
            <div className="grid gap-3 md:grid-cols-4">
              <Input placeholder="Tên vật tư" value={worklogForm.materialName} onChange={e => onWorklogForm({ ...worklogForm, materialName: e.target.value })} disabled={!ticket} />
              <Input placeholder="Số lượng" value={worklogForm.materialQty} onChange={e => onWorklogForm({ ...worklogForm, materialQty: e.target.value })} disabled={!ticket} />
              <Input placeholder="Đơn giá vật tư" value={worklogForm.materialCost} onChange={e => onWorklogForm({ ...worklogForm, materialCost: e.target.value })} disabled={!ticket} />
              <Input placeholder="Công sửa chữa" value={worklogForm.laborCost} onChange={e => onWorklogForm({ ...worklogForm, laborCost: e.target.value })} disabled={!ticket} />
            </div>
            <MediaUploader
              title="Ảnh/chứng từ giai đoạn này"
              attachments={attachments}
              uploading={uploading}
              disabled={!ticket}
              onUpload={onUpload}
              onRemove={onRemoveMedia}
            />
            <Button onClick={onAddWorklog} disabled={!ticket}><Save className="h-4 w-4" /> Lưu worklog</Button>
          </CardContent>
        </Card>

        <Timeline ticket={ticket} statusCatalogs={statusCatalogs} />
      </div>
    </div>
  );
}

function KnowledgeTab(props: {
  cases: MaintenanceKnowledgeCase[];
  tickets: MaintenanceTicket[];
  categories: MaintenanceCategory[];
  categoryById: Map<string, MaintenanceCategory>;
  filter: { status: string };
  saving: boolean;
  onFilter: (filter: { status: string }) => void;
  onReload: () => void;
  onCreateFromTicket: (ticketId: string) => void;
  onUpdate: (id: string, data: Partial<MaintenanceKnowledgeCase>) => Promise<void>;
  onDelete: (id: string) => void;
  onStatus: (id: string, status: string) => void;
  onPublish: (id: string, targetType: string) => void;
}) {
  const { cases, tickets, categories, categoryById, filter, saving, onFilter, onReload, onCreateFromTicket, onUpdate, onDelete, onStatus, onPublish } = props;
  const [ticketId, setTicketId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editForm, setEditForm] = useState<KnowledgeEditForm>(emptyKnowledgeForm());
  const ticketById = new Map(tickets.map(ticket => [ticket.id, ticket]));
  const readyTickets = tickets.filter(ticket => ['verified', 'completed'].includes(ticket.status));
  const statuses = ['draft', 'reviewing', 'approved', 'published', 'rejected', 'archived'];
  const selectedCase = cases.find(item => item.id === selectedId);
  const selectedTicket = selectedCase ? ticketById.get(selectedCase.sourceTicketId) : undefined;

  function startEdit(item: MaintenanceKnowledgeCase) {
    setSelectedId(item.id);
    setEditingId(item.id);
    setEditForm(knowledgeFormFromCase(item));
  }

  async function saveEdit(item: MaintenanceKnowledgeCase) {
    await onUpdate(item.id, {
      title: { vi: editForm.titleVi.trim(), en: editForm.titleEn.trim() },
      problemSummary: editForm.problemSummary.trim(),
      symptoms: textLines(editForm.symptoms),
      rootCause: editForm.rootCause.trim(),
      diagnosisSteps: textLines(editForm.diagnosisSteps),
      solutionSteps: textLines(editForm.solutionSteps),
      checklist: checklistKnowledgeItems(editForm.checklist),
      tools: namedKnowledgeItems(editForm.tools),
      materials: namedKnowledgeItems(editForm.materials),
      safetyNotes: editForm.safetyNotes.trim(),
      estimatedTimeMinutes: editForm.estimatedTimeMinutes ? Number(editForm.estimatedTimeMinutes) : undefined,
    });
    setEditingId('');
  }

  function deleteCase(item: MaintenanceKnowledgeCase) {
    onDelete(item.id);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" /> Maintenance Knowledge Cases</CardTitle>
          <p className="text-sm text-gray-500">Create reviewed tips, checklists, and Internal RAG payloads from resolved maintenance tickets.</p>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[220px_1fr_auto]">
          <Select value={filter.status} onChange={e => onFilter({ status: e.target.value })}>
            <option value="">All statuses</option>
            {statuses.map(status => <option key={status} value={status}>{status}</option>)}
          </Select>
          <Select value={ticketId} onChange={e => setTicketId(e.target.value)}>
            <option value="">Create from completed/verified ticket</option>
            {readyTickets.map(ticket => <option key={ticket.id} value={ticket.id}>{ticket.ticketCode} - {ticketLocationText(ticket)}</option>)}
          </Select>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Reload</Button>
            <Button onClick={() => ticketId && onCreateFromTicket(ticketId)} disabled={!ticketId} loading={saving}>
              <Plus className="h-4 w-4" /> Create
            </Button>
          </div>
        </CardContent>
      </Card>

      <DataTable
        empty="No knowledge cases yet"
        headers={['Case', 'Source', 'Category', 'Status', 'Draft', 'RAG', 'Actions']}
        rows={cases.map(item => {
          const ticket = ticketById.get(item.sourceTicketId);
          const ragPublished = hasInternalRagPublication(item);
          return [
            <div key="case">
              <p className="font-semibold">{pickText(item.title) || item.id}</p>
              <p className="text-xs text-gray-500">Updated {dateTime(item.updatedAt)}</p>
            </div>,
            <div key="source">
              <p>{ticket?.ticketCode || item.sourceTicketId}</p>
              <p className="text-xs text-gray-500">{ticket ? ticketLocationText(ticket) : ''}</p>
            </div>,
            pickText(categoryById.get(item.categoryId ?? '')?.name) || categories.find(category => category.id === item.categoryId)?.key || 'General',
            <Badge key="status" variant={knowledgeStatusVariant(item.status)}>{item.status}</Badge>,
            <div key="draft" className="max-w-xl space-y-1 text-sm">
              <p className="line-clamp-2">{item.problemSummary || 'No summary'}</p>
              <p className="text-xs text-gray-500">{item.solutionSteps?.length ?? 0} solution steps · {item.diagnosisSteps?.length ?? 0} diagnosis steps</p>
            </div>,
            <Badge key="rag" variant={ragPublished ? 'success' : 'gray'}>{ragPublished ? 'Đã publish RAG' : 'Chưa publish'}</Badge>,
            <div key="actions" className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => {
                setSelectedId(item.id);
                setEditingId('');
              }}>Xem</Button>
              <Button variant="outline" onClick={() => startEdit(item)} disabled={item.status === 'published'}>Sửa</Button>
              <Button variant="outline" onClick={() => onStatus(item.id, 'reviewing')} disabled={item.status !== 'draft'}>Review</Button>
              <Button variant="outline" onClick={() => onStatus(item.id, 'approved')} disabled={!['draft', 'reviewing'].includes(item.status)}>Approve</Button>
              <Button variant="outline" onClick={() => onPublish(item.id, 'internal_rag')} disabled={ragPublished || !['approved', 'published'].includes(item.status)}>
                {ragPublished ? 'Đã publish RAG' : 'Publish RAG'}
              </Button>
              <Button variant="ghost" size="icon" onClick={() => deleteCase(item)} disabled={saving}>
                <Trash2 className="h-4 w-4 text-red-500" />
              </Button>
            </div>,
          ];
        })}
      />
      {selectedCase ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>Nội dung kiến thức</CardTitle>
              <p className="text-sm text-gray-500">
                Đây là phần dùng để tạo tips, helper, checklist và payload Internal RAG cho các case tương tự.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {editingId === selectedCase.id ? (
                <>
                  <Button variant="outline" onClick={() => setEditingId('')} disabled={saving}>Hủy</Button>
                  <Button onClick={() => saveEdit(selectedCase)} loading={saving}><Save className="h-4 w-4" /> Lưu nội dung</Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => startEdit(selectedCase)} disabled={selectedCase.status === 'published'}>Sửa nội dung</Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 rounded-2xl bg-gray-50 p-4 text-sm md:grid-cols-3">
              <div>
                <p className="text-xs font-medium uppercase text-gray-400">Nguồn</p>
                <p className="font-semibold text-gray-900">{selectedTicket?.ticketCode || selectedCase.sourceTicketId}</p>
                <p className="text-gray-500">{selectedTicket ? ticketLocationText(selectedTicket) : '—'}</p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase text-gray-400">Danh mục</p>
                <p className="font-semibold text-gray-900">{pickText(categoryById.get(selectedCase.categoryId ?? '')?.name) || 'General'}</p>
                <p className="text-gray-500">Cập nhật {dateTime(selectedCase.updatedAt)}</p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase text-gray-400">Phạm vi áp dụng</p>
                <p className="font-semibold text-gray-900">{selectedCase.applicability?.locationType ? LOCATION_LABEL[selectedCase.applicability.locationType] ?? selectedCase.applicability.locationType : 'Tất cả vị trí'}</p>
                <p className="text-gray-500">{selectedCase.applicability?.roomNumber ? `Phòng ${selectedCase.applicability.roomNumber}` : selectedCase.applicability?.area ?? selectedCase.applicability?.assetCode ?? '—'}</p>
              </div>
            </div>
            {editingId === selectedCase.id ? (
              <div className="space-y-4">
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Tiêu đề VI</Label>
                    <Input value={editForm.titleVi} onChange={e => setEditForm({ ...editForm, titleVi: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Tiêu đề EN</Label>
                    <Input value={editForm.titleEn} onChange={e => setEditForm({ ...editForm, titleEn: e.target.value })} />
                  </div>
                </div>
                <KnowledgeTextarea label="Tóm tắt vấn đề" value={editForm.problemSummary} onChange={value => setEditForm({ ...editForm, problemSummary: value })} />
                <KnowledgeTextarea label="Dấu hiệu nhận biết (mỗi dòng một ý)" value={editForm.symptoms} onChange={value => setEditForm({ ...editForm, symptoms: value })} />
                <KnowledgeTextarea label="Nguyên nhân gốc" value={editForm.rootCause} onChange={value => setEditForm({ ...editForm, rootCause: value })} />
                <KnowledgeTextarea label="Các bước chẩn đoán (mỗi dòng một bước)" value={editForm.diagnosisSteps} onChange={value => setEditForm({ ...editForm, diagnosisSteps: value })} />
                <KnowledgeTextarea label="Cách xử lý / tips helper (mỗi dòng một bước)" value={editForm.solutionSteps} onChange={value => setEditForm({ ...editForm, solutionSteps: value })} />
                <KnowledgeTextarea label="Checklist hoàn tất (mỗi dòng một việc cần tick)" value={editForm.checklist} onChange={value => setEditForm({ ...editForm, checklist: value })} />
                <div className="grid gap-3 md:grid-cols-3">
                  <KnowledgeTextarea label="Dụng cụ" value={editForm.tools} onChange={value => setEditForm({ ...editForm, tools: value })} />
                  <KnowledgeTextarea label="Vật tư" value={editForm.materials} onChange={value => setEditForm({ ...editForm, materials: value })} />
                  <div className="space-y-1">
                    <Label>Thời gian ước tính (phút)</Label>
                    <Input type="number" min="0" value={editForm.estimatedTimeMinutes} onChange={e => setEditForm({ ...editForm, estimatedTimeMinutes: e.target.value })} />
                  </div>
                </div>
                <KnowledgeTextarea label="Lưu ý an toàn" value={editForm.safetyNotes} onChange={value => setEditForm({ ...editForm, safetyNotes: value })} />
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                <KnowledgeSection title="Tóm tắt vấn đề" value={selectedCase.problemSummary} />
                <KnowledgeSection title="Nguyên nhân gốc" value={selectedCase.rootCause} />
                <KnowledgeSection title="Dấu hiệu nhận biết" items={selectedCase.symptoms} />
                <KnowledgeSection title="Các bước chẩn đoán" items={selectedCase.diagnosisSteps} numbered />
                <KnowledgeSection title="Cách xử lý / tips helper" items={selectedCase.solutionSteps} numbered />
                <KnowledgeSection title="Checklist hoàn tất" items={selectedCase.checklist?.map(knowledgeEntryText)} numbered />
                <KnowledgeSection title="Dụng cụ" items={selectedCase.tools?.map(knowledgeEntryText)} />
                <KnowledgeSection title="Vật tư" items={selectedCase.materials?.map(knowledgeEntryText)} />
                <KnowledgeSection title="Lưu ý an toàn" value={selectedCase.safetyNotes} />
                <KnowledgeSection title="Người liên quan" value={knowledgeActorsText(selectedCase)} />
                <KnowledgeSection title="Meta RAG" value={`Thời gian ước tính: ${selectedCase.estimatedTimeMinutes ? `${selectedCase.estimatedTimeMinutes} phút` : '—'}\nTrạng thái Internal RAG: ${hasInternalRagPublication(selectedCase) ? 'Đã publish' : 'Chưa publish'}`} />
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function KnowledgeTextarea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-1">
      <Label>{label}</Label>
      <textarea
        value={value}
        onChange={event => onChange(event.target.value)}
        className="min-h-24 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />
    </div>
  );
}

function KnowledgeSection({ title, value, items, numbered }: { title: string; value?: string; items?: string[]; numbered?: boolean }) {
  const rows = items?.filter(Boolean) ?? [];
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4">
      <p className="mb-2 text-sm font-semibold text-gray-900">{title}</p>
      {rows.length > 0 ? (
        numbered ? (
          <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
            {rows.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
          </ol>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
            {rows.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
          </ul>
        )
      ) : (
        <p className="whitespace-pre-wrap text-sm text-gray-700">{value || '—'}</p>
      )}
    </div>
  );
}

function CategoriesTab({ categories, form, saving, onForm, onCreate, onDelete }: {
  categories: MaintenanceCategory[];
  form: { key: string; nameVi: string; nameEn: string; descriptionVi: string; priority: string };
  saving: boolean;
  onForm: (form: { key: string; nameVi: string; nameEn: string; descriptionVi: string; priority: string }) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Danh mục lỗi/bảo trì</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-5">
          <Input placeholder="key: air_conditioner" value={form.key} onChange={e => onForm({ ...form, key: e.target.value })} />
          <Input placeholder="Tên VI" value={form.nameVi} onChange={e => onForm({ ...form, nameVi: e.target.value })} />
          <Input placeholder="Tên EN" value={form.nameEn} onChange={e => onForm({ ...form, nameEn: e.target.value })} />
          <Input placeholder="Ưu tiên" value={form.priority} onChange={e => onForm({ ...form, priority: e.target.value })} />
          <Button onClick={onCreate} loading={saving}><Plus className="h-4 w-4" /> Thêm</Button>
        </div>
        <Input placeholder="Mô tả ngắn" value={form.descriptionVi} onChange={e => onForm({ ...form, descriptionVi: e.target.value })} />
        <DataTable
          empty="Chưa có danh mục lỗi"
          headers={['Tên', 'Key', 'Mô tả', 'Trạng thái', '']}
          rows={categories.map(category => [
            pickText(category.name),
            category.key,
            pickText(category.description) || '—',
            <Badge key="enabled" variant={category.enabled === false ? 'gray' : 'success'}>{category.enabled === false ? 'Ẩn' : 'Hiện'}</Badge>,
            <Button key="delete" variant="ghost" size="icon" onClick={() => onDelete(category.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>,
          ])}
        />
      </CardContent>
    </Card>
  );
}

function ReportsTab({ report, tickets, expenseRecords, filter, onFilter, onReload }: {
  report: MaintenanceReport | null;
  tickets: MaintenanceTicket[];
  expenseRecords: ExpenseRecord[];
  filter: { from: string; to: string };
  onFilter: (filter: { from: string; to: string }) => void;
  onReload: () => void;
}) {
  const totalCost = expenseRecords.reduce((sum, record) => sum + Number(record.amount ?? 0), 0);
  const pendingCost = expenseRecords.filter(record => record.status === 'pending_approval').reduce((sum, record) => sum + Number(record.amount ?? 0), 0);
  const approvedCost = expenseRecords.filter(record => record.status === 'approved' || record.status === 'auto_approved').reduce((sum, record) => sum + Number(record.amount ?? 0), 0);
  const rejectedCost = expenseRecords.filter(record => record.status === 'rejected').reduce((sum, record) => sum + Number(record.amount ?? 0), 0);
  const sla = countSla(tickets);
  const byCategory = expenseRecords.reduce<Record<string, number>>((acc, record) => {
    acc[record.category] = (acc[record.category] ?? 0) + Number(record.amount ?? 0);
    return acc;
  }, {});
  const costByTicket = expenseRecords.reduce<Record<string, TicketExpenseSummary>>((acc, record) => {
    const current = acc[record.sourceId] ?? emptyExpenseSummary();
    const amount = Number(record.amount ?? 0);
    current.total += amount;
    current.currency = record.currency ?? current.currency;
    current.recordCount += 1;
    current.hasPending = current.hasPending || record.status === 'pending_approval';
    if (record.status === 'pending_approval') current.pending += amount;
    acc[record.sourceId] = current;
    return acc;
  }, {});
  const ticketById = new Map(tickets.map(ticket => [ticket.id, ticket]));
  const topTickets = Object.entries(costByTicket)
    .map(([ticketId, expense]) => ({ ticket: ticketById.get(ticketId), expense, ticketId }))
    .filter(item => item.expense.total > 0)
    .sort((left, right) => right.expense.total - left.expense.total)
    .slice(0, 5);
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Báo cáo bảo trì</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
            <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
            <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Xem báo cáo</Button>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Metric title="Tổng ticket" value={report?.totalTickets ?? 0} />
            <Metric title="Đang mở" value={report?.activeTickets ?? 0} tone="amber" />
            <Metric title="Quá hạn phản hồi" value={sla.responseOverdue} tone={sla.responseOverdue > 0 ? 'danger' : undefined} />
            <Metric title="Quá hạn hoàn thành" value={sla.completionOverdue} tone={sla.completionOverdue > 0 ? 'danger' : undefined} />
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Metric title="Tổng chi phí" value={money(totalCost)} />
            <Metric title="Chờ duyệt" value={money(pendingCost)} tone="amber" />
            <Metric title="Đã ghi nhận" value={money(approvedCost)} />
            <Metric title="Bị từ chối" value={money(rejectedCost)} />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <Metric title="Ticket có chi phí" value={Object.keys(costByTicket).length} />
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <SummaryCard title="Theo trạng thái" data={report?.byStatus ?? {}} label={value => STATUS_LABEL[value] ?? value} />
        <SummaryCard title="Theo mức độ" data={report?.bySeverity ?? {}} label={value => SEVERITY_LABEL[value] ?? value} />
        <SummaryCard title="Chi phí theo nhóm" data={byCategory} label={value => EXPENSE_CATEGORY_LABEL[value] ?? value} valueFormatter={value => money(value)} />
        <Card>
          <CardHeader><CardTitle>Top ticket theo chi phí</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {topTickets.length === 0 ? <Empty message="Chưa có chi phí phát sinh" /> : topTickets.map(({ ticket, expense, ticketId }) => (
              <div key={ticketId} className="flex items-start justify-between gap-3 rounded-xl bg-gray-50 px-3 py-2 text-sm">
                <div>
                  <p className="font-semibold text-gray-900">{ticket?.ticketCode ?? ticketId}</p>
                  <p className="text-xs text-gray-500">{ticket ? ticketLocationText(ticket) : 'Ticket ngoài bộ lọc hiện tại'}</p>
                  {expense.hasPending ? <p className="text-xs font-medium text-amber-600">Có chi phí chưa duyệt</p> : null}
                </div>
                <p className="font-semibold text-gray-900">{money(expense.total, expense.currency)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function MediaUploader({ title, attachments, uploading, disabled, onUpload, onRemove }: {
  title: string;
  attachments: MaintenanceMedia[];
  uploading: boolean;
  disabled?: boolean;
  onUpload: (files: FileList | null) => void;
  onRemove: (media: MaintenanceMedia, index: number) => void;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="flex items-center gap-2"><ImagePlus className="h-4 w-4" /> {title}</Label>
        <label className={disabled ? 'cursor-not-allowed rounded-xl border bg-white px-3 py-2 text-sm text-gray-400' : 'cursor-pointer rounded-xl border bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100'}>
          {uploading ? 'Đang upload...' : 'Chọn ảnh/video'}
          <input
            type="file"
            accept="image/*,video/*"
            multiple
            disabled={disabled || uploading}
            className="hidden"
            onChange={event => {
              onUpload(event.target.files);
              event.target.value = '';
            }}
          />
        </label>
      </div>
      {attachments.length > 0 && (
        <MediaGallery items={attachments} size="medium" onRemove={onRemove} />
      )}
    </div>
  );
}

function TicketCostCell({ expense, approvalStatus }: { expense: TicketExpenseSummary; approvalStatus?: string }) {
  if (expense.total <= 0) return <span className="text-gray-400">—</span>;
  return (
    <div className="space-y-1">
      <p className="font-semibold text-gray-900">{money(expense.total, expense.currency)}</p>
      {expense.hasPending || approvalStatus === 'required' ? (
        <Badge variant="warning">Chưa duyệt {expense.pending > 0 ? money(expense.pending, expense.currency) : ''}</Badge>
      ) : (
        <p className="text-xs text-emerald-600">Đã ghi nhận</p>
      )}
      {expense.recordCount > 0 ? <p className="text-xs text-gray-400">{expense.recordCount} dòng chi phí</p> : null}
    </div>
  );
}

function TicketSlaCell({ ticket }: { ticket: MaintenanceTicket }) {
  const responded = Boolean(ticket.respondedAt || ticket.status !== 'submitted');
  const completed = isTicketEnded(ticket.status);
  if (!ticket.responseDueAt && !ticket.completionDueAt) return <span className="text-gray-400">Chưa có SLA</span>;
  return (
    <div className="space-y-1.5">
      {ticket.responseDueAt ? (
        <div>
          <Badge variant={dueVariant(ticket.responseDueAt, responded)}>
            Phản hồi: {responded ? 'đã phản hồi' : dueDistance(ticket.responseDueAt)}
          </Badge>
          <p className="mt-0.5 text-xs text-gray-400">{dateTime(ticket.responseDueAt)}</p>
        </div>
      ) : null}
      {ticket.completionDueAt ? (
        <div>
          <Badge variant={dueVariant(ticket.completionDueAt, completed)}>
            Hoàn thành: {completed ? 'đã kết thúc' : dueDistance(ticket.completionDueAt)}
          </Badge>
          <p className="mt-0.5 text-xs text-gray-400">{dateTime(ticket.completionDueAt)}</p>
        </div>
      ) : null}
    </div>
  );
}

function MediaGallery({ items, size = 'medium', onRemove }: { items: MaintenanceMedia[]; size?: 'small' | 'medium'; onRemove?: (media: MaintenanceMedia, index: number) => void }) {
  const [index, setIndex] = useState<number | null>(null);
  const current = index === null ? null : items[index];
  const thumbClass = size === 'small' ? 'h-16 w-16' : 'h-28 w-32';

  if (!items.length) return null;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {items.map((media, itemIndex) => (
          <div key={`${media.publicId ?? media.url}-${itemIndex}`} className="group relative">
            <button
              type="button"
              onClick={() => setIndex(itemIndex)}
              className={`${thumbClass} overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm transition hover:ring-2 hover:ring-indigo-400`}
            >
              {media.type === 'video' || media.resourceType === 'video'
                ? <video src={media.url} className="h-full w-full object-cover" />
                : <img src={media.url} alt={media.originalName ?? 'Ảnh bảo trì'} className="h-full w-full object-cover" />}
            </button>
            {onRemove ? (
              <button
                type="button"
                onClick={() => onRemove(media, itemIndex)}
                className="absolute right-1 top-1 rounded-full bg-white/90 p-1.5 text-red-600 opacity-0 shadow transition group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {current ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <button type="button" onClick={() => setIndex(null)} className="absolute right-4 top-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20">
            <X className="h-5 w-5" />
          </button>
          {items.length > 1 ? (
            <button type="button" onClick={() => setIndex((index! - 1 + items.length) % items.length)} className="absolute left-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20">
              <ChevronLeft className="h-6 w-6" />
            </button>
          ) : null}
          <div className="max-h-[88vh] max-w-[88vw] overflow-hidden rounded-2xl bg-black shadow-2xl">
            {current.type === 'video' || current.resourceType === 'video'
              ? <video src={current.url} controls autoPlay className="max-h-[88vh] max-w-[88vw]" />
              : <img src={current.url} alt={current.originalName ?? 'Ảnh bảo trì'} className="max-h-[88vh] max-w-[88vw] object-contain" />}
          </div>
          {items.length > 1 ? (
            <button type="button" onClick={() => setIndex((index! + 1) % items.length)} className="absolute right-4 rounded-full bg-white/10 p-3 text-white hover:bg-white/20">
              <ChevronRight className="h-6 w-6" />
            </button>
          ) : null}
          <div className="absolute bottom-4 rounded-full bg-black/60 px-4 py-2 text-sm text-white">
            {(index ?? 0) + 1}/{items.length}
          </div>
        </div>
      ) : null}
    </>
  );
}

function Timeline({ ticket, statusCatalogs }: { ticket: MaintenanceTicket | null; statusCatalogs: StatusCatalog[] }) {
  if (!ticket) return <Card><CardContent><Empty message="Chọn ticket để xem timeline" /></CardContent></Card>;
  const events = (ticket.events ?? []).slice().sort((left, right) => new Date(right.createdAt ?? 0).getTime() - new Date(left.createdAt ?? 0).getTime());
  return (
    <Card>
      <CardHeader><CardTitle>Timeline đầy đủ</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {events.length === 0 ? <Empty message="Chưa có event" /> : events.map(event => (
          <div key={event.id} className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="info">{STAGE_LABEL[event.stage ?? 'general'] ?? event.stage ?? 'general'}</Badge>
                  <p className="font-semibold text-gray-900">{event.eventType}</p>
                  {event.fromStatus || event.toStatus ? <span className="text-sm text-gray-500">{event.fromStatus ? statusLabel(event.fromStatus, statusCatalogs) : '—'} → {event.toStatus ? statusLabel(event.toStatus, statusCatalogs) : '—'}</span> : null}
                </div>
                <p className="mt-1 text-sm text-gray-600">{event.note || '—'}</p>
                <p className="mt-1 text-xs text-gray-400">Actor: {event.actor || 'system'}</p>
              </div>
              <span className="text-xs text-gray-500">{dateTime(event.createdAt)}</span>
            </div>
            <div className="mt-3 grid gap-2 text-xs text-gray-600 md:grid-cols-3">
              {event.materials?.length ? <EventBox title="Vật tư" value={event.materials.map(item => `${item.name || 'Vật tư'} x${item.quantity ?? 1} · ${money(item.totalCost ?? item.unitCost ?? 0)}`).join('\n')} /> : null}
              {event.laborItems?.length ? <EventBox title="Công" value={event.laborItems.map(item => `${item.name || 'Công'} · ${money(item.cost ?? 0)}`).join('\n')} /> : null}
              {event.attachments?.length ? (
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="mb-2 font-semibold text-gray-700">Ảnh/chứng từ</p>
                  <MediaGallery items={normalizeMediaList(event.attachments)} size="medium" />
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function EventBox({ title, value }: { title: string; value: string }) {
  return (
    <div className="whitespace-pre-wrap rounded-xl bg-gray-50 p-3">
      <p className="mb-1 font-semibold text-gray-700">{title}</p>
      {value}
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={active ? 'rounded-xl bg-white px-4 py-2 text-sm font-semibold text-amber-700 shadow' : 'rounded-xl px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/70'}
    >
      {children}
    </button>
  );
}

function Metric({ title, value, tone }: { title: string; value: string | number; tone?: 'amber' | 'danger' }) {
  const className = tone === 'danger'
    ? 'rounded-2xl border border-red-200 bg-red-50 p-4'
    : tone === 'amber'
      ? 'rounded-2xl border border-amber-200 bg-amber-50 p-4'
      : 'rounded-2xl border bg-white p-4';
  return (
    <div className={className}>
      <p className="text-sm text-gray-500">{title}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function SummaryCard({ title, data, label, valueFormatter }: { title: string; data: Record<string, number>; label: (value: string) => string; valueFormatter?: (value: number) => string }) {
  const entries = Object.entries(data);
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {entries.length === 0 ? <Empty message="Chưa có dữ liệu" /> : entries.map(([key, value]) => (
          <div key={key} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-sm">
            <span>{label(key)}</span>
            <span className="font-semibold">{valueFormatter ? valueFormatter(value) : value}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DataTable({ headers, rows, empty }: { headers: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-left text-gray-500">
          <tr>{headers.map(header => <th key={header} className="p-3 font-medium">{header}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {rows.length === 0 ? (
            <tr><td colSpan={headers.length}><Empty message={empty} /></td></tr>
          ) : rows.map((row, index) => (
            <tr key={index} className="hover:bg-gray-50">
              {row.map((cell, cellIndex) => <td key={cellIndex} className="p-3 align-top">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function statusVariant(status: string) {
  if (['completed', 'verified', 'resolved', 'approved'].includes(status)) return 'success';
  if (['cancelled', 'rejected', 'duplicate'].includes(status)) return 'danger';
  if (['approval_required', 'waiting_parts', 'external_vendor_required', 'on_hold'].includes(status)) return 'warning';
  return 'info';
}

function knowledgeStatusVariant(status: string) {
  if (['approved', 'published'].includes(status)) return 'success';
  if (['rejected', 'archived'].includes(status)) return 'danger';
  if (status === 'reviewing') return 'warning';
  return 'gray';
}
