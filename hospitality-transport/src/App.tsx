import { useEffect, useState } from 'react';
import { CarFront, CheckCircle2, Clock3, History, RefreshCw, Send, X } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, Input, Select, Textarea, cn } from '@hospitality/ui';
import {
  DEFAULT_ROOM_NUMBER,
  RUNTIME_APP_KEY,
  RUNTIME_HOTEL_ID,
  RUNTIME_LANG,
  RUNTIME_SESSION_ID,
  RUNTIME_SOURCE,
  RUNTIME_SOURCE_TABLET_LABEL,
  RUNTIME_TABLE_CODE,
  type TransportRequest,
  transportApi,
} from './api/client';

type Toast = { type: 'success' | 'error'; message: string };
type ViewMode = 'form' | 'history';

const HISTORY_KEY = `hospitality_transport_history:${RUNTIME_SESSION_ID || 'default'}`;
const APP_KEY = 'transport';

const REQUEST_TYPES = [
  { value: 'airport_pickup', label: 'Đón sân bay' },
  { value: 'airport_dropoff', label: 'Tiễn sân bay' },
  { value: 'point_transfer', label: 'Đi đến địa điểm khác' },
  { value: 'hourly_rental', label: 'Thuê xe theo giờ' },
  { value: 'daily_rental', label: 'Thuê xe theo ngày' },
  { value: 'custom', label: 'Yêu cầu khác' },
];

const STATUS_LABEL: Record<string, string> = {
  submitted: 'Mới gửi',
  checking: 'Đang kiểm tra',
  quote_pending: 'Chờ báo giá',
  quoted: 'Đã báo giá',
  quote_rejected: 'Khách chưa đồng ý giá',
  guest_confirmed: 'Khách xác nhận',
  partner_confirmed: 'Nhà xe xác nhận',
  scheduled: 'Đã lên lịch',
  in_progress: 'Đang thực hiện',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
  no_show: 'No-show',
};

const STATUS_CLASS: Record<string, string> = {
  submitted: 'border-blue-200 bg-blue-50 text-blue-700',
  checking: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  quote_pending: 'border-amber-200 bg-amber-50 text-amber-700',
  quoted: 'border-purple-200 bg-purple-50 text-purple-700',
  quote_rejected: 'border-orange-200 bg-orange-50 text-orange-700',
  guest_confirmed: 'border-cyan-200 bg-cyan-50 text-cyan-700',
  partner_confirmed: 'border-teal-200 bg-teal-50 text-teal-700',
  scheduled: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  in_progress: 'border-orange-200 bg-orange-50 text-orange-700',
  completed: 'border-slate-200 bg-slate-100 text-slate-700',
  cancelled: 'border-red-200 bg-red-50 text-red-700',
  no_show: 'border-red-200 bg-red-50 text-red-700',
};

function money(value: string | number | undefined, currency = 'VND') {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return 'Chờ báo giá';
  return `${amount.toLocaleString('vi-VN')} ${currency}`;
}

function requestTypeLabel(value?: string) {
  return REQUEST_TYPES.find(type => type.value === value)?.label ?? value ?? 'Yêu cầu đặt xe';
}

function contactMethodLabel(value?: string) {
  const labels: Record<string, string> = {
    phone: 'Điện thoại',
    zalo: 'Zalo',
    whatsapp: 'WhatsApp',
    email: 'Email',
  };
  return value ? labels[value] ?? value : '';
}

function priceLabel(status: string) {
  return ['guest_confirmed', 'partner_confirmed', 'scheduled', 'in_progress', 'completed'].includes(status) ? 'Chi phí' : 'Giá báo khách';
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

function formatDateTime(value?: string) {
  if (!value) return '';
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return '';
  return parsed.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

function readHistory(): TransportRequest[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(rows: TransportRequest[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(rows.slice(0, 20)));
}

export default function App() {
  const [viewMode, setViewMode] = useState<ViewMode>('form');
  const [history, setHistory] = useState<TransportRequest[]>(() => readHistory());
  const [requestType, setRequestType] = useState('airport_pickup');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [contactMethod, setContactMethod] = useState('phone');
  const [roomNumber, setRoomNumber] = useState(DEFAULT_ROOM_NUMBER);
  const [pickupLocation, setPickupLocation] = useState('Sân bay');
  const [dropoffLocation, setDropoffLocation] = useState('Khách sạn');
  const [pickupTime, setPickupTime] = useState('');
  const [flightNumber, setFlightNumber] = useState('');
  const [flightTime, setFlightTime] = useState('');
  const [passengerCount, setPassengerCount] = useState('1');
  const [luggageCount, setLuggageCount] = useState('0');
  const [vehiclePreference, setVehiclePreference] = useState('');
  const [durationText, setDurationText] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);
  const [cancellingId, setCancellingId] = useState('');
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    postMiniAppEvent('miniapp.ready', { appKey: APP_KEY }, { refreshActivities: false });
    refreshHistory(false);
  }, []);

  useEffect(() => {
    if (requestType === 'airport_pickup') {
      setPickupLocation('Sân bay');
      setDropoffLocation('Khách sạn');
    } else if (requestType === 'airport_dropoff') {
      setPickupLocation('Khách sạn');
      setDropoffLocation('Sân bay');
    } else if (requestType === 'hourly_rental' || requestType === 'daily_rental') {
      setPickupLocation('Khách sạn');
      setDropoffLocation('');
    }
  }, [requestType]);

  function saveHistory(rows: TransportRequest[]) {
    setHistory(rows);
    writeHistory(rows);
  }

  function upsertHistory(request: TransportRequest) {
    saveHistory([request, ...history.filter(item => item.id !== request.id)]);
  }

  async function refreshHistory(showLoading = true) {
    const source = readHistory();
    if (!source.length) return;
    if (showLoading) setRefreshingHistory(true);
    try {
      const rows = await Promise.all(source.map(request =>
        transportApi.getRequest(request.id, RUNTIME_SESSION_ID).then(res => res.data).catch(() => request),
      ));
      saveHistory(rows.sort((a, b) => new Date(b.updatedAt ?? b.createdAt ?? 0).getTime() - new Date(a.updatedAt ?? a.createdAt ?? 0).getTime()));
    } finally {
      setRefreshingHistory(false);
    }
  }

  async function submitRequest() {
    setSubmitting(true);
    try {
      const res = await transportApi.createRequest({
        requestType,
        guestName,
        guestPhone,
        contactMethod,
        roomNumber,
        pickupLocation,
        dropoffLocation,
        pickupTime,
        flightNumber,
        flightTime,
        passengerCount: Number(passengerCount || 1),
        luggageCount: Number(luggageCount || 0),
        vehiclePreference,
        durationText,
        note,
        sessionId: RUNTIME_SESSION_ID,
      });
      upsertHistory(res.data);
      setViewMode('history');
      setToast({ type: 'success', message: `Đã gửi yêu cầu ${res.data.requestCode}. Lễ tân sẽ kiểm tra và xác nhận lại.` });
      postMiniAppEvent('transport_request.submitted', {
        requestId: res.data.id,
        requestCode: res.data.requestCode,
        status: res.data.status,
        requestType: res.data.requestType,
      });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'TRANSPORT_REQUEST_CREATE_FAILED',
        message: 'Không gửi được yêu cầu đặt xe.',
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không gửi được yêu cầu đặt xe.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelRequest(request: TransportRequest) {
    if (!['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected'].includes(request.status)) return;
    const reason = window.prompt('Lý do hủy yêu cầu này là gì?');
    if (reason === null) return;
    setCancellingId(request.id);
    try {
      const res = await transportApi.cancelRequest(request.id, { sessionId: RUNTIME_SESSION_ID, reason: reason.trim() || undefined });
      upsertHistory(res.data);
      setToast({ type: 'success', message: `Đã hủy yêu cầu ${res.data.requestCode}.` });
      postMiniAppEvent('transport_request.cancelled', {
        requestId: res.data.id,
        requestCode: res.data.requestCode,
        status: res.data.status,
      });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'TRANSPORT_REQUEST_CANCEL_FAILED',
        message: 'Không thể hủy yêu cầu lúc này.',
        requestId: request.id,
        requestCode: request.requestCode,
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không thể hủy yêu cầu lúc này.' });
    } finally {
      setCancellingId('');
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#dbeafe,transparent_36%),linear-gradient(180deg,#f8fafc,#eef2ff)] pb-8 text-slate-950">
      {toast && (
        <div className="fixed left-3 right-3 top-3 z-50 mx-auto max-w-xl">
          <div className={cn('rounded-2xl px-4 py-3 text-white shadow-xl ring-1 ring-white/20', toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600')}>
            <div className="flex items-center gap-2">
              {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : <CarFront className="h-5 w-5" />}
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
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-sky-600 text-white shadow-lg shadow-sky-200">
                <CarFront className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-sky-500">Transport concierge</p>
                <h1 className="truncate text-xl font-bold text-slate-950">Đặt xe / Đưa đón</h1>
              </div>
            </div>
            <Button onClick={() => refreshHistory()} variant="outline" size="icon" aria-label="Làm mới">
              <RefreshCw className={cn('h-5 w-5', refreshingHistory && 'animate-spin')} />
            </Button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1">
            <button type="button" onClick={() => setViewMode('form')} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'form' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500')}>Gửi yêu cầu</button>
            <button type="button" onClick={() => { setViewMode('history'); refreshHistory(false); }} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'history' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500')}>Lịch sử ({history.length})</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-4">
        {viewMode === 'history' ? (
          <HistoryList requests={history} cancellingId={cancellingId} onCancel={cancelRequest} />
        ) : (
          <Card className="overflow-hidden">
            <CardHeader>
              <div>
                <h2 className="text-xl font-bold">Thông tin chuyến xe</h2>
                <p className="mt-1 text-sm text-slate-500">Khách sạn sẽ kiểm tra nhà xe, báo giá và xác nhận lại với quý khách.</p>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <Select value={requestType} onChange={e => setRequestType(e.target.value)}>
                {REQUEST_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
              </Select>
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Tên khách" value={guestName} onChange={e => setGuestName(e.target.value)} />
                <Input placeholder="SĐT / WhatsApp / Zalo" value={guestPhone} onChange={e => setGuestPhone(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Select value={contactMethod} onChange={e => setContactMethod(e.target.value)}>
                  <option value="phone">Điện thoại</option>
                  <option value="zalo">Zalo</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                </Select>
                <Input placeholder="Phòng" value={roomNumber} onChange={e => setRoomNumber(e.target.value)} />
              </div>
              <Input placeholder="Điểm đón" value={pickupLocation} onChange={e => setPickupLocation(e.target.value)} />
              <Input placeholder="Điểm trả" value={dropoffLocation} onChange={e => setDropoffLocation(e.target.value)} />
              <div className="grid grid-cols-2 gap-3">
                <Input type="datetime-local" value={pickupTime} onChange={e => setPickupTime(e.target.value)} />
                <Input placeholder="Loại xe mong muốn" value={vehiclePreference} onChange={e => setVehiclePreference(e.target.value)} />
              </div>
              {(requestType === 'airport_pickup' || requestType === 'airport_dropoff') && (
                <div className="grid grid-cols-2 gap-3">
                  <Input placeholder="Số hiệu chuyến bay" value={flightNumber} onChange={e => setFlightNumber(e.target.value)} />
                  <Input type="datetime-local" value={flightTime} onChange={e => setFlightTime(e.target.value)} />
                </div>
              )}
              {(requestType === 'hourly_rental' || requestType === 'daily_rental') && (
                <Input placeholder="Thời lượng: 4 giờ, 1 ngày..." value={durationText} onChange={e => setDurationText(e.target.value)} />
              )}
              <div className="grid grid-cols-2 gap-3">
                <Input type="number" min="1" placeholder="Số khách" value={passengerCount} onChange={e => setPassengerCount(e.target.value)} />
                <Input type="number" min="0" placeholder="Số hành lý" value={luggageCount} onChange={e => setLuggageCount(e.target.value)} />
              </div>
              <Textarea placeholder="Ghi chú: trẻ em, nhiều hành lý, cần xe rộng..." value={note} onChange={e => setNote(e.target.value)} />
              <Button disabled={submitting} onClick={submitRequest} size="lg" className="w-full bg-sky-600 text-white hover:bg-sky-700">
                <Send className="h-5 w-5" />
                {submitting ? 'Đang gửi...' : 'Gửi yêu cầu đặt xe'}
              </Button>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

function HistoryList({ requests, cancellingId, onCancel }: { requests: TransportRequest[]; cancellingId: string; onCancel: (request: TransportRequest) => void }) {
  if (!requests.length) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500 shadow-sm">
        <History className="mx-auto mb-3 h-8 w-8 text-slate-300" />
        Chưa có lịch sử đặt xe trên thiết bị này.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {requests.map(request => (
        <div key={request.id} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">{requestTypeLabel(request.requestType)}</p>
              <h2 className="text-lg font-bold text-slate-950">{request.requestCode}</h2>
              <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-500"><Clock3 className="h-4 w-4" /> {formatDateTime(request.updatedAt ?? request.createdAt)}</p>
            </div>
            <Badge className={STATUS_CLASS[request.status] ?? 'border-slate-200 bg-slate-100 text-slate-700'}>{STATUS_LABEL[request.status] ?? request.status}</Badge>
          </div>
          <div className="mt-3 space-y-2 rounded-2xl bg-slate-50 p-3 text-sm">
            <InfoLine label="Loại yêu cầu" value={requestTypeLabel(request.requestType)} />
            <InfoLine label="Khách" value={[request.guestName, request.guestPhone, contactMethodLabel(request.contactMethod), request.roomNumber ? `Phòng ${request.roomNumber}` : ''].filter(Boolean).join(' · ')} />
            <InfoLine label="Lộ trình" value={[request.pickupLocation, request.dropoffLocation ? `→ ${request.dropoffLocation}` : ''].filter(Boolean).join(' ')} />
            <InfoLine label="Thời gian" value={[request.pickupTime, request.flightNumber ? `Flight ${request.flightNumber}` : '', request.flightTime].filter(Boolean).join(' · ')} />
            <InfoLine label="Số khách/hành lý" value={`${request.passengerCount ?? 1} khách · ${request.luggageCount ?? 0} hành lý`} />
            <InfoLine label="Loại xe/Thời lượng" value={[request.vehiclePreference, request.durationText].filter(Boolean).join(' · ')} />
            <InfoLine label={priceLabel(request.status)} value={money(request.guestPrice, request.currency)} />
            {request.note && <InfoLine label="Ghi chú" value={request.note} />}
          </div>
          {['submitted', 'checking', 'quote_pending', 'quoted', 'quote_rejected'].includes(request.status) && (
            <Button type="button" onClick={() => onCancel(request)} disabled={cancellingId === request.id} variant="destructive" className="mt-3 w-full">
              {cancellingId === request.id ? 'Đang hủy...' : 'Hủy yêu cầu'}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

function InfoLine({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-semibold text-slate-900">{value || '—'}</span>
    </div>
  );
}
