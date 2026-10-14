import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, History, ImagePlus, RefreshCw, SearchCheck, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, Input, Label, Select, Textarea, cn } from '@hospitality/ui';
import {
  DEFAULT_ROOM_NUMBER,
  RUNTIME_APP_KEY,
  RUNTIME_HOTEL_ID,
  RUNTIME_LANG,
  RUNTIME_SESSION_ID,
  RUNTIME_SOURCE,
  RUNTIME_SOURCE_TABLET_LABEL,
  type LostFoundCase,
  type LostFoundMedia,
  lostFoundApi,
} from './api/client';

type Toast = { type: 'success' | 'error'; message: string };
type ViewMode = 'report' | 'history';
type CaseType = 'lost_report' | 'found_item';

const HISTORY_KEY = `hospitality_lost_found_history:${RUNTIME_SESSION_ID || 'default'}`;
const APP_KEY = 'lost_found';

const CASE_TYPE_LABEL: Record<CaseType, string> = {
  lost_report: 'Tôi bị mất đồ',
  found_item: 'Tôi nhặt được đồ',
};

const STATUS_LABEL: Record<string, string> = {
  reported: 'Mới báo',
  searching: 'Đang tìm kiếm',
  pending_guest_info: 'Chờ thêm thông tin',
  not_found: 'Chưa tìm thấy',
  dormant: 'Theo dõi dài hạn',
  reopened: 'Mở lại',
  found: 'Đã tìm thấy',
  matched: 'Đã khớp',
  return_scheduled: 'Đã hẹn trả',
  returned: 'Đã trả khách',
  archived: 'Lưu hồ sơ',
  cancelled: 'Đã hủy',
};

const ITEM_CATEGORIES = [
  { value: 'wallet', label: 'Ví / tiền' },
  { value: 'phone', label: 'Điện thoại' },
  { value: 'clothes', label: 'Quần áo' },
  { value: 'jewelry', label: 'Trang sức' },
  { value: 'bag', label: 'Túi / hành lý' },
  { value: 'document', label: 'Giấy tờ' },
  { value: 'electronics', label: 'Đồ điện tử' },
  { value: 'key', label: 'Chìa khóa' },
  { value: 'other', label: 'Khác' },
];

const LOCATION_TYPES = [
  { value: 'room', label: 'Trong phòng' },
  { value: 'restaurant', label: 'Nhà hàng' },
  { value: 'lobby', label: 'Sảnh' },
  { value: 'spa', label: 'Spa' },
  { value: 'transport', label: 'Xe đưa đón' },
  { value: 'public_area', label: 'Khu vực chung' },
  { value: 'other', label: 'Khác' },
];

function postMiniAppEvent(event: string, payload?: Record<string, any>, action?: Record<string, any>) {
  if (typeof window === 'undefined') return;
  window.parent?.postMessage({
    type: 'miniapp.event',
    appKey: RUNTIME_APP_KEY || APP_KEY,
    event,
    sessionId: RUNTIME_SESSION_ID,
    payload: {
      hotelId: RUNTIME_HOTEL_ID,
      lang: RUNTIME_LANG,
      source: RUNTIME_SOURCE,
      sourceTabletLabel: RUNTIME_SOURCE_TABLET_LABEL,
      roomNumber: DEFAULT_ROOM_NUMBER,
      ...(payload ?? {}),
    },
    action: {
      refreshActivities: ['reported', 'cancelled', 'submitted', 'status', 'updated'].some(keyword => event.includes(keyword)),
      closeModal: false,
      ...(action ?? {}),
    },
  }, '*');
}

function readHistory(): LostFoundCase[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(rows: LostFoundCase[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(rows.slice(0, 20)));
}

export default function App() {
  const [history, setHistory] = useState<LostFoundCase[]>(() => readHistory());
  const [viewMode, setViewMode] = useState<ViewMode>('report');
  const [caseType, setCaseType] = useState<CaseType>('lost_report');
  const [itemCategory, setItemCategory] = useState('other');
  const [itemName, setItemName] = useState('');
  const [locationType, setLocationType] = useState('room');
  const [roomNumber, setRoomNumber] = useState(DEFAULT_ROOM_NUMBER);
  const [locationText, setLocationText] = useState('');
  const [description, setDescription] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [attachments, setAttachments] = useState<LostFoundMedia[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);
  const [cancellingId, setCancellingId] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);

  const canSubmit = useMemo(() => itemName.trim() || description.trim(), [description, itemName]);

  useEffect(() => {
    postMiniAppEvent('miniapp.ready', { appKey: APP_KEY }, { refreshActivities: false });
    refreshHistory(false);
  }, []);

  function saveHistory(rows: LostFoundCase[]) {
    setHistory(rows);
    writeHistory(rows);
  }

  function upsertHistory(item: LostFoundCase) {
    saveHistory([item, ...history.filter(row => row.id !== item.id)]);
  }

  async function refreshHistory(showLoading = true) {
    if (showLoading) setRefreshingHistory(true);
    try {
      const recentRes = await lostFoundApi.recentCases(RUNTIME_SESSION_ID).catch(() => null);
      const recentRows = Array.isArray(recentRes?.data) ? recentRes.data : [];
      const localRows = readHistory();
      const merged = [...recentRows, ...localRows].reduce<LostFoundCase[]>((acc, item) => {
        if (!acc.some(row => row.id === item.id)) acc.push(item);
        return acc;
      }, []);
      saveHistory(merged.sort((a, b) => new Date(b.updatedAt ?? b.createdAt ?? 0).getTime() - new Date(a.updatedAt ?? a.createdAt ?? 0).getTime()));
    } finally {
      setRefreshingHistory(false);
    }
  }

  async function submitCase() {
    if (!canSubmit) {
      setToast({ type: 'error', message: 'Vui lòng nhập tên đồ hoặc mô tả để lễ tân hỗ trợ.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await lostFoundApi.createCase({
        type: caseType,
        itemCategory,
        itemName,
        locationType,
        roomNumber: locationType === 'room' ? roomNumber : undefined,
        locationText: locationType !== 'room' ? locationText : undefined,
        description,
        guestName,
        guestPhone,
        guestEmail,
        sessionId: RUNTIME_SESSION_ID,
        attachments,
      });
      upsertHistory(res.data);
      setItemName('');
      setDescription('');
      setAttachments([]);
      setViewMode('history');
      setToast({ type: 'success', message: `Đã tạo hồ sơ ${res.data.caseCode}. Nhân viên sẽ hỗ trợ kiểm tra.` });
      postMiniAppEvent('lost_found_case.reported', {
        caseId: res.data.id,
        caseCode: res.data.caseCode,
        status: res.data.status,
        type: res.data.type,
        itemName: res.data.itemName,
      });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'LOST_FOUND_CASE_CREATE_FAILED',
        message: 'Không tạo được hồ sơ Lost & Found.',
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không tạo được hồ sơ Lost & Found.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function uploadAttachments(files: FileList | null) {
    if (!files?.length) return;
    setUploadingMedia(true);
    try {
      const rows: LostFoundMedia[] = [];
      for (const file of Array.from(files)) {
        const resourceType = file.type.startsWith('video/') ? 'video' : 'image';
        const res = await lostFoundApi.uploadMedia(file, resourceType);
        rows.push(res.data);
      }
      setAttachments(current => [...current, ...rows]);
      setToast({ type: 'success', message: `Đã tải lên ${rows.length} tệp.` });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'LOST_FOUND_MEDIA_UPLOAD_FAILED',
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
      await lostFoundApi.deleteMedia({ publicId: media.publicId, resourceType: media.resourceType });
    } catch {
      setToast({ type: 'error', message: 'Đã bỏ khỏi form, nhưng chưa xóa được media trên Cloudinary.' });
    }
  }

  async function cancelCase(item: LostFoundCase) {
    if (!['reported', 'pending_guest_info'].includes(item.status)) return;
    const reason = window.prompt('Lý do hủy hồ sơ này là gì?');
    if (reason === null) return;
    setCancellingId(item.id);
    try {
      const res = await lostFoundApi.cancelCase(item.id, { sessionId: RUNTIME_SESSION_ID, reason: reason.trim() || undefined });
      upsertHistory(res.data);
      setToast({ type: 'success', message: `Đã hủy hồ sơ ${res.data.caseCode}.` });
      postMiniAppEvent('lost_found_case.cancelled', {
        caseId: res.data.id,
        caseCode: res.data.caseCode,
        status: res.data.status,
      });
    } catch {
      setToast({ type: 'error', message: 'Không thể hủy hồ sơ lúc này.' });
    } finally {
      setCancellingId('');
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#ddd6fe,transparent_36%),linear-gradient(180deg,#f8fafc,#eef2ff)] pb-8 text-slate-950">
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
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-violet-600 text-white shadow-lg shadow-violet-200">
                <SearchCheck className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-violet-500">Lost & Found</p>
                <h1 className="truncate text-xl font-bold text-slate-950">Báo mất đồ / Nhặt được đồ</h1>
              </div>
            </div>
            <Button onClick={() => refreshHistory()} variant="outline" size="icon" aria-label="Làm mới">
              <RefreshCw className={cn('h-5 w-5', refreshingHistory && 'animate-spin')} />
            </Button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1">
            <button type="button" onClick={() => setViewMode('report')} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'report' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500')}>
              Tạo hồ sơ
            </button>
            <button type="button" onClick={() => { setViewMode('history'); refreshHistory(false); }} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'history' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500')}>
              Lịch sử ({history.length})
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-4">
        {viewMode === 'history' ? (
          <HistoryList cases={history} cancellingId={cancellingId} onCancel={cancelCase} />
        ) : (
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="grid h-11 w-11 place-items-center rounded-2xl bg-violet-50 text-violet-600">
                  <SearchCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-950">Thông tin đồ vật</h2>
                  <p className="text-sm text-slate-500">Càng mô tả rõ, nhân viên càng dễ hỗ trợ tìm kiếm hoặc trả đồ.</p>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4">
                <div>
                  <Label>Loại hồ sơ</Label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(Object.keys(CASE_TYPE_LABEL) as CaseType[]).map(value => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setCaseType(value)}
                        className={cn('rounded-2xl border px-3 py-3 text-sm font-bold transition', caseType === value ? 'border-violet-500 bg-violet-600 text-white shadow-lg shadow-violet-100' : 'border-slate-200 bg-white text-slate-700')}
                      >
                        {CASE_TYPE_LABEL[value]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Nhóm đồ</Label>
                    <Select value={itemCategory} onChange={event => setItemCategory(event.target.value)}>
                      {ITEM_CATEGORIES.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}
                    </Select>
                  </div>
                  <div>
                    <Label>Tên đồ vật</Label>
                    <Input placeholder="Ví, điện thoại..." value={itemName} onChange={event => setItemName(event.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Vị trí</Label>
                    <Select value={locationType} onChange={event => setLocationType(event.target.value)}>
                      {LOCATION_TYPES.map(location => <option key={location.value} value={location.value}>{location.label}</option>)}
                    </Select>
                  </div>
                  {locationType === 'room' ? (
                    <div>
                      <Label>Số phòng</Label>
                      <Input placeholder="Số phòng" value={roomNumber} onChange={event => setRoomNumber(event.target.value)} />
                    </div>
                  ) : (
                    <div>
                      <Label>Vị trí cụ thể</Label>
                      <Input placeholder="Sảnh, nhà hàng..." value={locationText} onChange={event => setLocationText(event.target.value)} />
                    </div>
                  )}
                </div>
                <Textarea placeholder="Mô tả đặc điểm nhận dạng, thời điểm mất/tìm thấy, màu sắc, nhãn hiệu..." value={description} onChange={event => setDescription(event.target.value)} />
                <div className="grid grid-cols-2 gap-3">
                  <Input placeholder="Tên khách" value={guestName} onChange={event => setGuestName(event.target.value)} />
                  <Input placeholder="SĐT liên hệ" value={guestPhone} onChange={event => setGuestPhone(event.target.value)} />
                </div>
                <Input placeholder="Email nếu muốn nhận liên hệ" value={guestEmail} onChange={event => setGuestEmail(event.target.value)} />
                <div>
                  <Label className="flex items-center gap-2"><ImagePlus className="h-4 w-4" /> Ảnh/video nếu có</Label>
                  <label className="mt-2 flex cursor-pointer items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm font-semibold text-slate-600 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700">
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
                            <img src={media.url} alt={media.originalName ?? 'Ảnh đồ vật'} className="h-32 w-full object-cover" />
                          )}
                          <button type="button" onClick={() => removeAttachment(index)} className="absolute right-2 top-2 rounded-full bg-white/90 p-2 text-red-600 shadow">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <Button disabled={submitting || !canSubmit} onClick={submitCase} size="lg" className="w-full bg-violet-600 hover:bg-violet-700">
                  {submitting ? 'Đang gửi...' : 'Gửi hồ sơ Lost & Found'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

function HistoryList({ cases, cancellingId, onCancel }: { cases: LostFoundCase[]; cancellingId: string; onCancel: (item: LostFoundCase) => void }) {
  if (!cases.length) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500 shadow-sm">
        <History className="mx-auto mb-3 h-8 w-8 text-slate-300" />
        Chưa có hồ sơ Lost & Found trên thiết bị này.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {cases.map(item => (
        <div key={item.id} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Case</p>
              <h2 className="text-lg font-bold text-slate-950">{item.caseCode}</h2>
              <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-500"><Clock3 className="h-4 w-4" /> {formatDateTime(item.updatedAt ?? item.createdAt)}</p>
            </div>
            <Badge className={statusClass(item.status)}>{STATUS_LABEL[item.status] ?? item.status}</Badge>
          </div>
          <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Loại</span>
              <span className="font-semibold text-slate-900">{CASE_TYPE_LABEL[item.type] ?? item.type}</span>
            </div>
            <div className="mt-2 flex justify-between gap-3">
              <span className="text-slate-500">Đồ vật</span>
              <span className="font-semibold text-slate-900">{item.itemName || '—'}</span>
            </div>
            <div className="mt-2 flex justify-between gap-3">
              <span className="text-slate-500">Vị trí</span>
              <span className="font-semibold text-slate-900">{locationLabel(item)}</span>
            </div>
            <div className="mt-2 flex justify-between gap-3">
              <span className="text-slate-500">Kho lưu trữ</span>
              <span className="text-right font-semibold text-slate-900">
                {storageStatusLabel(item.storageStatus)}
                {item.storageCode ? ` · ${item.storageCode}` : ''}
                {item.storageSlot ? ` · ${item.storageSlot}` : ''}
              </span>
            </div>
          </div>
          {item.description && <p className="mt-3 rounded-2xl border border-slate-100 px-3 py-2 text-sm text-slate-700">{item.description}</p>}
          {item.attachments?.length ? (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {item.attachments.filter(media => media?.url).slice(0, 6).map((media, index) => (
                <a key={media.publicId ?? media.url ?? index} href={media.url} target="_blank" rel="noreferrer" className="block h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                  {media.type === 'video' || media.resourceType === 'video' ? (
                    <video src={media.url} className="h-full w-full object-cover" />
                  ) : (
                    <img src={media.url} alt={media.originalName ?? 'Ảnh đồ vật'} className="h-full w-full object-cover" />
                  )}
                </a>
              ))}
            </div>
          ) : null}
          {['reported', 'pending_guest_info'].includes(item.status) && (
            <Button
              type="button"
              onClick={() => onCancel(item)}
              disabled={cancellingId === item.id}
              variant="destructive"
              className="mt-3 w-full"
            >
              {cancellingId === item.id ? 'Đang hủy...' : 'Hủy hồ sơ'}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

function locationLabel(item: LostFoundCase) {
  if (item.locationType === 'room' && item.roomNumber) return `Phòng ${item.roomNumber}`;
  return item.locationText || LOCATION_TYPES.find(location => location.value === item.locationType)?.label || 'Chưa rõ vị trí';
}

function storageStatusLabel(value?: string) {
  if (value === 'stored') return 'Đang lưu kho';
  if (value === 'released') return 'Đã xuất kho';
  if (value === 'disposed') return 'Đã xử lý bỏ';
  return 'Chưa lưu kho';
}

function formatDateTime(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return '';
  return parsed.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

function statusClass(status: string) {
  if (status === 'cancelled') return 'border-red-200 bg-red-50 text-red-700';
  if (['returned', 'archived'].includes(status)) return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (['not_found', 'dormant', 'pending_guest_info'].includes(status)) return 'border-amber-200 bg-amber-50 text-amber-700';
  if (['found', 'matched', 'return_scheduled'].includes(status)) return 'border-blue-200 bg-blue-50 text-blue-700';
  return 'border-violet-200 bg-violet-50 text-violet-700';
}
