import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, History, ImagePlus, RefreshCw, ShieldCheck, Trash2, Wrench, X } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, Input, Label, Select, Textarea, cn } from '@hospitality/ui';
import {
  DEFAULT_ROOM_NUMBER,
  RUNTIME_APP_KEY,
  RUNTIME_HOTEL_ID,
  RUNTIME_LANG,
  RUNTIME_SESSION_ID,
  RUNTIME_SOURCE,
  RUNTIME_SOURCE_TABLET_LABEL,
  RUNTIME_TABLE_CODE,
  type MaintenanceCategory,
  type MaintenanceMedia,
  type MaintenanceTicket,
  maintenanceApi,
} from './api/client';

type Toast = { type: 'success' | 'error'; message: string };
type ViewMode = 'report' | 'history';

const HISTORY_KEY = `hospitality_maintenance_history:${RUNTIME_SESSION_ID || 'default'}`;
const APP_KEY = 'maintenance';

const STATUS_LABEL: Record<string, string> = {
  submitted: 'Mới báo lỗi',
  triaged: 'Đã phân loại',
  accepted: 'Đã nhận xử lý',
  inspecting: 'Đang kiểm tra',
  waiting_parts: 'Chờ vật tư/nhà cung cấp',
  fixing: 'Đang sửa',
  resolved: 'Đã sửa xong',
  verified: 'Đã nghiệm thu',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
};

const SEVERITY_LABEL: Record<string, string> = {
  low: 'Nhẹ',
  medium: 'Bình thường',
  high: 'Cần xử lý sớm',
  urgent: 'Khẩn cấp',
};

function pickText(value: string | Record<string, string> | undefined, lang = RUNTIME_LANG) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function formatDateTime(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return '';
  return parsed.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

function miniAppPayload(extra?: Record<string, any>) {
  return {
    hotelId: RUNTIME_HOTEL_ID,
    lang: RUNTIME_LANG,
    source: RUNTIME_SOURCE,
    sourceTabletLabel: RUNTIME_SOURCE_TABLET_LABEL,
    roomNumber: DEFAULT_ROOM_NUMBER,
    tableCode: RUNTIME_TABLE_CODE,
    ...(extra ?? {}),
  };
}

function postMiniAppEvent(event: string, payload?: Record<string, any>, action?: Record<string, any>) {
  if (typeof window === 'undefined') return;
  window.parent?.postMessage({
    type: 'miniapp.event',
    appKey: RUNTIME_APP_KEY || APP_KEY,
    event,
    sessionId: RUNTIME_SESSION_ID,
    payload: miniAppPayload(payload),
    action: {
      refreshActivities: ['submitted', 'cancelled', 'completed', 'payment', 'status', 'updated'].some(keyword => event.includes(keyword)),
      closeModal: false,
      ...(action ?? {}),
    },
  }, '*');
}

function readHistory(): MaintenanceTicket[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(rows: MaintenanceTicket[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(rows.slice(0, 20)));
}

export default function App() {
  const [categories, setCategories] = useState<MaintenanceCategory[]>([]);
  const [history, setHistory] = useState<MaintenanceTicket[]>(() => readHistory());
  const [viewMode, setViewMode] = useState<ViewMode>('report');
  const [categoryId, setCategoryId] = useState('');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [locationType, setLocationType] = useState<'room' | 'public_area' | 'restaurant' | 'back_of_house' | 'other'>('room');
  const [roomNumber, setRoomNumber] = useState(DEFAULT_ROOM_NUMBER);
  const [area, setArea] = useState('');
  const [assetCode, setAssetCode] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [reporterPhone, setReporterPhone] = useState('');
  const [description, setDescription] = useState('');
  const [attachments, setAttachments] = useState<MaintenanceMedia[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);
  const [cancellingId, setCancellingId] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);

  const selectedCategory = useMemo(() => categories.find(item => item.id === categoryId), [categories, categoryId]);

  useEffect(() => {
    postMiniAppEvent('miniapp.ready', { appKey: APP_KEY }, { refreshActivities: false });
    loadCatalog();
    refreshHistory(false);
  }, []);

  function saveHistory(rows: MaintenanceTicket[]) {
    setHistory(rows);
    writeHistory(rows);
  }

  function upsertHistory(ticket: MaintenanceTicket) {
    saveHistory([ticket, ...history.filter(item => item.id !== ticket.id)]);
  }

  async function loadCatalog() {
    setLoading(true);
    try {
      const res = await maintenanceApi.catalog();
      const rows = res.data.categories ?? [];
      setCategories(rows);
      setCategoryId(current => current || rows[0]?.id || '');
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'MAINTENANCE_CATALOG_LOAD_FAILED',
        message: 'Không tải được danh mục bảo trì.',
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không tải được danh mục bảo trì.' });
    } finally {
      setLoading(false);
    }
  }

  async function refreshHistory(showLoading = true) {
    const source = readHistory();
    if (!source.length) return;
    if (showLoading) setRefreshingHistory(true);
    try {
      const rows = await Promise.all(source.map(ticket =>
        maintenanceApi.getTicket(ticket.id, RUNTIME_SESSION_ID).then(res => res.data).catch(() => ticket),
      ));
      saveHistory(rows.sort((a, b) => new Date(b.updatedAt ?? b.createdAt ?? 0).getTime() - new Date(a.updatedAt ?? a.createdAt ?? 0).getTime()));
    } finally {
      setRefreshingHistory(false);
    }
  }

  async function submitTicket() {
    if (!description.trim() && !selectedCategory) {
      setToast({ type: 'error', message: 'Vui lòng mô tả lỗi cần hỗ trợ.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await maintenanceApi.createTicket({
        categoryId: categoryId || undefined,
        title: selectedCategory?.name ?? { vi: 'Yêu cầu bảo trì', en: 'Maintenance request' },
        description,
        severity,
        locationType,
        roomNumber: locationType === 'room' ? roomNumber : undefined,
        area: locationType !== 'room' ? area : undefined,
        assetCode,
        reporterName,
        reporterPhone,
        sessionId: RUNTIME_SESSION_ID,
        attachments,
      });
      upsertHistory(res.data);
      setDescription('');
      setAttachments([]);
      setViewMode('history');
      setToast({ type: 'success', message: `Đã gửi ticket ${res.data.ticketCode}. Bộ phận kỹ thuật sẽ xử lý.` });
      postMiniAppEvent('maintenance_ticket.submitted', {
        ticketId: res.data.id,
        ticketCode: res.data.ticketCode,
        status: res.data.status,
        severity: res.data.severity,
        locationType: res.data.locationType,
      });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'MAINTENANCE_TICKET_CREATE_FAILED',
        message: 'Không gửi được ticket bảo trì.',
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không gửi được ticket bảo trì.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function uploadAttachments(files: FileList | null) {
    if (!files?.length) return;
    setUploadingMedia(true);
    try {
      const rows: MaintenanceMedia[] = [];
      for (const file of Array.from(files)) {
        const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
        const res = await maintenanceApi.uploadMedia(file, resourceType);
        rows.push(res.data);
      }
      setAttachments(current => [...current, ...rows]);
      setToast({ type: 'success', message: `Đã tải lên ${rows.length} tệp.` });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'MAINTENANCE_MEDIA_UPLOAD_FAILED',
        message: 'Không tải được ảnh/video lên Cloudinary.',
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không tải được ảnh/video lên Cloudinary.' });
    } finally {
      setUploadingMedia(false);
    }
  }

  async function removeAttachment(index: number) {
    const media = attachments[index];
    setAttachments(current => current.filter((_, itemIndex) => itemIndex !== index));
    if (!media?.publicId) return;
    try {
      await maintenanceApi.deleteMedia({ publicId: media.publicId, resourceType: media.resourceType });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'MAINTENANCE_MEDIA_DELETE_FAILED',
        message: 'Đã bỏ khỏi form, nhưng chưa xóa được media trên Cloudinary.',
        publicId: media.publicId,
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Đã bỏ khỏi form, nhưng chưa xóa được media trên Cloudinary.' });
    }
  }

  async function cancelTicket(ticket: MaintenanceTicket) {
    if (ticket.status !== 'submitted') return;
    const reason = window.prompt('Lý do hủy ticket này là gì?');
    if (reason === null) return;
    setCancellingId(ticket.id);
    try {
      const res = await maintenanceApi.cancelTicket(ticket.id, { sessionId: RUNTIME_SESSION_ID, reason: reason.trim() || undefined });
      upsertHistory(res.data);
      setToast({ type: 'success', message: `Đã hủy ticket ${res.data.ticketCode}.` });
      postMiniAppEvent('maintenance_ticket.cancelled', {
        ticketId: res.data.id,
        ticketCode: res.data.ticketCode,
        status: res.data.status,
      });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'MAINTENANCE_TICKET_CANCEL_FAILED',
        message: 'Không thể hủy ticket lúc này.',
        ticketId: ticket.id,
        ticketCode: ticket.ticketCode,
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không thể hủy ticket lúc này.' });
    } finally {
      setCancellingId('');
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#fee2e2,transparent_36%),linear-gradient(180deg,#f8fafc,#eef2ff)] pb-8 text-slate-950">
      {toast && (
        <div className="fixed left-3 right-3 top-3 z-50 mx-auto max-w-xl">
          <div className={cn('rounded-2xl px-4 py-3 text-white shadow-xl ring-1 ring-white/20', toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600')}>
            <div className="flex items-center gap-2">
              {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
              <span className="text-sm font-semibold">{toast.message}</span>
              <button className="ml-auto rounded-full p-1 hover:bg-white/10" onClick={() => setToast(null)}><X className="h-4 w-4" /></button>
            </div>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-white/70 bg-white/85 px-4 py-3 shadow-sm backdrop-blur-xl">
        <div className="mx-auto max-w-xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-red-600 text-white shadow-lg shadow-red-200">
                <Wrench className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-red-500">Maintenance</p>
                <h1 className="truncate text-xl font-bold text-slate-950">Báo lỗi / Bảo trì</h1>
              </div>
            </div>
            <Button onClick={() => viewMode === 'history' ? refreshHistory() : loadCatalog()} variant="outline" size="icon" aria-label="Làm mới">
              <RefreshCw className={cn('h-5 w-5', refreshingHistory && 'animate-spin')} />
            </Button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1">
            <button type="button" onClick={() => setViewMode('report')} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'report' ? 'bg-white text-red-700 shadow-sm' : 'text-slate-500')}>
              Báo lỗi
            </button>
            <button type="button" onClick={() => { setViewMode('history'); refreshHistory(false); }} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'history' ? 'bg-white text-red-700 shadow-sm' : 'text-slate-500')}>
              Lịch sử ({history.length})
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-4">
        {viewMode === 'history' ? (
          <HistoryList tickets={history} cancellingId={cancellingId} onCancel={cancelTicket} />
        ) : loading ? (
          <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
            <RefreshCw className="mx-auto mb-3 h-8 w-8 animate-spin text-red-500" />
            Đang tải danh mục bảo trì...
          </div>
        ) : (
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-red-50 text-red-600">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-950">Thông tin cần hỗ trợ</h2>
                  <p className="text-sm text-slate-500">Bộ phận kỹ thuật sẽ tiếp nhận và cập nhật trạng thái xử lý.</p>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4">
                <div>
                  <Label>Loại lỗi</Label>
                  <Select value={categoryId} onChange={event => setCategoryId(event.target.value)}>
                    <option value="">Khác / chưa rõ</option>
                    {categories.map(category => (
                      <option key={category.id} value={category.id}>{pickText(category.name)}</option>
                    ))}
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Mức độ</Label>
                    <Select value={severity} onChange={event => setSeverity(event.target.value as any)}>
                      {Object.entries(SEVERITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </Select>
                  </div>
                  <div>
                    <Label>Vị trí</Label>
                    <Select value={locationType} onChange={event => setLocationType(event.target.value as any)}>
                      <option value="room">Trong phòng</option>
                      <option value="public_area">Khu vực chung</option>
                      <option value="restaurant">Nhà hàng</option>
                      <option value="back_of_house">Khu nội bộ</option>
                      <option value="other">Khác</option>
                    </Select>
                  </div>
                </div>
                {locationType === 'room' ? (
                  <Input placeholder="Số phòng" value={roomNumber} onChange={event => setRoomNumber(event.target.value)} />
                ) : (
                  <Input placeholder="Khu vực cụ thể: sảnh, hành lang tầng 2..." value={area} onChange={event => setArea(event.target.value)} />
                )}
                <Input placeholder="Mã thiết bị nếu có: TV, AC-201..." value={assetCode} onChange={event => setAssetCode(event.target.value)} />
                <Textarea placeholder="Mô tả lỗi: điều hòa không lạnh, vòi nước rò, đèn không sáng..." value={description} onChange={event => setDescription(event.target.value)} />
                <div className="grid grid-cols-2 gap-3">
                  <Input placeholder="Tên khách" value={reporterName} onChange={event => setReporterName(event.target.value)} />
                  <Input placeholder="SĐT liên hệ" value={reporterPhone} onChange={event => setReporterPhone(event.target.value)} />
                </div>
                <div>
                  <Label className="flex items-center gap-2"><ImagePlus className="h-4 w-4" /> Ảnh/video sự cố nếu có</Label>
                  <label className="mt-2 flex cursor-pointer items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm font-semibold text-slate-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700">
                    {uploadingMedia ? 'Đang tải lên...' : 'Chọn ảnh/video'}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      multiple
                      className="hidden"
                      disabled={uploadingMedia}
                      onChange={event => {
                        uploadAttachments(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  {attachments.length > 0 && (
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      {attachments.map((media, index) => (
                        <div key={`${media.publicId ?? media.url}-${index}`} className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                          {media.type === 'video' ? (
                            <video src={media.url} controls className="h-32 w-full object-cover" />
                          ) : (
                            <img src={media.url} alt={media.originalName ?? 'Ảnh sự cố'} className="h-32 w-full object-cover" />
                          )}
                          <button type="button" onClick={() => removeAttachment(index)} className="absolute right-2 top-2 rounded-full bg-white/90 p-2 text-red-600 shadow">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <Button disabled={submitting} onClick={submitTicket} size="lg" className="w-full bg-red-600 hover:bg-red-700">
                  {submitting ? 'Đang gửi...' : 'Gửi báo lỗi'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

function HistoryList({ tickets, cancellingId, onCancel }: { tickets: MaintenanceTicket[]; cancellingId: string; onCancel: (ticket: MaintenanceTicket) => void }) {
  if (!tickets.length) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500 shadow-sm">
        <History className="mx-auto mb-3 h-8 w-8 text-slate-300" />
        Chưa có lịch sử báo lỗi trên thiết bị này.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {tickets.map(ticket => (
        <div key={ticket.id} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Ticket</p>
              <h2 className="text-lg font-bold text-slate-950">{ticket.ticketCode}</h2>
              <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-500"><Clock3 className="h-4 w-4" /> {formatDateTime(ticket.updatedAt ?? ticket.createdAt)}</p>
            </div>
            <Badge className={statusClass(ticket.status)}>{STATUS_LABEL[ticket.status] ?? ticket.status}</Badge>
          </div>
          <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Vị trí</span>
              <span className="font-semibold text-slate-900">{ticket.locationType === 'room' && ticket.roomNumber ? `Phòng ${ticket.roomNumber}` : ticket.area || '—'}</span>
            </div>
            <div className="mt-2 flex justify-between gap-3">
              <span className="text-slate-500">Mức độ</span>
              <span className="font-semibold text-slate-900">{SEVERITY_LABEL[ticket.severity] ?? ticket.severity}</span>
            </div>
          </div>
          {ticket.description && <p className="mt-3 rounded-2xl border border-slate-100 px-3 py-2 text-sm text-slate-700">{ticket.description}</p>}
          {ticket.status === 'submitted' && (
            <Button
              type="button"
              onClick={() => onCancel(ticket)}
              disabled={cancellingId === ticket.id}
              variant="destructive"
              className="mt-3 w-full"
            >
              {cancellingId === ticket.id ? 'Đang hủy...' : 'Hủy ticket'}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

function statusClass(status: string) {
  if (status === 'cancelled') return 'border-red-200 bg-red-50 text-red-700';
  if (status === 'completed') return 'border-slate-200 bg-slate-100 text-slate-700';
  if (status === 'resolved' || status === 'verified') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'fixing' || status === 'waiting_parts') return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-blue-200 bg-blue-50 text-blue-700';
}
