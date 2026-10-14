'use client';

import { useEffect, useState } from 'react';
import { expenseApi, hotelApi, maintenanceApi } from '@/api/client';
import type { Hotel } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { CheckCircle2, CreditCard, RefreshCw, XCircle } from 'lucide-react';

type Tab = 'approvals' | 'records' | 'reports';
type ExpenseApproval = {
  id: string;
  sourceType: string;
  sourceId: string;
  departmentKey?: string;
  approvalType: string;
  status: string;
  amount: string;
  currency: string;
  reason?: string;
  requestedByName?: string;
  approvedByName?: string;
  rejectedByName?: string;
  rejectedReason?: string;
  items?: Array<Record<string, any>>;
  attachments?: Array<Record<string, any>>;
  createdAt?: string;
};
type ExpenseRecord = {
  id: string;
  sourceType: string;
  sourceId: string;
  departmentKey?: string;
  category: string;
  itemName: string;
  quantity: string;
  unitCost: string;
  amount: string;
  currency: string;
  status: string;
  requestedByName?: string;
  approvedByName?: string;
  rejectedByName?: string;
  createdAt?: string;
};
type ExpenseReport = {
  totalRecords: number;
  officialAmount: number;
  pendingAmount: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, number>;
  bySourceType: Record<string, number>;
};
type MaintenanceTicket = {
  id: string;
  ticketCode: string;
  title?: string | Record<string, string>;
  description?: string;
  severity?: string;
  status?: string;
  locationType?: string;
  roomNumber?: string;
  area?: string;
  assetCode?: string;
  createdAt?: string;
};

const APPROVAL_STATUSES = [
  { value: 'pending', label: 'Chờ duyệt' },
  { value: 'approved', label: 'Đã duyệt' },
  { value: 'rejected', label: 'Từ chối' },
  { value: 'cancelled', label: 'Đã hủy' },
];
const RECORD_STATUSES = [
  { value: 'pending_approval', label: 'Chờ duyệt' },
  { value: 'auto_approved', label: 'Tự duyệt' },
  { value: 'approved', label: 'Đã duyệt' },
  { value: 'rejected', label: 'Từ chối' },
  { value: 'voided', label: 'Đã hủy' },
];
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

function money(value: string | number | undefined, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

function dateTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN') : '—';
}

function compactParams<T extends Record<string, any>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== '' && item !== undefined)) as T;
}

function pickText(value: string | Record<string, string> | undefined) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

export default function ExpenseApprovalsPage() {
  const [tab, setTab] = useState<Tab>('approvals');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [approvals, setApprovals] = useState<ExpenseApproval[]>([]);
  const [records, setRecords] = useState<ExpenseRecord[]>([]);
  const [report, setReport] = useState<ExpenseReport | null>(null);
  const [maintenanceTickets, setMaintenanceTickets] = useState<MaintenanceTicket[]>([]);
  const [approvalFilter, setApprovalFilter] = useState({ status: 'pending', sourceType: '', from: '', to: '' });
  const [recordFilter, setRecordFilter] = useState({ status: '', sourceType: '', from: '', to: '' });
  const [reportFilter, setReportFilter] = useState({ from: '', to: '' });
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);

  useEffect(() => {
    hotelApi.list().then(res => {
      const rows = res.data ?? [];
      setHotels(rows);
      setHotelSlug(rows[0]?.slug ?? '');
    }).catch(() => setHotels([]));
  }, []);

  useEffect(() => {
    if (hotelSlug) loadData();
  }, [hotelSlug]);

  async function loadData() {
    setLoading(true);
    try {
      const [approvalRes, recordRes, reportRes, maintenanceRes] = await Promise.all([
        expenseApi.listApprovals(hotelSlug, compactParams(approvalFilter)),
        expenseApi.listRecords(hotelSlug, compactParams(recordFilter)),
        expenseApi.reportSummary(hotelSlug, compactParams(reportFilter)),
        maintenanceApi.listTickets(hotelSlug),
      ]);
      setApprovals(approvalRes.data ?? []);
      setRecords(recordRes.data ?? []);
      setReport(reportRes.data ?? null);
      setMaintenanceTickets(maintenanceRes.data ?? []);
    } finally {
      setLoading(false);
    }
  }

  async function reloadApprovals() {
    const [res, maintenanceRes] = await Promise.all([
      expenseApi.listApprovals(hotelSlug, compactParams(approvalFilter)),
      maintenanceApi.listTickets(hotelSlug),
    ]);
    setApprovals(res.data ?? []);
    setMaintenanceTickets(maintenanceRes.data ?? []);
  }

  async function reloadRecords() {
    const res = await expenseApi.listRecords(hotelSlug, compactParams(recordFilter));
    setRecords(res.data ?? []);
  }

  async function reloadReport() {
    const res = await expenseApi.reportSummary(hotelSlug, compactParams(reportFilter));
    setReport(res.data ?? null);
  }

  async function decide(item: ExpenseApproval, decision: 'approved' | 'rejected') {
    const note = prompt(decision === 'approved' ? 'Ghi chú duyệt nếu có' : 'Lý do từ chối');
    if (decision === 'rejected' && !note) return;
    try {
      await expenseApi.decideApproval(hotelSlug, item.id, { decision, note: note || undefined });
      setToast({ msg: decision === 'approved' ? 'Đã duyệt chi phí' : 'Đã từ chối chi phí', type: 'success' });
      await loadData();
    } catch {
      setToast({ msg: 'Không cập nhật được yêu cầu duyệt', type: 'error' });
    }
  }

  function openSource(item: ExpenseApproval) {
    if (item.sourceType === 'maintenance_ticket') {
      window.open(`/maintenance?hotel=${encodeURIComponent(hotelSlug)}&ticket=${encodeURIComponent(item.sourceId)}`, '_blank');
    }
  }

  const maintenanceById = new Map(maintenanceTickets.map(ticket => [ticket.id, ticket]));

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Vận hành / Chi phí</p>
          <h1 className="flex items-center gap-2 text-3xl font-bold text-gray-900"><CreditCard className="h-8 w-8 text-emerald-600" /> Duyệt chi phí</h1>
          <p className="mt-1 text-sm text-gray-500">Tổng hợp mọi chi phí phát sinh và luồng duyệt chi phí từ maintenance/work order.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="w-72">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadData} disabled={!hotelSlug || loading}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl bg-gray-100 p-2">
        <TabButton active={tab === 'approvals'} onClick={() => setTab('approvals')}>Yêu cầu duyệt</TabButton>
        <TabButton active={tab === 'records'} onClick={() => setTab('records')}>Sổ chi phí</TabButton>
        <TabButton active={tab === 'reports'} onClick={() => setTab('reports')}>Báo cáo</TabButton>
      </div>

      {loading ? <Spinner /> : (
        <>
          {tab === 'approvals' && (
            <Card>
              <CardHeader><CardTitle>Yêu cầu duyệt chi phí</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <FilterBar>
                  <Select value={approvalFilter.status} onChange={e => setApprovalFilter({ ...approvalFilter, status: e.target.value })}>
                    <option value="">Tất cả trạng thái</option>
                    {APPROVAL_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </Select>
                  <Select value={approvalFilter.sourceType} onChange={e => setApprovalFilter({ ...approvalFilter, sourceType: e.target.value })}>
                    <option value="">Tất cả nguồn</option>
                    <option value="maintenance_ticket">Maintenance</option>
                  </Select>
                  <Input type="date" value={approvalFilter.from} onChange={e => setApprovalFilter({ ...approvalFilter, from: e.target.value })} />
                  <Input type="date" value={approvalFilter.to} onChange={e => setApprovalFilter({ ...approvalFilter, to: e.target.value })} />
                  <Button variant="outline" onClick={reloadApprovals}><RefreshCw className="h-4 w-4" /> Lọc</Button>
                </FilterBar>
                <DataTable
                  empty="Chưa có yêu cầu duyệt"
                  headers={['Nguồn', 'Tóm tắt ticket', 'Loại', 'Số tiền', 'Người yêu cầu', 'Chi tiết', 'Trạng thái', 'Thao tác']}
                  rows={approvals.map(item => [
                    <SourceCell key="source" item={item} ticket={maintenanceById.get(item.sourceId)} onOpen={() => openSource(item)} />,
                    <TicketSummaryCell key="summary" ticket={maintenanceById.get(item.sourceId)} />,
                    item.approvalType,
                    money(item.amount, item.currency),
                    item.requestedByName || '—',
                    <div key="items" className="max-w-md text-xs text-gray-600">{(item.items ?? []).map(row => `${row.itemName || row.name} · ${money(row.amount ?? row.totalCost ?? 0, item.currency)}`).join('\n') || item.reason || '—'}</div>,
                    <Badge key="status" variant={item.status === 'approved' ? 'success' : item.status === 'rejected' ? 'danger' : 'warning'}>{approvalStatusLabel(item.status)}</Badge>,
                    item.status === 'pending' ? (
                      <div key="actions" className="flex gap-2">
                        <Button size="sm" onClick={() => decide(item, 'approved')}><CheckCircle2 className="h-4 w-4" /> Duyệt</Button>
                        <Button size="sm" variant="outline" onClick={() => decide(item, 'rejected')}><XCircle className="h-4 w-4" /> Từ chối</Button>
                      </div>
                    ) : '—',
                  ])}
                />
              </CardContent>
            </Card>
          )}
          {tab === 'records' && (
            <Card>
              <CardHeader><CardTitle>Sổ chi phí</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <FilterBar>
                  <Select value={recordFilter.status} onChange={e => setRecordFilter({ ...recordFilter, status: e.target.value })}>
                    <option value="">Tất cả trạng thái</option>
                    {RECORD_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </Select>
                  <Select value={recordFilter.sourceType} onChange={e => setRecordFilter({ ...recordFilter, sourceType: e.target.value })}>
                    <option value="">Tất cả nguồn</option>
                    <option value="maintenance_ticket">Maintenance</option>
                  </Select>
                  <Input type="date" value={recordFilter.from} onChange={e => setRecordFilter({ ...recordFilter, from: e.target.value })} />
                  <Input type="date" value={recordFilter.to} onChange={e => setRecordFilter({ ...recordFilter, to: e.target.value })} />
                  <Button variant="outline" onClick={reloadRecords}><RefreshCw className="h-4 w-4" /> Lọc</Button>
                </FilterBar>
                <DataTable
                  empty="Chưa có chi phí"
                  headers={['Khoản mục', 'Nguồn', 'Loại', 'SL/Đơn giá', 'Số tiền', 'Trạng thái']}
                  rows={records.map(record => [
                    <div key="item"><p className="font-semibold">{record.itemName}</p><p className="text-xs text-gray-500">{dateTime(record.createdAt)}</p></div>,
                    <div key="source">{record.sourceType}<p className="text-xs text-gray-500">{record.sourceId}</p></div>,
                    record.category,
                    `${record.quantity} x ${money(record.unitCost, record.currency)}`,
                    money(record.amount, record.currency),
                    <Badge key="status" variant={record.status === 'approved' || record.status === 'auto_approved' ? 'success' : record.status === 'rejected' ? 'danger' : 'warning'}>{recordStatusLabel(record.status)}</Badge>,
                  ])}
                />
              </CardContent>
            </Card>
          )}
          {tab === 'reports' && (
            <div className="space-y-6">
              <Card>
                <CardHeader><CardTitle>Báo cáo chi phí</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <FilterBar>
                    <Input type="date" value={reportFilter.from} onChange={e => setReportFilter({ ...reportFilter, from: e.target.value })} />
                    <Input type="date" value={reportFilter.to} onChange={e => setReportFilter({ ...reportFilter, to: e.target.value })} />
                    <Button variant="outline" onClick={reloadReport}><RefreshCw className="h-4 w-4" /> Xem báo cáo</Button>
                  </FilterBar>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Metric title="Số dòng chi phí" value={report?.totalRecords ?? 0} />
                    <Metric title="Chi phí chính thức" value={money(report?.officialAmount ?? 0)} />
                    <Metric title="Đang chờ duyệt" value={money(report?.pendingAmount ?? 0)} tone="amber" />
                  </div>
                </CardContent>
              </Card>
              <div className="grid gap-6 lg:grid-cols-3">
                <SummaryCard title="Theo trạng thái" data={report?.byStatus ?? {}} label={recordStatusLabel} />
                <SummaryCard title="Theo loại" data={report?.byCategory ?? {}} label={value => value} />
                <SummaryCard title="Theo nguồn" data={report?.bySourceType ?? {}} label={value => value} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 md:grid-cols-5">{children}</div>;
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={active ? 'rounded-xl bg-white px-4 py-2 text-sm font-semibold text-emerald-700 shadow' : 'rounded-xl px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/70'}>
      {children}
    </button>
  );
}

function Metric({ title, value, tone }: { title: string; value: string | number; tone?: 'amber' }) {
  return (
    <div className={tone === 'amber' ? 'rounded-2xl border border-amber-200 bg-amber-50 p-4' : 'rounded-2xl border bg-white p-4'}>
      <p className="text-sm text-gray-500">{title}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function SummaryCard({ title, data, label }: { title: string; data: Record<string, number>; label: (value: string) => string }) {
  const entries = Object.entries(data);
  return (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {entries.length === 0 ? <Empty message="Chưa có dữ liệu" /> : entries.map(([key, value]) => (
          <div key={key} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-sm">
            <span>{label(key)}</span>
            <span className="font-semibold">{value}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function SourceCell({ item, ticket, onOpen }: { item: ExpenseApproval; ticket?: MaintenanceTicket; onOpen: () => void }) {
  const canOpen = item.sourceType === 'maintenance_ticket';
  return (
    <div>
      <button
        type="button"
        onClick={canOpen ? onOpen : undefined}
        className={canOpen ? 'text-left font-semibold text-emerald-700 hover:text-emerald-900 hover:underline' : 'text-left font-semibold text-gray-900'}
      >
        {sourceTypeLabel(item.sourceType)}
      </button>
      <p className="text-xs text-gray-500">{ticket?.ticketCode ?? item.sourceId}</p>
      {ticket?.createdAt ? <p className="text-xs text-gray-400">Tạo ticket: {dateTime(ticket.createdAt)}</p> : null}
    </div>
  );
}

function TicketSummaryCell({ ticket }: { ticket?: MaintenanceTicket }) {
  if (!ticket) return <span className="text-gray-400">Không tải được thông tin nguồn</span>;
  const location = ticket.roomNumber ? `Phòng ${ticket.roomNumber}` : ticket.area || LOCATION_LABEL[ticket.locationType ?? ''] || ticket.locationType || '—';
  const issue = pickText(ticket.title) || ticket.description || ticket.assetCode || '—';
  return (
    <div className="max-w-sm space-y-1">
      <p className="font-medium text-gray-900">{location}</p>
      <p className="line-clamp-2 text-xs text-gray-600">{issue}</p>
      <div className="flex flex-wrap gap-1">
        <Badge variant={ticket.severity === 'urgent' ? 'danger' : ticket.severity === 'high' ? 'warning' : 'gray'}>
          {SEVERITY_LABEL[ticket.severity ?? ''] ?? ticket.severity ?? '—'}
        </Badge>
        {ticket.status ? <Badge variant="info">{ticket.status}</Badge> : null}
      </div>
    </div>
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
              {row.map((cell, cellIndex) => <td key={cellIndex} className="whitespace-pre-wrap p-3 align-top">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function approvalStatusLabel(value: string) {
  return APPROVAL_STATUSES.find(item => item.value === value)?.label ?? value;
}

function recordStatusLabel(value: string) {
  return RECORD_STATUSES.find(item => item.value === value)?.label ?? value;
}

function sourceTypeLabel(value: string) {
  if (value === 'maintenance_ticket') return 'Phiếu bảo trì';
  if (value === 'service_submission') return 'Yêu cầu dịch vụ';
  if (value === 'laundry_order') return 'Đơn giặt là';
  if (value === 'food_order') return 'Đơn đặt món';
  return value;
}
