import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock3,
  History,
  Minus,
  Plus,
  ReceiptText,
  RefreshCw,
  Shirt,
  ShoppingBag,
  Sparkles,
  Trash2,
  WashingMachine,
  X,
} from 'lucide-react';
import { Badge, Button, Card, CardContent, CardHeader, Input, Sheet, SheetContent, SheetFooter, SheetHeader, Textarea, cn } from '@hospitality/ui';
import {
  DEFAULT_ROOM_NUMBER,
  RUNTIME_APP_KEY,
  RUNTIME_HOTEL_ID,
  RUNTIME_LANG,
  RUNTIME_SESSION_ID,
  RUNTIME_SOURCE,
  RUNTIME_SOURCE_TABLET_LABEL,
  RUNTIME_TABLE_CODE,
  OPENED_BY_PUBLIC_QR,
  waitForPublicQr,
  type LaundryItem,
  type LaundryOrder,
  type LaundryOrdering,
  type LaundryPrice,
  type LaundryVietqrPayment,
  laundryApi,
} from './api/client';

/** Dòng theo kg: `quantity` = 1 túi, `weightKg` = số kg ước tính (staff cân lại lúc kiểm đồ). */
type CartLine = { key: string; item: LaundryItem; price: LaundryPrice; quantity: number; weightKg?: number; note?: string };

const WEIGHT_STEP = 0.5;
const DEFAULT_WEIGHT_KG = 3;
const MAX_WEIGHT_KG = 100;

function isPerKg(price: LaundryPrice) {
  return price.unit === 'per_kg';
}

/** Tiền ước tính một dòng như backend: theo kg tính max(kg, kg tối thiểu). */
function lineAmount(line: CartLine) {
  const unitPrice = Number(line.price.price);
  if (!isPerKg(line.price)) return unitPrice * line.quantity;
  return unitPrice * Math.max(line.weightKg ?? 0, Number(line.price.minWeightKg ?? 0) || 0);
}

function priceText(price: LaundryPrice) {
  if (!isPerKg(price)) return money(price.price, price.currency);
  const min = Number(price.minWeightKg ?? 0);
  return `${money(price.price, price.currency)}/kg${min > 0 ? ` · tối thiểu ${min} kg` : ''}`;
}
type Toast = { type: 'success' | 'error'; message: string };
type ViewMode = 'catalog' | 'history';
type VietqrState = { loading?: boolean; error?: string; data?: LaundryVietqrPayment };

/** Backend nhận số lượng nguyên 1–99 mỗi dòng. */
const MAX_LINE_QUANTITY = 99;
const HISTORY_KEY = `hospitality_laundry_history:${RUNTIME_SESSION_ID || 'default'}`;
const APP_KEY = 'laundry';

const SERVICE_LABEL: Record<string, string> = {
  wash: 'Giặt',
  dry_clean: 'Giặt khô',
  iron: 'Là/Ủi',
  wash_iron: 'Giặt + là',
  // Chỉ còn ở order cũ: giặt nhanh giờ là tuỳ chọn của cả order.
  express: 'Nhanh',
};

const STATUS_LABEL: Record<string, string> = {
  submitted: 'Mới gửi',
  accepted: 'Đã nhận yêu cầu',
  awaiting_guest: 'Chờ anh/chị xác nhận giá',
  inspected: 'Đã lấy & kiểm đồ',
  processing: 'Đang giặt',
  ready: 'Giặt xong',
  delivered: 'Đã trả đồ',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
};

/** Lỗi backend → câu báo cho khách. */
const ERROR_MESSAGE: Record<string, string> = {
  LAUNDRY_PICKUP_SLOT_INVALID: 'Khung giờ lấy đồ đã qua hoặc không còn. Vui lòng chọn lại.',
  LAUNDRY_EXPRESS_UNAVAILABLE: 'Khách sạn hiện không nhận giặt nhanh.',
  LAUNDRY_ITEM_UNAVAILABLE: 'Có món vừa ngừng nhận giặt. Vui lòng xoá khỏi giỏ.',
  LAUNDRY_PRICE_NOT_FOUND: 'Bảng giá vừa thay đổi. Vui lòng tải lại.',
  LAUNDRY_SERVICE_TYPE_INVALID: 'Bảng giá vừa thay đổi. Vui lòng tải lại.',
  LAUNDRY_ORDER_CANNOT_CANCEL: 'Bộ phận giặt là đã nhận yêu cầu, không huỷ được nữa. Vui lòng gọi lễ tân.',
  ROOM_CHARGE_NOT_AVAILABLE: 'Thiết bị này không ghi vào phòng được. Vui lòng chọn trả khi nhận đồ.',
  ROOM_NOT_VERIFIED: 'Thiết bị này không ghi vào phòng được. Vui lòng chọn trả khi nhận đồ.',
  LAUNDRY_NO_PENDING_REVISION: 'Giá này đã được xử lý. Vui lòng tải lại.',
  LAUNDRY_WEIGHT_REQUIRED: 'Vui lòng nhập số kg ước tính.',
  LAUNDRY_GUEST_NAME_REQUIRED: 'Vui lòng nhập tên.',
  LAUNDRY_GUEST_PHONE_REQUIRED: 'Vui lòng nhập số điện thoại hợp lệ để khách sạn liên hệ.',
  LAUNDRY_EXTERNAL_DISABLED: 'Khách sạn hiện không nhận giặt là cho khách ngoài.',
  LAUNDRY_EXTERNAL_LIMIT_REACHED: 'Số điện thoại này đang có nhiều yêu cầu chưa xong. Vui lòng liên hệ lễ tân.',
};

/** Tình trạng đồ staff ghi lúc kiểm. */
const CONDITION_LABEL: Record<string, string> = { stain: 'Có vết bẩn/ố', torn: 'Rách', faded: 'Phai màu', missing_button: 'Mất cúc', shrunk: 'Co rút', other: 'Khác' };

/** Mô tả phạm vi khách sạn được tự điều chỉnh giá. */
function priceAdjustText(adjust: LaundryOrdering['priceAdjust'], currency = 'VND') {
  if (!adjust) return '';
  const parts = [adjust.percent > 0 ? `${adjust.percent}%` : '', adjust.amount > 0 ? money(adjust.amount, currency) : ''].filter(Boolean);
  return parts.join(' hoặc ');
}

/** Trạng thái thanh toán (tính ở khách sạn từ các lần thu/hoàn). */
const PAYMENT_LABEL: Record<string, string> = {
  unpaid: 'Chưa thanh toán',
  partial: 'Đã trả một phần',
  paid: 'Đã thanh toán',
  room_charged: 'Ghi vào phòng',
  refund_due: 'Khách sạn sẽ hoàn tiền',
  refunded: 'Đã hoàn tiền',
  voided: 'Không thu',
};

/** Còn cần chuyển khoản không (đã trả đủ/ghi phòng/huỷ thì không; đang chờ xác nhận giá thì đợi). */
function canPayByQr(order: LaundryOrder) {
  return !['cancelled', 'awaiting_guest'].includes(order.status) && !['paid', 'room_charged', 'refund_due', 'refunded', 'voided'].includes(order.paymentStatus ?? 'unpaid');
}

/** Ước tính phí phục vụ + VAT như backend (số chính xác do backend tính). */
function estimateBill(net: number, billing?: LaundryOrdering['billing']) {
  if (!billing) return { serviceCharge: 0, vat: 0, total: net };
  const serviceCharge = Math.round((net * billing.serviceChargePercent) / 100);
  const base = net + serviceCharge;
  const vat = billing.vatPercent > 0
    ? Math.round(billing.pricesIncludeVat ? (base * billing.vatPercent) / (100 + billing.vatPercent) : (base * billing.vatPercent) / 100)
    : 0;
  return { serviceCharge, vat, total: base + (billing.pricesIncludeVat ? 0 : vat) };
}

function errorMessage(error: any, fallback: string) {
  const code = error?.response?.data?.message;
  return (typeof code === 'string' && ERROR_MESSAGE[code]) || fallback;
}

const STATUS_CLASS: Record<string, string> = {
  submitted: 'border-blue-200 bg-blue-50 text-blue-700',
  accepted: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  awaiting_guest: 'border-amber-300 bg-amber-50 text-amber-800',
  inspected: 'border-violet-200 bg-violet-50 text-violet-700',
  processing: 'border-amber-200 bg-amber-50 text-amber-700',
  ready: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  delivered: 'border-cyan-200 bg-cyan-50 text-cyan-700',
  completed: 'border-slate-200 bg-slate-100 text-slate-700',
  cancelled: 'border-red-200 bg-red-50 text-red-700',
};

function pickText(value: string | Record<string, string> | undefined, lang = RUNTIME_LANG) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function money(value: string | number, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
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

function readHistory(): LaundryOrder[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(rows: LaundryOrder[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(rows.slice(0, 20)));
}

export default function App() {
  const [items, setItems] = useState<LaundryItem[]>([]);
  const [prices, setPrices] = useState<LaundryPrice[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [history, setHistory] = useState<LaundryOrder[]>(() => readHistory());
  const [viewMode, setViewMode] = useState<ViewMode>('catalog');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [roomNumber, setRoomNumber] = useState(DEFAULT_ROOM_NUMBER);
  const [note, setNote] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);
  const [cancellingId, setCancellingId] = useState('');
  const [vietqrByOrderId, setVietqrByOrderId] = useState<Record<string, VietqrState>>({});
  const [toast, setToast] = useState<Toast | null>(null);
  const [lastOrderCode, setLastOrderCode] = useState('');
  const [ordering, setOrdering] = useState<LaundryOrdering | null>(null);
  const [express, setExpress] = useState(false);
  const [chargeToRoom, setChargeToRoom] = useState(false);
  /** Đồng ý để khách sạn tự điều chỉnh giá trong phạm vi sau kiểm đồ (mặc định tick). */
  const [acceptPriceAdjust, setAcceptPriceAdjust] = useState(true);
  const [revisingId, setRevisingId] = useState('');
  /** Rỗng = lấy đồ sớm nhất có thể. */
  const [pickupSlotStart, setPickupSlotStart] = useState('');

  const pricesByItem = useMemo(() => {
    return prices.reduce<Record<string, LaundryPrice[]>>((acc, price) => {
      acc[price.itemId] = [...(acc[price.itemId] ?? []), price];
      return acc;
    }, {});
  }, [prices]);

  const quantityByKey = useMemo(() => {
    return cart.reduce<Record<string, number>>((acc, line) => {
      acc[line.key] = line.quantity;
      return acc;
    }, {});
  }, [cart]);

  const totalQuantity = cart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = cart.reduce((sum, line) => sum + lineAmount(line), 0);
  const externalGuest = ordering?.externalGuest === true;
  const expressOn = express && Boolean(ordering?.express.enabled);
  // Ước tính để khách xem trước; số chính xác do backend tính.
  const expressSurcharge = expressOn ? Math.round((subtotal * (ordering?.express.surchargePercent ?? 0)) / 100) : 0;
  const bill = estimateBill(subtotal + expressSurcharge, ordering?.billing);
  const total = bill.total;
  const roomChargeOn = chargeToRoom && Boolean(ordering?.roomCharge?.available);

  /** Mở bằng QR khách ngoài mà QR hỏng/đã đổi/khách sạn tắt: hiện thông báo thay vì bảng giá. */
  const [publicQrError, setPublicQrError] = useState('');

  useEffect(() => {
    postMiniAppEvent('miniapp.ready', { appKey: APP_KEY }, { refreshActivities: false });
    (async () => {
      if (OPENED_BY_PUBLIC_QR) {
        const error = await waitForPublicQr();
        if (error) {
          setPublicQrError(error);
          setLoading(false);
          return;
        }
      }
      loadCatalog();
      refreshHistory(false);
    })();
  }, []);

  function saveHistory(rows: LaundryOrder[]) {
    setHistory(rows);
    writeHistory(rows);
  }

  function upsertHistory(order: LaundryOrder) {
    // Response xem/huỷ không có guest token: giữ token đã lưu lúc tạo order.
    const previous = history.find(item => item.id === order.id);
    const guestAccessToken = order.guestAccessToken || previous?.guestAccessToken;
    saveHistory([{ ...order, guestAccessToken }, ...history.filter(item => item.id !== order.id)]);
  }

  async function refreshHistory(showLoading = true) {
    const source = readHistory();
    if (!source.length) return;
    if (showLoading) setRefreshingHistory(true);
    try {
      const rows = await Promise.all(source.map(order =>
        laundryApi.getOrder(order.id, order.guestAccessToken)
          .then(res => ({ ...res.data, guestAccessToken: order.guestAccessToken }))
          .catch(() => order),
      ));
      saveHistory(rows.sort((a, b) => new Date(b.updatedAt ?? b.createdAt ?? 0).getTime() - new Date(a.updatedAt ?? a.createdAt ?? 0).getTime()));
    } finally {
      setRefreshingHistory(false);
    }
  }

  async function loadCatalog() {
    setLoading(true);
    try {
      const res = await laundryApi.catalog();
      setItems(res.data.items ?? []);
      setPrices(res.data.prices ?? []);
      setOrdering(res.data.ordering ?? null);
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'LAUNDRY_CATALOG_LOAD_FAILED',
        message: 'Không tải được bảng giá giặt là.',
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không tải được bảng giá giặt là.' });
    } finally {
      setLoading(false);
    }
  }

  function addToCart(item: LaundryItem, price: LaundryPrice) {
    const key = `${item.id}:${price.id}`;
    setCart(prev => {
      const existing = prev.find(line => line.key === key);
      if (existing) {
        // Gói theo kg: thêm lần nữa = thêm kg, không thêm dòng.
        if (isPerKg(price)) return prev.map(line => line.key === key ? { ...line, weightKg: Math.min(MAX_WEIGHT_KG, (line.weightKg ?? 0) + WEIGHT_STEP) } : line);
        return prev.map(line => line.key === key ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, line.quantity + 1) } : line);
      }
      const weightKg = isPerKg(price) ? Math.max(DEFAULT_WEIGHT_KG, Number(price.minWeightKg ?? 0) || 0) : undefined;
      return [...prev, { key, item, price, quantity: 1, weightKg }];
    });
  }

  function changeWeight(key: string, delta: number) {
    setCart(prev => prev
      .map(line => line.key === key ? { ...line, weightKg: Math.min(MAX_WEIGHT_KG, Math.round(((line.weightKg ?? 0) + delta) * 10) / 10) } : line)
      .filter(line => !isPerKg(line.price) || (line.weightKg ?? 0) > 0));
  }

  function changeQty(key: string, delta: number) {
    setCart(prev => prev
      .map(line => line.key === key ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, Math.max(0, line.quantity + delta)) } : line)
      .filter(line => line.quantity > 0));
  }

  function removeLine(key: string) {
    setCart(prev => prev.filter(line => line.key !== key));
  }

  async function submitOrder() {
    if (!cart.length) return;
    // Khách ngoài: backend cũng kiểm, báo sớm để khách sửa ngay.
    if (externalGuest && (!guestName.trim() || guestPhone.replace(/\D/g, '').length < 8)) {
      setToast({ type: 'error', message: 'Vui lòng nhập tên và số điện thoại để khách sạn liên hệ khi đồ xong.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await laundryApi.createOrder({
        guestName,
        guestPhone,
        roomNumber: externalGuest ? undefined : roomNumber,
        note,
        express: expressOn,
        pickupSlotStart: pickupSlotStart || undefined,
        paymentPreference: roomChargeOn ? 'room_charge' : undefined,
        acceptPriceAdjust: priceAdjustText(ordering?.priceAdjust) ? acceptPriceAdjust : false,
        lines: cart.map(line => ({
          itemId: line.item.id,
          priceId: line.price.id,
          serviceType: line.price.serviceType,
          quantity: line.quantity,
          weightKg: isPerKg(line.price) ? line.weightKg : undefined,
          note: line.note,
        })),
      });
      setLastOrderCode(res.data.orderCode);
      setCart([]);
      setExpress(false);
      setChargeToRoom(false);
      setPickupSlotStart('');
      setCartOpen(false);
      upsertHistory(res.data);
      setViewMode('history');
      setToast({ type: 'success', message: `Đã gửi yêu cầu ${res.data.orderCode}. Bộ phận giặt là sẽ xử lý.` });
      postMiniAppEvent('laundry_order.submitted', {
        orderId: res.data.id,
        orderCode: res.data.orderCode,
        status: res.data.status,
        total: res.data.total,
        currency: res.data.currency,
      });
    } catch (error: any) {
      const message = errorMessage(error, 'Không gửi được yêu cầu giặt là.');
      postMiniAppEvent('miniapp.error', {
        code: 'LAUNDRY_ORDER_CREATE_FAILED',
        message,
      }, { refreshActivities: false });
      setToast({ type: 'error', message });
      // Khung giờ đã qua: tải lại danh sách khung giờ.
      if (error?.response?.data?.message === 'LAUNDRY_PICKUP_SLOT_INVALID') {
        setPickupSlotStart('');
        loadCatalog();
      }
    } finally {
      setSubmitting(false);
    }
  }

  /** Khách trả lời giá mới sau kiểm đồ. */
  async function answerRevision(order: LaundryOrder, accept: boolean) {
    let reason: string | undefined;
    if (!accept) {
      const input = window.prompt('Anh/chị chưa đồng ý vì sao? Nhân viên sẽ gọi lại.');
      if (input === null) return;
      reason = input.trim() || undefined;
    }
    setRevisingId(order.id);
    try {
      const res = accept
        ? await laundryApi.acceptRevision(order.id, order.guestAccessToken)
        : await laundryApi.rejectRevision(order.id, { reason }, order.guestAccessToken);
      upsertHistory(res.data);
      setToast({ type: 'success', message: accept ? 'Đã xác nhận giá mới, khách sạn sẽ giặt đồ ngay.' : 'Đã báo khách sạn, nhân viên sẽ liên hệ anh/chị.' });
      postMiniAppEvent(accept ? 'laundry_order.revision_accepted' : 'laundry_order.revision_rejected', { orderId: res.data.id, orderCode: res.data.orderCode, status: res.data.status });
    } catch (error: any) {
      setToast({ type: 'error', message: errorMessage(error, 'Không gửi được trả lời. Vui lòng thử lại.') });
      refreshHistory(false);
    } finally {
      setRevisingId('');
    }
  }

  async function cancelOrder(order: LaundryOrder) {
    if (order.status !== 'submitted') return;
    const reason = window.prompt('Lý do hủy yêu cầu này là gì?');
    if (reason === null) return;
    setCancellingId(order.id);
    try {
      const res = await laundryApi.cancelOrder(order.id, { reason: reason.trim() || undefined }, order.guestAccessToken);
      upsertHistory(res.data);
      setToast({ type: 'success', message: `Đã hủy yêu cầu ${res.data.orderCode}.` });
      postMiniAppEvent('laundry_order.cancelled', {
        orderId: res.data.id,
        orderCode: res.data.orderCode,
        status: res.data.status,
      });
    } catch (error: any) {
      const message = errorMessage(error, 'Không thể hủy yêu cầu lúc này.');
      postMiniAppEvent('miniapp.error', {
        code: 'LAUNDRY_ORDER_CANCEL_FAILED',
        message,
        orderId: order.id,
        orderCode: order.orderCode,
      }, { refreshActivities: false });
      setToast({ type: 'error', message });
    } finally {
      setCancellingId('');
    }
  }

  async function loadVietqr(order: LaundryOrder) {
    setVietqrByOrderId(current => ({ ...current, [order.id]: { loading: true } }));
    try {
      const res = await laundryApi.getVietqr(order.id, order.guestAccessToken);
      setVietqrByOrderId(current => ({ ...current, [order.id]: { data: res.data } }));
      postMiniAppEvent('laundry_order.payment.updated', {
        orderId: order.id,
        orderCode: order.orderCode,
        paymentStatus: res.data.paid ? 'paid' : order.paymentStatus ?? 'unpaid',
        transactionId: res.data.transactionId,
        transactionStatus: res.data.transactionStatus,
      });
      if (!res.data.enabled && !res.data.paid) {
        setToast({ type: 'error', message: 'Khách sạn chưa bật VietQR cho dịch vụ giặt là.' });
      }
    } catch {
      setVietqrByOrderId(current => ({ ...current, [order.id]: { error: 'Không tạo được mã VietQR.' } }));
      postMiniAppEvent('miniapp.error', {
        code: 'LAUNDRY_VIETQR_CREATE_FAILED',
        message: 'Không tạo được mã VietQR cho order này.',
        orderId: order.id,
        orderCode: order.orderCode,
      }, { refreshActivities: false });
      setToast({ type: 'error', message: 'Không tạo được mã VietQR cho order này.' });
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,#eef2ff,transparent_36%),linear-gradient(180deg,#f8fafc,#eef2ff)] pb-28 text-slate-950">
      {toast && (
        <div className="fixed left-3 right-3 top-3 z-50 mx-auto max-w-xl">
          <div className={cn('rounded-2xl px-4 py-3 text-white shadow-xl ring-1 ring-white/20', toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600')}>
            <div className="flex items-center gap-2">
              {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5" /> : <WashingMachine className="h-5 w-5" />}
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
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-200">
                <WashingMachine className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-500">Laundry service</p>
                <h1 className="truncate text-xl font-bold text-slate-950">Giặt là</h1>
              </div>
            </div>
            <Button
              onClick={() => viewMode === 'history' ? refreshHistory() : loadCatalog()}
              variant="outline"
              size="icon"
              aria-label="Làm mới"
            >
              <RefreshCw className={cn('h-5 w-5', refreshingHistory && 'animate-spin')} />
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1">
            <button type="button" onClick={() => setViewMode('catalog')} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'catalog' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500')}>
              Bảng giá
            </button>
            <button type="button" onClick={() => { setViewMode('history'); refreshHistory(false); }} className={cn('rounded-xl px-3 py-2.5 text-sm font-bold transition', viewMode === 'history' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500')}>
              Lịch sử ({history.length})
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-4">
        {lastOrderCode && (
          <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 shadow-sm">
            Order gần nhất: <strong>{lastOrderCode}</strong>
          </div>
        )}

        {publicQrError ? (
          <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900 shadow-sm">
            <WashingMachine className="mx-auto mb-3 h-8 w-8 text-amber-500" />
            {publicQrError === 'LAUNDRY_EXTERNAL_DISABLED'
              ? 'Khách sạn hiện không nhận giặt là cho khách ngoài. Vui lòng liên hệ lễ tân.'
              : 'Mã QR này không còn dùng được. Vui lòng quét mã QR mới tại quầy lễ tân.'}
          </div>
        ) : viewMode === 'history' ? (
          <HistoryList orders={history} cancellingId={cancellingId} revisingId={revisingId} vietqrByOrderId={vietqrByOrderId} onCancel={cancelOrder} onVietqr={loadVietqr} onRevision={answerRevision} />
        ) : loading ? (
          <LoadingCard />
        ) : items.length === 0 ? (
          <EmptyCatalog />
        ) : (
          <div className="space-y-3">
            <Card className="border-indigo-100 bg-white/80">
              <CardContent>
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-950">Chọn đồ cần giặt</p>
                  <p className="text-xs text-slate-500">Bấm “Thêm” để chọn đồ. Giỏ chỉ mở khi bạn bấm “Thanh toán”.</p>
                </div>
              </div>
              </CardContent>
            </Card>

            {items.map(item => (
              <Card key={item.id} className="overflow-hidden">
                <CardHeader className="flex flex-row items-start gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-700">
                    <Shirt className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-bold text-slate-950">{pickText(item.name)}</h2>
                    {item.description && <p className="mt-1 text-sm text-slate-500">{pickText(item.description)}</p>}
                  </div>
                </CardHeader>

                <div className="divide-y divide-slate-100">
                  {(pricesByItem[item.id] ?? []).map(price => {
                    const key = `${item.id}:${price.id}`;
                    const selectedQty = quantityByKey[key] ?? 0;
                    return (
                      <div key={price.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-slate-900">{SERVICE_LABEL[price.serviceType] ?? price.serviceType}</p>
                            {selectedQty > 0 && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">Đã chọn x{selectedQty}</span>}
                          </div>
                          <p className="mt-0.5 text-sm text-slate-500">{priceText(price)}</p>
                        </div>
                        <Button
                          onClick={() => addToCart(item, price)}
                          variant="secondary"
                          size="sm"
                          className="shrink-0 bg-slate-950 text-white hover:bg-slate-800"
                        >
                          <Plus className="h-4 w-4" />
                          Thêm
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>
        )}
      </main>

      <CheckoutBar totalQuantity={totalQuantity} total={total} onOpen={() => setCartOpen(true)} />

      {cartOpen && (
        <CartSheet
          cart={cart}
          subtotal={subtotal}
          expressSurcharge={expressSurcharge}
          total={total}
          totalQuantity={totalQuantity}
          ordering={ordering}
          express={expressOn}
          bill={bill}
          chargeToRoom={roomChargeOn}
          onChargeToRoomChange={setChargeToRoom}
          acceptPriceAdjust={acceptPriceAdjust}
          onAcceptPriceAdjustChange={setAcceptPriceAdjust}
          pickupSlotStart={pickupSlotStart}
          onExpressChange={setExpress}
          onPickupSlotChange={setPickupSlotStart}
          guestName={guestName}
          guestPhone={guestPhone}
          roomNumber={roomNumber}
          note={note}
          submitting={submitting}
          onClose={() => setCartOpen(false)}
          onChangeQty={changeQty}
          onChangeWeight={changeWeight}
          onRemove={removeLine}
          onGuestNameChange={setGuestName}
          onGuestPhoneChange={setGuestPhone}
          onRoomNumberChange={setRoomNumber}
          onNoteChange={setNote}
          onSubmit={submitOrder}
        />
      )}
    </div>
  );
}

function slotLabel(start: string, end: string, timeZone: string) {
  const fmt = (value: string, options: Intl.DateTimeFormatOptions) => {
    try {
      return new Date(value).toLocaleString('vi-VN', { timeZone, ...options });
    } catch {
      return new Date(value).toLocaleString('vi-VN', options);
    }
  };
  const day = fmt(start, { weekday: 'short', day: '2-digit', month: '2-digit' });
  return `${day} · ${fmt(start, { hour: '2-digit', minute: '2-digit' })}–${fmt(end, { hour: '2-digit', minute: '2-digit' })}`;
}

function LoadingCard() {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
      <RefreshCw className="mx-auto mb-3 h-8 w-8 animate-spin text-indigo-500" />
      Đang tải bảng giá...
    </div>
  );
}

function EmptyCatalog() {
  return (
    <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500 shadow-sm">
      <WashingMachine className="mx-auto mb-3 h-9 w-9 text-slate-300" />
      Khách sạn chưa cấu hình bảng giá giặt là.
    </div>
  );
}

function CheckoutBar({ totalQuantity, total, onOpen }: { totalQuantity: number; total: number; onOpen: () => void }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/70 bg-white/90 p-3 backdrop-blur-xl">
      <div className="mx-auto max-w-xl">
        <Button
          onClick={onOpen}
          size="lg"
          className={cn(
            'flex w-full justify-between',
            totalQuantity > 0 ? 'bg-indigo-600 text-white shadow-indigo-200' : 'bg-slate-900 text-white shadow-slate-200',
          )}
        >
          <span className="flex items-center gap-2 font-bold">
            <ShoppingBag className="h-5 w-5" />
            Thanh toán · {totalQuantity} món
          </span>
          <span className="font-bold">{money(total)}</span>
        </Button>
      </div>
    </div>
  );
}

function CartSheet({
  cart,
  subtotal,
  expressSurcharge,
  total,
  totalQuantity,
  ordering,
  express,
  bill,
  chargeToRoom,
  onChargeToRoomChange,
  acceptPriceAdjust,
  onAcceptPriceAdjustChange,
  pickupSlotStart,
  onExpressChange,
  onPickupSlotChange,
  guestName,
  guestPhone,
  roomNumber,
  note,
  submitting,
  onClose,
  onChangeQty,
  onChangeWeight,
  onRemove,
  onGuestNameChange,
  onGuestPhoneChange,
  onRoomNumberChange,
  onNoteChange,
  onSubmit,
}: {
  cart: CartLine[];
  subtotal: number;
  expressSurcharge: number;
  total: number;
  totalQuantity: number;
  ordering: LaundryOrdering | null;
  express: boolean;
  bill: { serviceCharge: number; vat: number; total: number };
  chargeToRoom: boolean;
  onChargeToRoomChange: (value: boolean) => void;
  acceptPriceAdjust: boolean;
  onAcceptPriceAdjustChange: (value: boolean) => void;
  pickupSlotStart: string;
  onExpressChange: (value: boolean) => void;
  onPickupSlotChange: (value: string) => void;
  guestName: string;
  guestPhone: string;
  roomNumber: string;
  note: string;
  submitting: boolean;
  onClose: () => void;
  onChangeQty: (key: string, delta: number) => void;
  onChangeWeight: (key: string, delta: number) => void;
  onRemove: (key: string) => void;
  onGuestNameChange: (value: string) => void;
  onGuestPhoneChange: (value: string) => void;
  onRoomNumberChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <Sheet open onClose={onClose}>
        <SheetHeader>
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-slate-200" />
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-950">Giỏ giặt là</h2>
              <p className="text-sm text-slate-500">{totalQuantity} món · {money(total)}</p>
            </div>
            <Button variant="secondary" size="icon" className="rounded-full" onClick={onClose}>
              <ChevronDown className="h-5 w-5" />
            </Button>
          </div>
        </SheetHeader>

        <SheetContent>
          <div className="space-y-3">
            {cart.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                Chưa có đồ trong giỏ.
              </div>
            ) : cart.map(line => (
              <div key={line.key} className="rounded-3xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">{pickText(line.item.name)}</p>
                    <p className="mt-1 text-sm text-slate-500">{SERVICE_LABEL[line.price.serviceType]} · {priceText(line.price)}</p>
                  </div>
                  <Button onClick={() => onRemove(line.key)} variant="outline" size="icon" className="rounded-full text-red-500">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {isPerKg(line.price) ? (
                  <>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-500">Số kg ước tính</span>
                      <div className="flex items-center gap-2">
                        <Button onClick={() => onChangeWeight(line.key, -WEIGHT_STEP)} variant="outline" size="icon" className="rounded-full"><Minus className="h-4 w-4" /></Button>
                        <span className="w-14 text-center font-bold">{line.weightKg} kg</span>
                        <Button onClick={() => onChangeWeight(line.key, WEIGHT_STEP)} variant="outline" size="icon" className="rounded-full"><Plus className="h-4 w-4" /></Button>
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Một túi giặt thường khoảng 3–5 kg. Khách sạn cân lại khi nhận đồ; giá theo số kg thật ({money(lineAmount(line), line.price.currency)} tạm tính).</p>
                  </>
                ) : (
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-500">Số lượng</span>
                    <div className="flex items-center gap-2">
                      <Button onClick={() => onChangeQty(line.key, -1)} variant="outline" size="icon" className="rounded-full"><Minus className="h-4 w-4" /></Button>
                      <span className="w-8 text-center font-bold">{line.quantity}</span>
                      <Button onClick={() => onChangeQty(line.key, 1)} variant="outline" size="icon" className="rounded-full"><Plus className="h-4 w-4" /></Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <ReceiptText className="h-5 w-5 text-indigo-600" />
              <h3 className="font-bold text-slate-950">Thông tin nhận đồ</h3>
            </div>
            <div className="grid gap-3">
              <Input placeholder={ordering?.externalGuest ? 'Tên khách (bắt buộc)' : 'Tên khách'} value={guestName} onChange={e => onGuestNameChange(e.target.value)} />
              {ordering?.externalGuest ? (
                <>
                  <Input type="tel" placeholder="Số điện thoại (bắt buộc)" value={guestPhone} onChange={e => onGuestPhoneChange(e.target.value)} />
                  <p className="text-xs text-slate-500">Khách sạn gọi số này khi đồ xong. Anh/chị mang đồ tới lễ tân và thanh toán khi nhận đồ.</p>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Input placeholder="Số điện thoại" value={guestPhone} onChange={e => onGuestPhoneChange(e.target.value)} />
                  <Input placeholder="Phòng" value={roomNumber} onChange={e => onRoomNumberChange(e.target.value)} />
                </div>
              )}
              <Textarea placeholder="Ghi chú: đồ dễ phai màu, cần giặt riêng..." value={note} onChange={e => onNoteChange(e.target.value)} />
            </div>
          </div>

          {ordering && (
            <div className="mt-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center gap-2">
                <Clock3 className="h-5 w-5 text-indigo-600" />
                <h3 className="font-bold text-slate-950">{ordering.externalGuest ? 'Giờ mang đồ tới quầy' : 'Giờ lấy đồ'}</h3>
              </div>
              <select
                value={pickupSlotStart}
                onChange={e => onPickupSlotChange(e.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">{ordering.externalGuest ? 'Mang tới ngay' : 'Lấy sớm nhất có thể'}</option>
                {ordering.pickupSlots.map(slot => (
                  <option key={slot.start} value={slot.start}>{slotLabel(slot.start, slot.end, ordering.timeZone)}</option>
                ))}
              </select>
              <p className="mt-2 text-xs text-slate-500">
                Đồ lấy trước {ordering.cutoffTime} được trả trong ngày lúc {ordering.returnTime}; sau giờ này trả ngày hôm sau.
              </p>
              {ordering.express.enabled && (
                <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={express} onChange={e => onExpressChange(e.target.checked)} />
                  <span className="text-sm">
                    <span className="flex items-center gap-1 font-bold text-amber-900"><Sparkles className="h-4 w-4" /> Giặt nhanh</span>
                    <span className="text-amber-800">Trả trong khoảng {ordering.express.turnaroundHours} giờ sau khi lấy đồ · phụ phí {ordering.express.surchargePercent}%</span>
                  </span>
                </label>
              )}
              {ordering.roomCharge?.available && (
                <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-3">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={chargeToRoom} onChange={e => onChargeToRoomChange(e.target.checked)} />
                  <span className="text-sm">
                    <span className="font-bold text-indigo-900">Ghi vào phòng</span>
                    <span className="block text-indigo-800">Không trả lúc nhận đồ: khoản này được cộng vào hoá đơn phòng, thanh toán khi trả phòng.</span>
                  </span>
                </label>
              )}
              {priceAdjustText(ordering.priceAdjust) && (
                <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <input type="checkbox" className="mt-1 h-4 w-4" checked={acceptPriceAdjust} onChange={e => onAcceptPriceAdjustChange(e.target.checked)} />
                  <span className="text-sm">
                    <span className="font-bold text-slate-900">Đồng ý điều chỉnh giá sau khi kiểm đồ</span>
                    <span className="block text-slate-600">Nếu số đồ thực tế khác số đã khai, khách sạn được cập nhật giá trong phạm vi {priceAdjustText(ordering.priceAdjust)} mà không cần hỏi lại. Vượt mức này, anh/chị sẽ được hỏi xác nhận.</span>
                  </span>
                </label>
              )}
            </div>
          )}
        </SheetContent>

        <SheetFooter>
          {(expressSurcharge > 0 || bill.serviceCharge > 0 || (bill.vat > 0 && !ordering?.billing?.pricesIncludeVat)) && (
            <div className="mb-1 space-y-1 text-sm text-slate-500">
              <div className="flex justify-between"><span>Tiền giặt</span><span>{money(subtotal)}</span></div>
              {expressSurcharge > 0 && <div className="flex justify-between"><span>Phụ phí giặt nhanh</span><span>{money(expressSurcharge)}</span></div>}
              {bill.serviceCharge > 0 && <div className="flex justify-between"><span>Phí phục vụ {ordering?.billing?.serviceChargePercent}%</span><span>{money(bill.serviceCharge)}</span></div>}
              {bill.vat > 0 && !ordering?.billing?.pricesIncludeVat && <div className="flex justify-between"><span>VAT {ordering?.billing?.vatPercent}%</span><span>{money(bill.vat)}</span></div>}
            </div>
          )}
          {bill.vat > 0 && ordering?.billing?.pricesIncludeVat && (
            <p className="mb-1 text-xs text-slate-400">Giá đã gồm VAT {ordering.billing.vatPercent}% ({money(bill.vat)}).</p>
          )}
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-500">Tổng tạm tính</span>
            <strong className="text-2xl text-slate-950">{money(total)}</strong>
          </div>
          <Button disabled={!cart.length || submitting} onClick={onSubmit} size="lg" className="w-full">
            {submitting ? 'Đang gửi...' : 'Gửi yêu cầu giặt là'}
          </Button>
        </SheetFooter>
    </Sheet>
  );
}

function HistoryList({ orders, cancellingId, revisingId, vietqrByOrderId, onCancel, onVietqr, onRevision }: {
  orders: LaundryOrder[];
  cancellingId: string;
  revisingId: string;
  onRevision: (order: LaundryOrder, accept: boolean) => void;
  vietqrByOrderId: Record<string, VietqrState>;
  onCancel: (order: LaundryOrder) => void;
  onVietqr: (order: LaundryOrder) => void;
}) {
  if (!orders.length) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500 shadow-sm">
        <History className="mx-auto mb-3 h-8 w-8 text-slate-300" />
        Chưa có lịch sử đặt giặt là trên thiết bị này.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {orders.map(order => (
        <div key={order.id} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          {(() => {
            const vietqr = vietqrByOrderId[order.id];
            return (
              <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Order</p>
              <h2 className="text-lg font-bold text-slate-950">{order.orderCode}</h2>
              <p className="mt-1 inline-flex items-center gap-1 text-sm text-slate-500"><Clock3 className="h-4 w-4" /> {formatDateTime(order.updatedAt ?? order.createdAt)}</p>
            </div>
            <Badge className={STATUS_CLASS[order.status] ?? 'border-slate-200 bg-slate-100 text-slate-700'}>
              {STATUS_LABEL[order.status] ?? order.status}
            </Badge>
          </div>
          <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-slate-500">Phòng/khách</span>
              <span className="font-semibold text-slate-900">{[order.roomNumber ? `Phòng ${order.roomNumber}` : '', order.guestName].filter(Boolean).join(' · ') || '—'}</span>
            </div>
            {order.express && (
              <div className="mt-2 flex justify-between gap-3">
                <span className="text-slate-500">Giặt nhanh</span>
                <span className="font-semibold text-amber-700">+{money(order.expressSurcharge ?? 0, order.currency)}</span>
              </div>
            )}
            <div className="mt-2 flex justify-between gap-3">
              <span className="text-slate-500">Tổng tiền</span>
              <span className="font-semibold text-slate-900">{money(order.total, order.currency)}</span>
            </div>
            {order.metadata?.lastRevision && Number(order.metadata.lastRevision.previousTotal) !== Number(order.total) && (
              <p className="mt-1 text-right text-xs text-amber-700">
                Giá đã điều chỉnh sau kiểm đồ (trước: {money(order.metadata.lastRevision.previousTotal, order.currency)})
              </p>
            )}
            <div className="mt-2 flex justify-between gap-3">
              <span className="text-slate-500">Thanh toán</span>
              <span className="font-semibold text-slate-900">
                {PAYMENT_LABEL[order.paymentStatus ?? 'unpaid'] ?? order.paymentStatus}
                {order.paymentStatus === 'partial' && Number(order.paidTotal ?? 0) > 0 ? ` (${money(order.paidTotal ?? 0, order.currency)})` : ''}
              </span>
            </div>
            {order.promisedAt && !['completed', 'cancelled', 'delivered'].includes(order.status) && (
              <div className="mt-2 flex justify-between gap-3">
                <span className="text-slate-500">Dự kiến trả đồ</span>
                <span className="font-semibold text-slate-900">{formatDateTime(order.promisedAt)}</span>
              </div>
            )}
          </div>
          {Boolean(order.lines?.length) && (
            <div className="mt-3 space-y-2">
              {order.lines?.map(line => (
                <div key={line.id} className="rounded-2xl border border-slate-100 px-3 py-2 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-semibold text-slate-900">{pickText(line.itemSnapshot?.name)} {line.weightKg ? `${Number(line.weightKg)} kg` : `x${line.quantity}`}</span>
                    <span className="shrink-0 text-slate-500">{money(line.lineTotal, order.currency)}</span>
                  </div>
                  {line.condition && (line.condition.tags?.length || line.condition.note) ? (
                    <p className="mt-1 text-xs text-amber-700">
                      Tình trạng lúc nhận: {[...(line.condition.tags ?? []).map(tag => CONDITION_LABEL[tag] ?? tag), line.condition.note].filter(Boolean).join(', ')}
                    </p>
                  ) : null}
                  {line.condition?.photos?.length ? (
                    <div className="mt-1 flex gap-1">
                      {line.condition.photos.slice(0, 4).map(photo => <img key={photo.url} src={photo.url} alt="" className="h-10 w-10 rounded-lg object-cover" />)}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {order.status === 'awaiting_guest' && order.pendingRevision && (
            <div className="mt-3 space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm">
              <p className="font-bold text-amber-900">Khách sạn đã kiểm đồ: giá thay đổi</p>
              <div className="space-y-1">
                {(order.pendingRevision.lines ?? []).filter(line => line.quantity > 0).map((line, index) => (
                  <div key={line.lineId ?? index} className="flex justify-between gap-3 text-amber-900">
                    <span>{pickText(line.itemSnapshot?.name)} {line.weightKg ? `${line.weightKg} kg` : `x${line.quantity}`}</span>
                    <span>{money(line.lineTotal, order.currency)}</span>
                  </div>
                ))}
              </div>
              <div className="flex justify-between gap-3 border-t border-amber-200 pt-2 font-semibold">
                <span>Giá mới</span>
                <span>
                  <span className="mr-2 text-xs font-normal text-slate-500 line-through">{money(order.pendingRevision.previousTotal ?? order.total, order.currency)}</span>
                  {money(order.pendingRevision.totals?.total ?? 0, order.currency)}
                </span>
              </div>
              {order.pendingRevision.note && <p className="text-xs text-amber-800">Ghi chú: {order.pendingRevision.note}</p>}
              {order.pendingRevision.rejectedAt ? (
                <p className="text-xs font-semibold text-amber-800">Anh/chị đã báo chưa đồng ý. Nhân viên sẽ liên hệ.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" size="sm" onClick={() => onRevision(order, true)} disabled={revisingId === order.id}>Đồng ý giá mới</Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => onRevision(order, false)} disabled={revisingId === order.id}>Chưa đồng ý</Button>
                </div>
              )}
            </div>
          )}
          {canPayByQr(order) && (
            <div className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50 p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-indigo-900">Thanh toán VietQR</p>
                  <p className="text-xs text-indigo-700">Tạo mã QR đúng theo order {order.orderCode}.</p>
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={() => onVietqr(order)} disabled={vietqr?.loading}>
                  {vietqr?.loading ? 'Đang tạo...' : 'Hiện QR'}
                </Button>
              </div>
              {vietqr?.error && <p className="mt-2 text-sm font-semibold text-red-600">{vietqr.error}</p>}
              {vietqr?.data?.enabled && (
                <div className="mt-3 grid gap-3 rounded-2xl bg-white p-3 text-sm">
                  {vietqr.data.qrImageUrl && <img src={vietqr.data.qrImageUrl} alt="VietQR giặt là" className="mx-auto h-56 w-56 rounded-2xl border object-contain" />}
                  <div className="space-y-1 text-slate-700">
                    <p><span className="text-slate-500">Ngân hàng:</span> <strong>{vietqr.data.bankCode}</strong></p>
                    <p><span className="text-slate-500">Tài khoản:</span> <strong>{vietqr.data.accountNo}</strong>{vietqr.data.accountName ? ` · ${vietqr.data.accountName}` : ''}</p>
                    <p><span className="text-slate-500">Số tiền:</span> <strong>{money(vietqr.data.amount ?? order.total, vietqr.data.currency ?? order.currency)}</strong></p>
                    <p><span className="text-slate-500">Nội dung:</span> <strong>{vietqr.data.transferContent}</strong></p>
                  </div>
                </div>
              )}
            </div>
          )}
          {order.status === 'submitted' && (
            <Button
              type="button"
              onClick={() => onCancel(order)}
              disabled={cancellingId === order.id}
              variant="destructive"
              className="mt-3 w-full"
            >
              {cancellingId === order.id ? 'Đang hủy...' : 'Hủy yêu cầu'}
            </Button>
          )}
              </>
            );
          })()}
        </div>
      ))}
    </div>
  );
}
