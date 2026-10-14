'use client';
import { useEffect, useMemo, useState } from 'react';
import { hotelApi, transportApi } from '@/api/client';
import type { Hotel } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { BarChart3, CarFront, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';

type Tab = 'requests' | 'partners' | 'reports';
type TransportPartner = { id: string; name: string; contactName?: string; phone?: string; zalo?: string; whatsapp?: string; vehicleTags?: string[]; note?: string; enabled?: boolean };
type TransportRequest = {
  id: string;
  requestCode: string;
  requestType: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  guestName?: string;
  guestPhone?: string;
  contactMethod?: string;
  roomNumber?: string;
  pickupLocation?: string;
  dropoffLocation?: string;
  pickupTime?: string;
  flightNumber?: string;
  flightTime?: string;
  passengerCount?: number;
  luggageCount?: number;
  vehiclePreference?: string;
  durationText?: string;
  partnerId?: string;
  partnerName?: string;
  driverName?: string;
  driverPhone?: string;
  vehiclePlate?: string;
  partnerPrice?: string;
  guestPrice?: string;
  currency: string;
  note?: string;
  internalNote?: string;
  createdAt: string;
};
type TransportReport = {
  totalRequests: number;
  completedRequests: number;
  cancelledRequests: number;
  quotedAmount: number;
  paidAmount: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
};
type StatusCatalogItem = { value: string; label?: string | Record<string, string>; metadata?: Record<string, any>; priority?: number; terminal?: boolean };

const REQUEST_TYPES = [
  { value: 'airport_pickup', label: 'Đón sân bay' },
  { value: 'airport_dropoff', label: 'Tiễn sân bay' },
  { value: 'point_transfer', label: 'Điểm đến bất kỳ' },
  { value: 'hourly_rental', label: 'Thuê theo giờ' },
  { value: 'daily_rental', label: 'Thuê theo ngày' },
  { value: 'custom', label: 'Yêu cầu khác' },
];

const STATUSES = [
  { value: 'submitted', label: 'Mới gửi' },
  { value: 'checking', label: 'Đang kiểm tra' },
  { value: 'quote_pending', label: 'Chờ báo giá' },
  { value: 'quoted', label: 'Đã báo giá' },
  { value: 'quote_rejected', label: 'Khách chưa đồng ý giá' },
  { value: 'guest_confirmed', label: 'Khách xác nhận' },
  { value: 'partner_confirmed', label: 'Nhà xe xác nhận' },
  { value: 'scheduled', label: 'Đã lên lịch' },
  { value: 'in_progress', label: 'Đang thực hiện' },
  { value: 'completed', label: 'Hoàn thành' },
  { value: 'cancelled', label: 'Đã hủy' },
  { value: 'no_show', label: 'No-show' },
];
const PRICE_LOCKED_STATUSES = ['guest_confirmed', 'partner_confirmed', 'scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'];

const PAYMENT_STATUSES = [
  { value: 'unpaid', label: 'Chưa thanh toán' },
  { value: 'paid', label: 'Đã thanh toán' },
  { value: 'refunded', label: 'Đã hoàn tiền' },
  { value: 'voided', label: 'Đã hủy thanh toán' },
];

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Tiền mặt' },
  { value: 'bank_transfer', label: 'Chuyển khoản' },
  { value: 'card', label: 'Thẻ' },
  { value: 'qr', label: 'QR' },
  { value: 'room_charge', label: 'Ghi nợ phòng' },
  { value: 'other', label: 'Khác' },
];

function money(value: string | number | undefined, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

function dateTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN') : '—';
}

function statusLabel(value: string) {
  return STATUSES.find(item => item.value === value)?.label ?? value;
}

function localizedStatusLabel(item?: StatusCatalogItem) {
  if (!item?.label) return '';
  if (typeof item.label === 'string') return item.label;
  return item.label.vi ?? item.label.en ?? Object.values(item.label).find(Boolean) ?? '';
}

function statusOptionsFor(current: string, catalog: StatusCatalogItem[]) {
  if (!catalog.length) return STATUSES;
  const byValue = new Map(catalog.map(item => [item.value, item]));
  const allowedTo = byValue.get(current)?.metadata?.allowedTo;
  const values = [current, ...(Array.isArray(allowedTo) ? allowedTo.map(String) : [])].filter((item, index, rows) => rows.indexOf(item) === index);
  return values
    .map(value => byValue.get(value) ?? { value, label: statusLabel(value) })
    .map(item => ({ value: item.value, label: localizedStatusLabel(item) || statusLabel(item.value) }));
}

function typeLabel(value: string) {
  return REQUEST_TYPES.find(item => item.value === value)?.label ?? value;
}

function paymentLabel(value?: string) {
  return PAYMENT_STATUSES.find(item => item.value === value)?.label ?? value ?? 'Chưa thanh toán';
}

export default function TransportPage() {
  const [tab, setTab] = useState<Tab>('requests');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [partners, setPartners] = useState<TransportPartner[]>([]);
  const [requests, setRequests] = useState<TransportRequest[]>([]);
  const [statusCatalog, setStatusCatalog] = useState<StatusCatalogItem[]>([]);
  const [report, setReport] = useState<TransportReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);
  const [requestFilter, setRequestFilter] = useState({ status: '', from: '', to: '' });
  const [reportFilter, setReportFilter] = useState({ from: '', to: '' });
  const [partnerForm, setPartnerForm] = useState({ name: '', contactName: '', phone: '', tags: '', note: '' });
  const [editingRequestId, setEditingRequestId] = useState('');
  const [requestDraft, setRequestDraft] = useState<Partial<TransportRequest>>({});

  const partnerById = useMemo(() => new Map(partners.map(item => [item.id, item])), [partners]);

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
      const [partnerRes, requestRes, reportRes] = await Promise.all([
        transportApi.listPartners(hotelSlug),
        transportApi.listRequests(hotelSlug, compactParams(requestFilter)),
        transportApi.reportSummary(hotelSlug, compactParams(reportFilter)),
      ]);
      setPartners(partnerRes.data ?? []);
      setRequests(requestRes.data ?? []);
      setReport(reportRes.data ?? null);
      hotelApi.listStatusCatalogs('transport_request').then(res => {
        const rows = Array.isArray(res.data?.items) ? res.data.items : Array.isArray(res.data) ? res.data : [];
        setStatusCatalog(rows);
      }).catch(() => setStatusCatalog([]));
    } finally {
      setLoading(false);
    }
  }

  async function reloadRequests() {
    if (!hotelSlug) return;
    const res = await transportApi.listRequests(hotelSlug, compactParams(requestFilter));
    setRequests(res.data ?? []);
  }

  async function reloadReport() {
    if (!hotelSlug) return;
    const res = await transportApi.reportSummary(hotelSlug, compactParams(reportFilter));
    setReport(res.data ?? null);
  }

  async function createPartner() {
    if (!partnerForm.name.trim()) return;
    setSaving(true);
    try {
      await transportApi.createPartner(hotelSlug, {
        name: partnerForm.name.trim(),
        contactName: partnerForm.contactName.trim() || undefined,
        phone: partnerForm.phone.trim() || undefined,
        vehicleTags: partnerForm.tags.split(/[,\n]/).map(item => item.trim()).filter(Boolean),
        note: partnerForm.note.trim() || undefined,
      });
      setPartnerForm({ name: '', contactName: '', phone: '', tags: '', note: '' });
      await loadData();
      setToast({ msg: 'Đã lưu đối tác nhà xe', type: 'success' });
    } catch {
      setToast({ msg: 'Không lưu được đối tác', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function deletePartner(id: string) {
    if (!confirm('Xóa hoặc ẩn đối tác này?')) return;
    await transportApi.deletePartner(hotelSlug, id);
    await loadData();
  }

  function startEdit(request: TransportRequest) {
    setEditingRequestId(request.id);
    setRequestDraft(request);
  }

  async function saveRequest() {
    if (!editingRequestId) return;
    await transportApi.updateRequest(hotelSlug, editingRequestId, {
      partnerId: requestDraft.partnerId || undefined,
      partnerName: requestDraft.partnerName || undefined,
      driverName: requestDraft.driverName || undefined,
      driverPhone: requestDraft.driverPhone || undefined,
      vehiclePlate: requestDraft.vehiclePlate || undefined,
      partnerPrice: requestDraft.partnerPrice || undefined,
      guestPrice: requestDraft.guestPrice || undefined,
      currency: requestDraft.currency || 'VND',
      internalNote: requestDraft.internalNote || undefined,
    });
    setEditingRequestId('');
    setRequestDraft({});
    await loadData();
  }

  async function updateStatus(request: TransportRequest, status: string) {
    const note = prompt('Ghi chú trạng thái nếu có') ?? undefined;
    await transportApi.updateStatus(hotelSlug, request.id, status, note);
    await loadData();
  }

  async function updatePaymentStatus(request: TransportRequest, paymentStatus: string, method = 'cash') {
    const reference = paymentStatus === 'paid' ? prompt('Mã tham chiếu thanh toán nếu có') ?? undefined : undefined;
    const note = prompt('Ghi chú thanh toán nếu có') ?? undefined;
    await transportApi.updatePaymentStatus(hotelSlug, request.id, { paymentStatus, method, reference, note });
    await loadData();
  }

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Mini app</p>
          <h1 className="text-3xl font-bold text-gray-900">Đặt xe / Transfer</h1>
          <p className="mt-1 text-sm text-gray-500">Khách sạn tiếp nhận nhu cầu, gọi nhà xe quen, báo giá và theo dõi chuyến.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="w-72">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadData} disabled={!hotelSlug || loading}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl bg-gray-100 p-2">
        <TabButton active={tab === 'requests'} onClick={() => setTab('requests')}>Yêu cầu</TabButton>
        <TabButton active={tab === 'partners'} onClick={() => setTab('partners')}>Nhà xe quen</TabButton>
        <TabButton active={tab === 'reports'} onClick={() => setTab('reports')}>Báo cáo</TabButton>
      </div>

      {loading ? <Spinner /> : (
        <>
          {tab === 'requests' && (
            <RequestsTab
              requests={requests}
              partners={partners}
              partnerById={partnerById}
              filter={requestFilter}
              editingRequestId={editingRequestId}
              requestDraft={requestDraft}
              onFilter={setRequestFilter}
              onReload={reloadRequests}
              onEdit={startEdit}
              onDraft={setRequestDraft}
              onSave={saveRequest}
              onCancelEdit={() => { setEditingRequestId(''); setRequestDraft({}); }}
              onStatus={updateStatus}
              onPayment={updatePaymentStatus}
              statusCatalog={statusCatalog}
            />
          )}
          {tab === 'partners' && (
            <PartnersTab
              partners={partners}
              form={partnerForm}
              saving={saving}
              onForm={setPartnerForm}
              onCreate={createPartner}
              onRemove={deletePartner}
            />
          )}
          {tab === 'reports' && (
            <ReportsTab report={report} filter={reportFilter} onFilter={setReportFilter} onReload={reloadReport} />
          )}
        </>
      )}
    </div>
  );
}

function RequestsTab(props: {
  requests: TransportRequest[];
  partners: TransportPartner[];
  partnerById: Map<string, TransportPartner>;
  filter: { status: string; from: string; to: string };
  editingRequestId: string;
  requestDraft: Partial<TransportRequest>;
  onFilter: (filter: { status: string; from: string; to: string }) => void;
  onReload: () => void;
  onEdit: (request: TransportRequest) => void;
  onDraft: (draft: Partial<TransportRequest>) => void;
  onSave: () => void;
  onCancelEdit: () => void;
  onStatus: (request: TransportRequest, status: string) => void;
  onPayment: (request: TransportRequest, paymentStatus: string, method?: string) => void;
  statusCatalog: StatusCatalogItem[];
}) {
  const { requests, partners, filter, editingRequestId, requestDraft, onFilter, onReload, onEdit, onDraft, onSave, onCancelEdit, onStatus, onPayment, statusCatalog } = props;
  const filterStatusOptions = statusCatalog.length
    ? statusCatalog.map(item => ({ value: item.value, label: localizedStatusLabel(item) || statusLabel(item.value) }))
    : STATUSES;
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><CarFront className="h-5 w-5" /> Yêu cầu đặt xe</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <FilterBar>
          <Select value={filter.status} onChange={e => onFilter({ ...filter, status: e.target.value })}>
            <option value="">Tất cả trạng thái</option>
            {filterStatusOptions.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
          <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
          <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Lọc</Button>
        </FilterBar>
        <div className="space-y-4">
          {requests.length === 0 ? <Empty message="Chưa có yêu cầu đặt xe" /> : requests.map(request => {
            const editing = editingRequestId === request.id;
            const priceLocked = PRICE_LOCKED_STATUSES.includes(request.status);
            return (
              <div key={request.id} className="rounded-2xl border bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">{typeLabel(request.requestType)}</p>
                    <h3 className="text-lg font-bold text-gray-900">{request.requestCode}</h3>
                    <p className="text-sm text-gray-500">{dateTime(request.createdAt)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={['completed'].includes(request.status) ? 'success' : ['cancelled', 'no_show'].includes(request.status) ? 'danger' : 'info'}>{statusLabel(request.status)}</Badge>
                    <Badge variant={request.paymentStatus === 'paid' ? 'success' : 'gray'}>{paymentLabel(request.paymentStatus)}</Badge>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  <Info title="Khách" value={[request.guestName || 'Khách', request.guestPhone, request.roomNumber ? `Phòng ${request.roomNumber}` : ''].filter(Boolean).join(' · ')} />
                  <Info title="Lộ trình" value={[request.pickupLocation, request.dropoffLocation ? `→ ${request.dropoffLocation}` : ''].filter(Boolean).join(' ')} />
                  <Info title="Thời gian" value={[request.pickupTime, request.flightNumber ? `Flight ${request.flightNumber}` : '', request.flightTime].filter(Boolean).join(' · ')} />
                  <Info title="Số khách/hành lý" value={`${request.passengerCount ?? 1} khách · ${request.luggageCount ?? 0} hành lý`} />
                  <Info title="Nhà xe" value={[request.partnerName, request.driverName, request.vehiclePlate].filter(Boolean).join(' · ') || 'Chưa gán'} />
                  <Info title="Giá báo khách" value={request.guestPrice ? money(request.guestPrice, request.currency) : 'Chờ báo giá'} />
                </div>
                {request.note && <p className="mt-3 rounded-xl bg-gray-50 p-3 text-sm text-gray-600">Ghi chú khách: {request.note}</p>}
                {editing ? (
                  <div className="mt-4 grid gap-3 rounded-2xl bg-indigo-50 p-4 md:grid-cols-3">
                    <Select value={requestDraft.partnerId ?? ''} onChange={e => {
                      const partner = partners.find(item => item.id === e.target.value);
                      onDraft({ ...requestDraft, partnerId: e.target.value, partnerName: partner?.name });
                    }}>
                      <option value="">Chọn nhà xe</option>
                      {partners.map(partner => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
                    </Select>
                    <Input placeholder="Tên tài xế" value={requestDraft.driverName ?? ''} onChange={e => onDraft({ ...requestDraft, driverName: e.target.value })} />
                    <Input placeholder="SĐT tài xế" value={requestDraft.driverPhone ?? ''} onChange={e => onDraft({ ...requestDraft, driverPhone: e.target.value })} />
                    <Input placeholder="Biển số xe" value={requestDraft.vehiclePlate ?? ''} onChange={e => onDraft({ ...requestDraft, vehiclePlate: e.target.value })} />
                    <Input placeholder="Giá nhà xe" value={requestDraft.partnerPrice ?? ''} onChange={e => onDraft({ ...requestDraft, partnerPrice: e.target.value })} disabled={priceLocked} />
                    <Input placeholder="Giá báo khách" value={requestDraft.guestPrice ?? ''} onChange={e => onDraft({ ...requestDraft, guestPrice: e.target.value })} disabled={priceLocked} />
                    <Input className="md:col-span-3" placeholder="Ghi chú nội bộ" value={requestDraft.internalNote ?? ''} onChange={e => onDraft({ ...requestDraft, internalNote: e.target.value })} />
                    {priceLocked && <p className="text-xs font-semibold text-amber-700 md:col-span-3">Giá đã khóa sau khi khách xác nhận để tránh lệch thỏa thuận.</p>}
                    <div className="flex gap-2 md:col-span-3">
                      <Button onClick={onSave}><Save className="h-4 w-4" /> Lưu điều phối</Button>
                      <Button variant="outline" onClick={onCancelEdit}>Hủy</Button>
                    </div>
                  </div>
                ) : null}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => onEdit(request)}>Điều phối/báo giá</Button>
                  <Select value={request.status} onChange={e => onStatus(request, e.target.value)} className="w-44">
                    {statusOptionsFor(request.status, statusCatalog).map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </Select>
                  <Select value={request.paymentStatus ?? 'unpaid'} onChange={e => onPayment(request, e.target.value, request.paymentMethod ?? 'cash')} className="w-44">
                    {PAYMENT_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                  </Select>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function PartnersTab({ partners, form, saving, onForm, onCreate, onRemove }: {
  partners: TransportPartner[];
  form: { name: string; contactName: string; phone: string; tags: string; note: string };
  saving: boolean;
  onForm: (form: { name: string; contactName: string; phone: string; tags: string; note: string }) => void;
  onCreate: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Nhà xe quen</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-5">
          <Input placeholder="Tên nhà xe" value={form.name} onChange={e => onForm({ ...form, name: e.target.value })} />
          <Input placeholder="Người liên hệ" value={form.contactName} onChange={e => onForm({ ...form, contactName: e.target.value })} />
          <Input placeholder="SĐT/Zalo" value={form.phone} onChange={e => onForm({ ...form, phone: e.target.value })} />
          <Input placeholder="Loại xe: 4 chỗ, 7 chỗ..." value={form.tags} onChange={e => onForm({ ...form, tags: e.target.value })} />
          <Button onClick={onCreate} loading={saving}><Plus className="h-4 w-4" /> Thêm</Button>
        </div>
        <Input placeholder="Ghi chú nhà xe" value={form.note} onChange={e => onForm({ ...form, note: e.target.value })} />
        <DataTable
          empty="Chưa có nhà xe quen"
          headers={['Nhà xe', 'Liên hệ', 'Loại xe', 'Ghi chú', '']}
          rows={partners.map(partner => [
            <div key="name"><p className="font-semibold">{partner.name}</p><p className="text-xs text-gray-500">{partner.enabled === false ? 'Đã ẩn' : 'Đang dùng'}</p></div>,
            [partner.contactName, partner.phone || partner.zalo || partner.whatsapp].filter(Boolean).join(' · ') || '—',
            partner.vehicleTags?.join(', ') || '—',
            partner.note || '—',
            <Button key="delete" variant="ghost" size="icon" onClick={() => onRemove(partner.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>,
          ])}
        />
      </CardContent>
    </Card>
  );
}

function ReportsTab({ report, filter, onFilter, onReload }: {
  report: TransportReport | null;
  filter: { from: string; to: string };
  onFilter: (filter: { from: string; to: string }) => void;
  onReload: () => void;
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" /> Báo cáo đặt xe</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <FilterBar>
            <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
            <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
            <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Xem báo cáo</Button>
          </FilterBar>
          <div className="grid gap-4 md:grid-cols-4">
            <Metric title="Tổng yêu cầu" value={report?.totalRequests ?? 0} />
            <Metric title="Hoàn thành" value={report?.completedRequests ?? 0} />
            <Metric title="Giá đã báo" value={money(report?.quotedAmount ?? 0)} />
            <Metric title="Đã thanh toán" value={money(report?.paidAmount ?? 0)} tone="green" />
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <SummaryCard title="Theo trạng thái" data={report?.byStatus ?? {}} label={statusLabel} />
        <SummaryCard title="Theo loại yêu cầu" data={report?.byType ?? {}} label={typeLabel} />
      </div>
    </div>
  );
}

function Info({ title, value }: { title: string; value?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 p-3 text-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{title}</p>
      <p className="mt-1 font-semibold text-gray-900">{value || '—'}</p>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={active ? 'rounded-xl bg-white px-4 py-2 text-sm font-semibold text-indigo-700 shadow' : 'rounded-xl px-4 py-2 text-sm font-semibold text-gray-600 hover:bg-white/70'}
    >
      {children}
    </button>
  );
}

function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 md:grid-cols-4">{children}</div>;
}

function Metric({ title, value, tone }: { title: string; value: string | number; tone?: 'green' }) {
  return (
    <div className={tone === 'green' ? 'rounded-2xl border border-emerald-200 bg-emerald-50 p-4' : 'rounded-2xl border bg-white p-4'}>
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

function compactParams<T extends Record<string, any>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== '' && item !== undefined)) as T;
}
