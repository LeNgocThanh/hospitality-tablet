'use client';
import { useEffect, useMemo, useState } from 'react';
import { hotelApi, laundryApi } from '@/api/client';
import type { Hotel, LocalizedText } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import QRCode from 'qrcode';
import { BarChart3, CreditCard, Plus, QrCode, RefreshCw, Save, Trash2, WashingMachine } from 'lucide-react';
import { IncidentsTab, INSPECTABLE_STATUSES, InspectionPanel, ReportIncidentForm } from './inspection';

type Tab = 'catalog' | 'orders' | 'bills' | 'incidents' | 'reports';
type LaundryCategory = { id: string; key: string; name: LocalizedText; priority?: number; enabled?: boolean };
type LaundryItem = { id: string; sku: string; categoryId?: string; name: LocalizedText; enabled?: boolean; available?: boolean };
type LaundryPrice = { id: string; itemId: string; serviceType: string; unit?: 'per_item' | 'per_kg'; minWeightKg?: string | null; price: string; currency: string; enabled?: boolean };

/** URL mini-app giặt là in lên QR khách ngoài (đợt 2d). */
const LAUNDRY_BASE_URL = process.env.NEXT_PUBLIC_LAUNDRY_URL || 'http://localhost:5176';

function priceUnitLabel(price: Pick<LaundryPrice, 'unit' | 'minWeightKg'>) {
  if (price.unit !== 'per_kg') return 'Theo món';
  return Number(price.minWeightKg ?? 0) > 0 ? `Theo kg (tối thiểu ${Number(price.minWeightKg)} kg)` : 'Theo kg';
}
type LaundryOrder = {
  id: string;
  orderCode: string;
  status: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentReference?: string;
  guestName?: string;
  guestPhone?: string;
  roomNumber?: string;
  pickupTime?: string;
  deliveryTime?: string;
  note?: string;
  express?: boolean;
  expressSurcharge?: string;
  promisedAt?: string;
  total: string;
  vatTotal?: string;
  serviceChargeTotal?: string;
  paidTotal?: string;
  roomChargeOpen?: string;
  adjustmentTotal?: string;
  currency: string;
  createdAt: string;
  metadata?: Record<string, any>;
  /** Đề xuất giá mới chờ khách xác nhận (đợt 2c). */
  pendingRevision?: { totals?: { total: number }; rejectedAt?: string; rejectReason?: string; expiresAt?: string } | null;
};
/** Một dòng sổ giao dịch (đợt 2b). */
type LedgerRow = { id: string; kind: string; amount: string; currency: string; method: string; reference?: string; note?: string; actor?: string; createdAt: string; metadata?: Record<string, any> };
type LaundryReport = {
  totalOrders: number;
  totalRevenue: number;
  unpaidAmount: number;
  orderValue?: number;
  vatTotal?: number;
  serviceChargeTotal?: number;
  refundDueAmount?: number;
  roomChargeOpen?: number;
  money?: { collected: number; refunded: number; netCollected: number; adjustments: number; roomCharged: number; roomSettled: number; compensationPaid?: number; byMethod: Record<string, number> };
  byStatus: Record<string, number>;
  byPaymentStatus: Record<string, number>;
  itemSales: Array<{ itemId: string; name: LocalizedText; quantity: number; weightKg?: number; revenue: number }>;
};
type PaymentTransaction = {
  id: string;
  targetId: string;
  reference: string;
  expectedAmount: string;
  receivedAmount?: string;
  currency: string;
  status: string;
  transferContent?: string;
  note?: string;
  updatedAt: string;
  createdAt: string;
};

const SERVICE_TYPES = [
  { value: 'wash', label: 'Giặt' },
  { value: 'dry_clean', label: 'Giặt khô' },
  { value: 'iron', label: 'Là/Ủi' },
  { value: 'wash_iron', label: 'Giặt + là' },
];

/** Giá cũ kiểu "Nhanh" chỉ còn để hiển thị: giặt nhanh giờ là phụ phí % cấp order (cài đặt khách sạn). */
const LEGACY_SERVICE_LABEL: Record<string, string> = { express: 'Nhanh (kiểu cũ, đã tắt)' };

const ORDER_STATUSES = [
  { value: 'submitted', label: 'Mới gửi' },
  { value: 'accepted', label: 'Đã nhận yêu cầu' },
  { value: 'awaiting_guest', label: 'Chờ khách xác nhận giá' },
  { value: 'inspected', label: 'Đã lấy & kiểm đồ' },
  { value: 'processing', label: 'Đang giặt' },
  { value: 'ready', label: 'Giặt xong' },
  { value: 'delivered', label: 'Đã trả đồ' },
  { value: 'completed', label: 'Hoàn tất' },
  { value: 'cancelled', label: 'Đã hủy' },
];

/**
 * Trạng thái chỉ đi tiến (được nhảy bước); huỷ khi chưa kết thúc. Khớp luật backend.
 * "Chờ khách xác nhận" do hệ thống đặt sau kiểm đồ: chỉ thoát bằng khách đồng ý, kiểm lại hoặc huỷ.
 */
function orderStatusOptions(current: string) {
  if (['completed', 'cancelled'].includes(current)) return ORDER_STATUSES.filter(status => status.value === current);
  const cancelled = ORDER_STATUSES.find(status => status.value === 'cancelled')!;
  if (current === 'awaiting_guest') return [ORDER_STATUSES.find(status => status.value === current)!, cancelled];
  const sequence = ORDER_STATUSES.filter(status => !['cancelled', 'awaiting_guest'].includes(status.value));
  const index = sequence.findIndex(status => status.value === current);
  const next = index < 0 ? sequence : sequence.slice(index);
  return [...next, ORDER_STATUSES.find(status => status.value === 'cancelled')!];
}

/** Trạng thái thanh toán tính từ sổ giao dịch (đợt 2b), không chọn tay. */
const PAYMENT_STATUSES = [
  { value: 'unpaid', label: 'Chưa thanh toán' },
  { value: 'partial', label: 'Trả một phần' },
  { value: 'paid', label: 'Đã thanh toán' },
  { value: 'room_charged', label: 'Ghi vào phòng' },
  { value: 'refund_due', label: 'Cần hoàn tiền' },
  { value: 'refunded', label: 'Đã hoàn tiền' },
  { value: 'voided', label: 'Huỷ, chưa thu' },
];

/** Phương thức thu tiền thật. Ghi vào phòng là thao tác riêng. */
const PAYMENT_METHODS = [
  { value: 'cash', label: 'Tiền mặt' },
  { value: 'bank_transfer', label: 'Chuyển khoản' },
  { value: 'card', label: 'Thẻ' },
  { value: 'qr', label: 'QR' },
  { value: 'other', label: 'Khác' },
];

const LEDGER_KIND_LABEL: Record<string, string> = {
  payment: 'Thu tiền',
  refund: 'Hoàn tiền',
  adjustment: 'Điều chỉnh',
  room_charge: 'Ghi vào phòng',
  room_settlement: 'Thu khoản ghi phòng',
  room_charge_void: 'Huỷ ghi phòng',
  compensation: 'Bồi thường',
};

const METHOD_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ', qr: 'QR', room: 'Phòng', other: 'Khác', room_charge: 'Ghi nợ phòng' };

const PAYMENT_ERROR: Record<string, string> = {
  PAYMENT_EXCEEDS_BALANCE: 'Số tiền vượt số còn thiếu.',
  PAYMENT_ALREADY_RECORDED: 'Mã giao dịch này đã được ghi.',
  INVALID_PAYMENT_AMOUNT: 'Số tiền không hợp lệ.',
  LAUNDRY_ORDER_CANCELLED: 'Order đã huỷ.',
  REFUND_REASON_REQUIRED: 'Cần nhập lý do.',
  REFUND_EXCEEDS_PAID: 'Số hoàn vượt số đã thu.',
  REFUND_NEEDS_MANAGER_APPROVAL: 'Vượt ngưỡng: cần quản lý thực hiện.',
  LAUNDRY_PAYMENT_ALREADY_VOIDED: 'Khoản này đã được huỷ.',
  ROOM_CHARGE_DISABLED: 'Khách sạn đang tắt ghi vào phòng.',
  ROOM_CHARGE_NO_ROOM: 'Order không có số phòng.',
  ROOM_NOT_VERIFIED: 'Phòng chưa xác thực.',
  ROOM_CHARGE_LIMIT_EXCEEDED: 'Vượt hạn mức ghi phòng của phòng này.',
  NOTHING_TO_CHARGE: 'Order không còn tiền phải thu.',
  NO_OPEN_ROOM_CHARGE: 'Không có khoản ghi phòng đang mở.',
  NOTHING_TO_WRITE_OFF: 'Không còn phần thiếu.',
  PAYMENT_AMOUNT_SHORT: 'Khách chuyển thiếu.',
};

function errorMessage(err: any, fallback: string) {
  const code = err?.response?.data?.message;
  return PAYMENT_ERROR[code] ?? (typeof code === 'string' ? code : fallback);
}

/** Số còn thiếu tính như backend (`summarizeLedger`). */
function orderRemaining(order: LaundryOrder) {
  if (order.status === 'cancelled') return 0;
  const covered = Number(order.paidTotal ?? 0) + Number(order.roomChargeOpen ?? 0) + Number(order.adjustmentTotal ?? 0);
  return Math.max(0, Math.round((Number(order.total ?? 0) - covered) * 100) / 100);
}

function paymentVariant(status?: string): 'success' | 'warning' | 'gray' | 'info' {
  if (status === 'paid') return 'success';
  if (status === 'partial' || status === 'refund_due') return 'warning';
  if (status === 'room_charged') return 'info';
  return 'gray';
}

function pickText(value: LocalizedText | undefined) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function money(value: string | number, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

function dateTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN') : '—';
}

function statusLabel(value: string) {
  return ORDER_STATUSES.find(item => item.value === value)?.label ?? value;
}

function paymentLabel(value?: string) {
  return PAYMENT_STATUSES.find(item => item.value === value)?.label ?? value ?? 'Chưa thanh toán';
}

function paymentTransactionLabel(value: string) {
  return {
    pending: 'Chờ đối soát',
    matched: 'Đã khớp',
    within_tolerance: 'Lệch trong ngưỡng',
    partial: 'Chuyển thiếu',
    overpaid: 'Chuyển thừa',
    unmatched: 'Không khớp order',
    amount_mismatch: 'Lệch tiền',
    manual_confirmed: 'Xác nhận tay',
    cancelled: 'Đã hủy',
    expired: 'Hết hạn',
  }[value] ?? value;
}

export default function LaundryPage() {
  const [tab, setTab] = useState<Tab>('catalog');
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [categories, setCategories] = useState<LaundryCategory[]>([]);
  const [items, setItems] = useState<LaundryItem[]>([]);
  const [prices, setPrices] = useState<LaundryPrice[]>([]);
  const [orders, setOrders] = useState<LaundryOrder[]>([]);
  const [bills, setBills] = useState<LaundryOrder[]>([]);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>([]);
  const [report, setReport] = useState<LaundryReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);
  const [orderFilter, setOrderFilter] = useState({ status: '', from: '', to: '' });
  const [billFilter, setBillFilter] = useState({ paymentStatus: '', from: '', to: '' });
  const [reportFilter, setReportFilter] = useState({ from: '', to: '' });
  const [categoryForm, setCategoryForm] = useState({ key: '', nameVi: '', nameEn: '' });
  const [itemForm, setItemForm] = useState({ sku: '', categoryId: '', nameVi: '', nameEn: '' });
  const [priceForm, setPriceForm] = useState<PriceForm>({ itemId: '', serviceType: 'wash', price: '', unit: 'per_item', minWeightKg: '' });
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [reporting, setReporting] = useState<LaundryOrder | null>(null);

  const categoryById = useMemo(() => new Map(categories.map(item => [item.id, item])), [categories]);
  const itemById = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);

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
      const [catRes, itemRes, priceRes, orderRes, billRes, paymentRes, reportRes] = await Promise.all([
        laundryApi.listCategories(hotelSlug),
        laundryApi.listItems(hotelSlug),
        laundryApi.listPrices(hotelSlug),
        laundryApi.listOrders(hotelSlug, compactParams(orderFilter)),
        laundryApi.listBills(hotelSlug, compactParams(billFilter)),
        laundryApi.listPaymentTransactions(hotelSlug, { limit: 80 }).catch(() => ({ data: [] })),
        laundryApi.reportSummary(hotelSlug, compactParams(reportFilter)),
      ]);
      setCategories(catRes.data ?? []);
      setItems(itemRes.data ?? []);
      setPrices(priceRes.data ?? []);
      setOrders(orderRes.data ?? []);
      setBills(billRes.data ?? []);
      setPaymentTransactions(paymentRes.data ?? []);
      setReport(reportRes.data ?? null);
    } finally {
      setLoading(false);
    }
  }

  async function reloadOrders() {
    if (!hotelSlug) return;
    const res = await laundryApi.listOrders(hotelSlug, compactParams(orderFilter));
    setOrders(res.data ?? []);
  }

  async function reloadBills() {
    if (!hotelSlug) return;
    const [res, paymentRes] = await Promise.all([
      laundryApi.listBills(hotelSlug, compactParams(billFilter)),
      laundryApi.listPaymentTransactions(hotelSlug, { limit: 80 }).catch(() => ({ data: [] })),
    ]);
    setBills(res.data ?? []);
    setPaymentTransactions(paymentRes.data ?? []);
  }

  async function reloadReport() {
    if (!hotelSlug) return;
    const res = await laundryApi.reportSummary(hotelSlug, compactParams(reportFilter));
    setReport(res.data ?? null);
  }

  async function createCategory() {
    if (!categoryForm.key.trim() || !categoryForm.nameVi.trim()) return;
    setSaving(true);
    try {
      await laundryApi.createCategory(hotelSlug, { key: categoryForm.key.trim(), name: { vi: categoryForm.nameVi.trim(), en: categoryForm.nameEn.trim() } });
      setCategoryForm({ key: '', nameVi: '', nameEn: '' });
      await loadData();
      setToast({ msg: 'Đã tạo nhóm đồ giặt là', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được nhóm đồ', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function createItem() {
    if (!itemForm.sku.trim() || !itemForm.nameVi.trim()) return;
    setSaving(true);
    try {
      await laundryApi.createItem(hotelSlug, { sku: itemForm.sku.trim(), categoryId: itemForm.categoryId || undefined, name: { vi: itemForm.nameVi.trim(), en: itemForm.nameEn.trim() } });
      setItemForm({ sku: '', categoryId: '', nameVi: '', nameEn: '' });
      await loadData();
      setToast({ msg: 'Đã tạo loại đồ giặt', type: 'success' });
    } catch {
      setToast({ msg: 'Không tạo được loại đồ', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function createPrice() {
    if (!priceForm.itemId || !priceForm.price) return;
    setSaving(true);
    try {
      await laundryApi.createPrice(hotelSlug, {
        itemId: priceForm.itemId,
        serviceType: priceForm.serviceType,
        price: priceForm.price,
        unit: priceForm.unit,
        minWeightKg: priceForm.unit === 'per_kg' && priceForm.minWeightKg ? Number(priceForm.minWeightKg) : undefined,
        currency: 'VND',
      });
      setPriceForm({ itemId: '', serviceType: 'wash', price: '', unit: 'per_item', minWeightKg: '' });
      await loadData();
      setToast({ msg: 'Đã lưu giá giặt là', type: 'success' });
    } catch {
      setToast({ msg: 'Không lưu được giá', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function remove(kind: 'category' | 'item' | 'price', id: string) {
    if (!confirm('Xóa mục này?')) return;
    if (kind === 'category') await laundryApi.deleteCategory(hotelSlug, id);
    if (kind === 'item') await laundryApi.deleteItem(hotelSlug, id);
    if (kind === 'price') await laundryApi.deletePrice(hotelSlug, id);
    await loadData();
  }

  async function updateOrderStatus(order: LaundryOrder, status: string) {
    if (status === order.status) return;
    const note = prompt('Ghi chú trạng thái nếu có') ?? undefined;
    try {
      await laundryApi.updateOrderStatus(hotelSlug, order.id, status, note);
    } catch (err: any) {
      const code = err?.response?.data?.message;
      const messages: Record<string, string> = {
        LAUNDRY_STATUS_TRANSITION_INVALID: 'Trạng thái chỉ được đi tiến.',
        LAUNDRY_ORDER_HAS_PAYMENT: 'Order còn tiền đã thu hoặc khoản ghi phòng: hoàn/huỷ ghi phòng trước khi huỷ.',
      };
      setToast({ msg: messages[code] ?? (typeof code === 'string' ? code : 'Không đổi được trạng thái'), type: 'error' });
    }
    await loadData();
  }

  /** Chạy một thao tác thu/hoàn, báo lỗi theo mã backend rồi tải lại. */
  async function runPayment(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      setToast({ msg: success, type: 'success' });
    } catch (err: any) {
      setToast({ msg: errorMessage(err, 'Không thực hiện được'), type: 'error' });
    }
    await loadData();
  }

  async function onPaymentAction(order: LaundryOrder, action: PaymentAction, method: string) {
    const remaining = orderRemaining(order);
    if (action === 'pay') {
      const input = prompt(`Số tiền thu (còn thiếu ${money(remaining, order.currency)})`, String(remaining));
      if (input === null) return;
      const reference = method === 'cash' ? undefined : prompt('Mã tham chiếu nếu có') ?? undefined;
      await runPayment(() => laundryApi.recordPayment(hotelSlug, order.id, { amount: Number(input), method, reference: reference || undefined }), 'Đã ghi khoản thu');
    } else if (action === 'room') {
      const verified = order.metadata?.roomVerified === true;
      if (!verified && !confirm(`Order chưa đặt từ thiết bị gắn phòng. Anh/chị xác nhận khách đang ở phòng ${order.roomNumber ?? '?'}?`)) return;
      await runPayment(() => laundryApi.chargeToRoom(hotelSlug, order.id, { verifyRoom: !verified }), `Đã ghi ${money(remaining, order.currency)} vào phòng ${order.roomNumber}`);
    } else if (action === 'refund') {
      const paid = Number(order.paidTotal ?? 0);
      const input = prompt(`Số tiền hoàn (đã thu ${money(paid, order.currency)})`, String(paid));
      if (input === null) return;
      const reason = prompt('Lý do hoàn tiền (bắt buộc)');
      if (!reason?.trim()) return;
      await runPayment(() => laundryApi.refundPayment(hotelSlug, order.id, { amount: Number(input), method, reason }), 'Đã ghi hoàn tiền');
    } else if (action === 'voidRoom') {
      const reason = prompt('Lý do huỷ khoản ghi phòng (bắt buộc)');
      if (!reason?.trim()) return;
      await runPayment(() => laundryApi.voidRoomCharge(hotelSlug, order.id, { reason }), 'Đã huỷ khoản ghi phòng');
    } else if (action === 'writeOff') {
      const reason = prompt(`Bỏ phần còn thiếu ${money(remaining, order.currency)}. Lý do (bắt buộc)`);
      if (!reason?.trim()) return;
      await runPayment(() => laundryApi.writeOff(hotelSlug, order.id, { reason }), 'Đã bỏ phần thiếu');
    }
  }

  async function voidLedgerRow(order: LaundryOrder, row: LedgerRow) {
    const reason = prompt(`Huỷ khoản ${LEDGER_KIND_LABEL[row.kind] ?? row.kind} ${money(row.amount, row.currency)}. Lý do (bắt buộc)`);
    if (!reason?.trim()) return;
    await runPayment(() => laundryApi.refundPayment(hotelSlug, order.id, { voidPaymentId: row.id, reason }), 'Đã huỷ khoản thu');
  }

  async function confirmPaymentTransaction(transaction: PaymentTransaction) {
    const note = prompt('Ghi chú xác nhận thanh toán nếu có') ?? undefined;
    try {
      await laundryApi.confirmPaymentTransaction(hotelSlug, transaction.id, { note });
      setToast({ msg: 'Đã xác nhận thanh toán', type: 'success' });
    } catch (err: any) {
      const code = err?.response?.data?.message;
      if (code !== 'PAYMENT_AMOUNT_SHORT') {
        setToast({ msg: typeof code === 'string' ? `Không xác nhận được: ${code}` : 'Không xác nhận được thanh toán', type: 'error' });
        return;
      }
      // Khách chuyển thiếu: chỉ đánh dấu đã trả khi staff chấp nhận phần thiếu.
      const received = transaction.receivedAmount ? money(transaction.receivedAmount, transaction.currency) : '?';
      const ok = confirm(`Khách chuyển thiếu (nhận ${received}, cần ${money(transaction.expectedAmount, transaction.currency)}). Vẫn coi order là đã trả đủ? (ghi điều chỉnh phần thiếu)`);
      if (!ok) return;
      try {
        await laundryApi.confirmPaymentTransaction(hotelSlug, transaction.id, { note, acceptShortfall: true });
        setToast({ msg: 'Đã xác nhận, chấp nhận khách trả thiếu', type: 'success' });
      } catch (err: any) {
        setToast({ msg: errorMessage(err, 'Không xác nhận được thanh toán'), type: 'error' });
        return;
      }
    }
    await loadData();
  }

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Mini app</p>
          <h1 className="text-3xl font-bold text-gray-900">Giặt là</h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý bảng giá, order, bill và báo cáo doanh thu giặt là.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="w-72">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={loadData} disabled={!hotelSlug || loading}><RefreshCw className="h-4 w-4" /> Tải lại</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 rounded-2xl bg-gray-100 p-2">
        <TabButton active={tab === 'catalog'} onClick={() => setTab('catalog')}>Catalog & Giá</TabButton>
        <TabButton active={tab === 'orders'} onClick={() => setTab('orders')}>Orders</TabButton>
        <TabButton active={tab === 'bills'} onClick={() => setTab('bills')}>Bills</TabButton>
        <TabButton active={tab === 'incidents'} onClick={() => setTab('incidents')}>Sự cố</TabButton>
        <TabButton active={tab === 'reports'} onClick={() => setTab('reports')}>Báo cáo</TabButton>
      </div>

      {loading ? <Spinner /> : (
        <>
          {tab === 'catalog' && (
            <CatalogTab
              categories={categories}
              items={items}
              prices={prices}
              categoryById={categoryById}
              itemById={itemById}
              categoryForm={categoryForm}
              itemForm={itemForm}
              priceForm={priceForm}
              saving={saving}
              onCategoryForm={setCategoryForm}
              onItemForm={setItemForm}
              onPriceForm={setPriceForm}
              onCreateCategory={createCategory}
              onCreateItem={createItem}
              onCreatePrice={createPrice}
              onRemove={remove}
            />
          )}
          {tab === 'catalog' && <PublicQrCard hotelSlug={hotelSlug} onToast={(msg, type) => setToast({ msg, type })} />}
          {tab === 'orders' && (
            <div className="space-y-4">
              {inspecting ? (
                <InspectionPanel
                  hotelSlug={hotelSlug}
                  orderId={inspecting}
                  items={items}
                  prices={prices}
                  onClose={() => setInspecting(null)}
                  onError={msg => setToast({ msg, type: 'error' })}
                  onDone={async msg => { setInspecting(null); setToast({ msg, type: 'success' }); await loadData(); }}
                />
              ) : null}
              {reporting ? (
                <ReportIncidentForm
                  hotelSlug={hotelSlug}
                  order={reporting}
                  onClose={() => setReporting(null)}
                  onError={msg => setToast({ msg, type: 'error' })}
                  onDone={msg => { setReporting(null); setToast({ msg, type: 'success' }); }}
                />
              ) : null}
              <OrdersTab
                orders={orders}
                filter={orderFilter}
                onFilter={setOrderFilter}
                onReload={reloadOrders}
                onStatus={updateOrderStatus}
                onInspect={order => { setReporting(null); setInspecting(order.id); }}
                onReportIncident={order => { setInspecting(null); setReporting(order); }}
              />
            </div>
          )}
          {tab === 'incidents' && <IncidentsTab hotelSlug={hotelSlug} onToast={(msg, type) => setToast({ msg, type })} />}
          {tab === 'bills' && (
            <BillsTab
              bills={bills}
              paymentTransactions={paymentTransactions}
              filter={billFilter}
              onFilter={setBillFilter}
              onReload={reloadBills}
              hotelSlug={hotelSlug}
              onPaymentAction={onPaymentAction}
              onVoidRow={voidLedgerRow}
              onConfirmPaymentTransaction={confirmPaymentTransaction}
            />
          )}
          {tab === 'reports' && (
            <ReportsTab
              report={report}
              filter={reportFilter}
              onFilter={setReportFilter}
              onReload={reloadReport}
            />
          )}
        </>
      )}
    </div>
  );
}

function CatalogTab(props: {
  categories: LaundryCategory[];
  items: LaundryItem[];
  prices: LaundryPrice[];
  categoryById: Map<string, LaundryCategory>;
  itemById: Map<string, LaundryItem>;
  categoryForm: { key: string; nameVi: string; nameEn: string };
  itemForm: { sku: string; categoryId: string; nameVi: string; nameEn: string };
  priceForm: PriceForm;
  saving: boolean;
  onCategoryForm: (form: { key: string; nameVi: string; nameEn: string }) => void;
  onItemForm: (form: { sku: string; categoryId: string; nameVi: string; nameEn: string }) => void;
  onPriceForm: (form: PriceForm) => void;
  onCreateCategory: () => void;
  onCreateItem: () => void;
  onCreatePrice: () => void;
  onRemove: (kind: 'category' | 'item' | 'price', id: string) => void;
}) {
  const { categories, items, prices, categoryById, itemById, categoryForm, itemForm, priceForm, saving, onCategoryForm, onItemForm, onPriceForm, onCreateCategory, onCreateItem, onCreatePrice, onRemove } = props;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Nhóm đồ giặt</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-3">
            <Input placeholder="key: clothes" value={categoryForm.key} onChange={e => onCategoryForm({ ...categoryForm, key: e.target.value })} />
            <Input placeholder="Tên VI" value={categoryForm.nameVi} onChange={e => onCategoryForm({ ...categoryForm, nameVi: e.target.value })} />
            <Input placeholder="Tên EN" value={categoryForm.nameEn} onChange={e => onCategoryForm({ ...categoryForm, nameEn: e.target.value })} />
          </div>
          <Button onClick={onCreateCategory} loading={saving}><Plus className="h-4 w-4" /> Thêm nhóm</Button>
          <div className="divide-y rounded-xl border">
            {categories.length === 0 ? <Empty message="Chưa có nhóm đồ" /> : categories.map(category => (
              <div key={category.id} className="flex items-center justify-between p-3">
                <div><p className="font-medium">{pickText(category.name)}</p><p className="text-xs text-gray-500">{category.key}</p></div>
                <Button variant="ghost" size="icon" onClick={() => onRemove('category', category.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Loại quần áo / đồ giặt</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-2">
            <Input placeholder="SKU: shirt" value={itemForm.sku} onChange={e => onItemForm({ ...itemForm, sku: e.target.value })} />
            <Select value={itemForm.categoryId} onChange={e => onItemForm({ ...itemForm, categoryId: e.target.value })}>
              <option value="">Không chọn nhóm</option>
              {categories.map(category => <option key={category.id} value={category.id}>{pickText(category.name)}</option>)}
            </Select>
            <Input placeholder="Tên VI" value={itemForm.nameVi} onChange={e => onItemForm({ ...itemForm, nameVi: e.target.value })} />
            <Input placeholder="Tên EN" value={itemForm.nameEn} onChange={e => onItemForm({ ...itemForm, nameEn: e.target.value })} />
          </div>
          <Button onClick={onCreateItem} loading={saving}><Plus className="h-4 w-4" /> Thêm loại đồ</Button>
          <div className="divide-y rounded-xl border">
            {items.length === 0 ? <Empty message="Chưa có loại đồ" /> : items.map(item => (
              <div key={item.id} className="flex items-center justify-between p-3">
                <div>
                  <p className="font-medium">{pickText(item.name)}</p>
                  <p className="text-xs text-gray-500">{item.sku} · {pickText(categoryById.get(item.categoryId ?? '')?.name) || 'Chưa phân nhóm'}</p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => onRemove('item', item.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Bảng giá theo loại giặt</CardTitle>
          <p className="text-xs text-gray-500">Giặt nhanh không nhập giá riêng: là phụ phí % trên giá thường, cấu hình ở Cài đặt khách sạn → Giặt là.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-6">
            <Select value={priceForm.itemId} onChange={e => onPriceForm({ ...priceForm, itemId: e.target.value })}>
              <option value="">Chọn loại đồ</option>
              {items.map(item => <option key={item.id} value={item.id}>{pickText(item.name)}</option>)}
            </Select>
            <Select value={priceForm.serviceType} onChange={e => onPriceForm({ ...priceForm, serviceType: e.target.value })}>
              {SERVICE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
            </Select>
            <Select value={priceForm.unit} onChange={e => onPriceForm({ ...priceForm, unit: e.target.value as PriceForm['unit'] })}>
              <option value="per_item">Theo món</option>
              <option value="per_kg">Theo kg</option>
            </Select>
            <Input placeholder={priceForm.unit === 'per_kg' ? 'Giá / kg' : 'Giá / món'} value={priceForm.price} onChange={e => onPriceForm({ ...priceForm, price: e.target.value })} />
            {priceForm.unit === 'per_kg'
              ? <Input type="number" min={0} step={0.5} placeholder="Tối thiểu (kg)" value={priceForm.minWeightKg} onChange={e => onPriceForm({ ...priceForm, minWeightKg: e.target.value })} />
              : <div />}
            <Button onClick={onCreatePrice} loading={saving}><Save className="h-4 w-4" /> Lưu giá</Button>
          </div>
          <DataTable
            empty="Chưa có bảng giá"
            headers={['Loại đồ', 'Dịch vụ', 'Đơn vị', 'Giá', '']}
            rows={prices.map(price => [
              pickText(itemById.get(price.itemId)?.name),
              SERVICE_TYPES.find(type => type.value === price.serviceType)?.label ?? LEGACY_SERVICE_LABEL[price.serviceType] ?? price.serviceType,
              priceUnitLabel(price),
              `${money(price.price, price.currency)}${price.unit === 'per_kg' ? ' / kg' : ''}`,
              <Button key={price.id} variant="ghost" size="icon" onClick={() => onRemove('price', price.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>,
            ])}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function OrdersTab({ orders, filter, onFilter, onReload, onStatus, onInspect, onReportIncident }: {
  orders: LaundryOrder[];
  filter: { status: string; from: string; to: string };
  onFilter: (filter: { status: string; from: string; to: string }) => void;
  onReload: () => void;
  onStatus: (order: LaundryOrder, status: string) => void;
  onInspect: (order: LaundryOrder) => void;
  onReportIncident: (order: LaundryOrder) => void;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Orders giặt là</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <FilterBar>
          <Select value={filter.status} onChange={e => onFilter({ ...filter, status: e.target.value })}>
            <option value="">Tất cả trạng thái</option>
            {ORDER_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
          <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
          <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Lọc order</Button>
        </FilterBar>
        <DataTable
          empty="Chưa có order giặt là"
          headers={['Order', 'Khách/phòng', 'Thời gian', 'Tổng', 'Thanh toán', 'Trạng thái']}
          rows={orders.map(order => [
            <div key="code">
              <p className="font-semibold">{order.orderCode}</p>
              {order.express ? <Badge variant="warning">Giặt nhanh</Badge> : null}
              {order.metadata?.externalGuest ? <Badge variant="info" className="ml-1">Khách ngoài</Badge> : null}
              {order.metadata?.weightKg ? <p className="text-xs text-gray-500">{order.metadata.weightKg} kg</p> : null}
            </div>,
            <div key="guest">{order.guestName || 'Khách'}{order.roomNumber ? <p className="text-xs text-gray-500">Phòng {order.roomNumber}</p> : null}</div>,
            <div key="time" className="text-sm">
              <p>{dateTime(order.createdAt)}</p>
              {order.pickupTime ? <p className="text-xs text-gray-500">Lấy: {order.pickupTime}</p> : null}
              {order.promisedAt ? <p className="text-xs text-gray-500">Hạn trả: {dateTime(order.promisedAt)}</p> : null}
            </div>,
            <div key="total">
              {money(order.total, order.currency)}
              {order.express && Number(order.expressSurcharge ?? 0) > 0 ? <p className="text-xs text-gray-500">gồm phụ phí {money(order.expressSurcharge ?? 0, order.currency)}</p> : null}
            </div>,
            <Badge key="payment" variant={paymentVariant(order.paymentStatus)}>{paymentLabel(order.paymentStatus)}</Badge>,
            <div key="status" className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant={order.status === 'awaiting_guest' ? 'warning' : 'info'}>{statusLabel(order.status)}</Badge>
                <Select value={order.status} onChange={e => onStatus(order, e.target.value)} className="w-40">
                  {orderStatusOptions(order.status).map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
                </Select>
              </div>
              {order.pendingRevision ? (
                <p className="text-xs text-amber-700">
                  Giá mới {money(order.pendingRevision.totals?.total ?? 0, order.currency)}
                  {order.pendingRevision.rejectedAt ? ` · khách không đồng ý${order.pendingRevision.rejectReason ? `: ${order.pendingRevision.rejectReason}` : ''}, cần gọi khách` : ' · chờ khách'}
                </p>
              ) : null}
              <div className="flex gap-2">
                {INSPECTABLE_STATUSES.includes(order.status) ? <Button size="sm" variant="outline" onClick={() => onInspect(order)}>Kiểm đồ</Button> : null}
                {order.status !== 'cancelled' ? <Button size="sm" variant="ghost" onClick={() => onReportIncident(order)}>Báo sự cố</Button> : null}
              </div>
            </div>,
          ])}
        />
      </CardContent>
    </Card>
  );
}

type PaymentAction = 'pay' | 'room' | 'refund' | 'voidRoom' | 'writeOff';

function BillsTab({ bills, paymentTransactions, filter, onFilter, onReload, hotelSlug, onPaymentAction, onVoidRow, onConfirmPaymentTransaction }: {
  bills: LaundryOrder[];
  paymentTransactions: PaymentTransaction[];
  filter: { paymentStatus: string; from: string; to: string };
  onFilter: (filter: { paymentStatus: string; from: string; to: string }) => void;
  onReload: () => void;
  hotelSlug: string;
  onPaymentAction: (order: LaundryOrder, action: PaymentAction, method: string) => void;
  onVoidRow: (order: LaundryOrder, row: LedgerRow) => void;
  onConfirmPaymentTransaction: (transaction: PaymentTransaction) => void;
}) {
  const [methodDraft, setMethodDraft] = useState<Record<string, string>>({});
  const [openLedger, setOpenLedger] = useState<{ order: LaundryOrder; rows: LedgerRow[] } | null>(null);

  async function showLedger(order: LaundryOrder) {
    const res = await laundryApi.getOrder(hotelSlug, order.id);
    setOpenLedger({ order, rows: res.data?.payments ?? [] });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5" /> Bills giặt là</CardTitle>
        <p className="text-xs text-gray-500">Trạng thái thanh toán tính từ sổ giao dịch: mỗi lần thu, hoàn, ghi phòng là một dòng, không sửa tay.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <FilterBar>
          <Select value={filter.paymentStatus} onChange={e => onFilter({ ...filter, paymentStatus: e.target.value })}>
            <option value="">Tất cả thanh toán</option>
            {PAYMENT_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
          <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
          <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Lọc bill</Button>
        </FilterBar>
        <DataTable
          empty="Chưa có bill giặt là"
          headers={['Bill', 'Khách/phòng', 'Tiền', 'Thanh toán', 'Thao tác']}
          rows={bills.map(order => {
            const remaining = orderRemaining(order);
            const paid = Number(order.paidTotal ?? 0);
            const roomOpen = Number(order.roomChargeOpen ?? 0);
            const method = methodDraft[order.id] ?? 'cash';
            const cancelled = order.status === 'cancelled';
            return [
              <div key="bill"><p className="font-semibold">{order.orderCode}</p><p className="text-xs text-gray-500">{dateTime(order.createdAt)}</p></div>,
              <div key="guest">
                {order.guestName || 'Khách'}
                {order.roomNumber ? <p className="text-xs text-gray-500">Phòng {order.roomNumber}{order.metadata?.roomVerified ? ' · đã xác thực' : ''}</p> : null}
                {order.metadata?.paymentPreference === 'room_charge' ? <Badge variant="info">Khách chọn ghi phòng</Badge> : null}
              </div>,
              <div key="money" className="text-sm">
                <p className="font-medium">{money(order.total, order.currency)}</p>
                {Number(order.vatTotal ?? 0) > 0 ? <p className="text-xs text-gray-500">VAT {money(order.vatTotal ?? 0, order.currency)}</p> : null}
                {paid ? <p className="text-xs text-gray-500">Đã thu {money(paid, order.currency)}</p> : null}
                {roomOpen ? <p className="text-xs text-indigo-600">Ghi phòng {money(roomOpen, order.currency)}</p> : null}
                {remaining ? <p className="text-xs text-amber-700">Còn thiếu {money(remaining, order.currency)}</p> : null}
              </div>,
              <Badge key="payment" variant={paymentVariant(order.paymentStatus)}>{paymentLabel(order.paymentStatus)}</Badge>,
              <div key="actions" className="flex max-w-md flex-wrap items-center gap-2">
                <Select value={method} onChange={e => setMethodDraft(current => ({ ...current, [order.id]: e.target.value }))} className="w-36">
                  {PAYMENT_METHODS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </Select>
                {!cancelled && remaining > 0 ? <Button size="sm" onClick={() => onPaymentAction(order, 'pay', method)}>Thu tiền</Button> : null}
                {!cancelled && remaining > 0 && order.roomNumber ? <Button size="sm" variant="outline" onClick={() => onPaymentAction(order, 'room', method)}>Ghi vào phòng</Button> : null}
                {!cancelled && remaining > 0 && (paid > 0 || roomOpen > 0) ? <Button size="sm" variant="outline" onClick={() => onPaymentAction(order, 'writeOff', method)}>Bỏ phần thiếu</Button> : null}
                {paid > 0 ? <Button size="sm" variant="outline" onClick={() => onPaymentAction(order, 'refund', method)}>Hoàn tiền</Button> : null}
                {roomOpen > 0 ? <Button size="sm" variant="outline" onClick={() => onPaymentAction(order, 'voidRoom', method)}>Huỷ ghi phòng</Button> : null}
                <Button size="sm" variant="ghost" onClick={() => showLedger(order)}>Sổ</Button>
              </div>,
            ];
          })}
        />
        {openLedger ? (
          <div className="rounded-xl border bg-gray-50 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-semibold text-gray-900">Sổ giao dịch {openLedger.order.orderCode}</h3>
              <Button size="sm" variant="ghost" onClick={() => setOpenLedger(null)}>Đóng</Button>
            </div>
            <DataTable
              empty="Chưa có dòng nào"
              headers={['Thời gian', 'Loại', 'Số tiền', 'Phương thức', 'Ghi chú', 'Người làm', '']}
              rows={openLedger.rows.map(row => [
                dateTime(row.createdAt),
                <span key="kind">{LEDGER_KIND_LABEL[row.kind] ?? row.kind}{row.metadata?.migratedFrom ? <span className="block text-xs text-gray-400">chuyển từ dữ liệu cũ</span> : null}</span>,
                money(row.amount, row.currency),
                METHOD_LABEL[row.method] ?? row.method,
                <span key="note" className="text-xs text-gray-600">{[row.note, row.reference].filter(Boolean).join(' · ') || '—'}</span>,
                row.actor || '—',
                ['payment', 'room_settlement'].includes(row.kind) && !row.metadata?.voidedByPaymentId
                  ? <Button key="void" size="sm" variant="ghost" onClick={() => onVoidRow(openLedger.order, row)}>Huỷ khoản này</Button>
                  : row.metadata?.voidedByPaymentId ? <span key="voided" className="text-xs text-gray-400">đã huỷ</span> : null,
              ])}
            />
          </div>
        ) : null}
        <div className="pt-2">
          <h3 className="mb-3 text-base font-semibold text-gray-900">Giao dịch VietQR / đối soát</h3>
          <DataTable
            empty="Chưa có giao dịch VietQR giặt là"
            headers={['Mã order', 'Số tiền', 'Trạng thái', 'Nội dung CK', 'Thời gian', 'Thao tác']}
            rows={paymentTransactions.map(transaction => [
              <div key="ref">
                <p className="font-semibold">{transaction.reference}</p>
                <p className="text-xs text-gray-500">{transaction.id}</p>
              </div>,
              <div key="amount">
                <p>{money(transaction.expectedAmount, transaction.currency)}</p>
                {transaction.receivedAmount ? <p className="text-xs text-gray-500">Nhận: {money(transaction.receivedAmount, transaction.currency)}</p> : null}
              </div>,
              <Badge key="status" variant={transaction.status === 'matched' || transaction.status === 'manual_confirmed' ? 'success' : ['amount_mismatch', 'partial', 'overpaid', 'within_tolerance'].includes(transaction.status) ? 'warning' : 'gray'}>{paymentTransactionLabel(transaction.status)}</Badge>,
              <span key="content" className="text-sm text-gray-600">{transaction.transferContent || '—'}</span>,
              dateTime(transaction.updatedAt ?? transaction.createdAt),
              ['pending', 'amount_mismatch', 'partial', 'overpaid', 'within_tolerance'].includes(transaction.status)
                ? <Button key="confirm" variant="outline" size="sm" onClick={() => onConfirmPaymentTransaction(transaction)}>Xác nhận tay</Button>
                : <span key="done" className="text-xs text-gray-400">Đã xử lý</span>,
            ])}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function ReportsTab({ report, filter, onFilter, onReload }: {
  report: LaundryReport | null;
  filter: { from: string; to: string };
  onFilter: (filter: { from: string; to: string }) => void;
  onReload: () => void;
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" /> Báo cáo giặt là</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <FilterBar>
            <Input type="date" value={filter.from} onChange={e => onFilter({ ...filter, from: e.target.value })} />
            <Input type="date" value={filter.to} onChange={e => onFilter({ ...filter, to: e.target.value })} />
            <Button variant="outline" onClick={onReload}><RefreshCw className="h-4 w-4" /> Xem báo cáo</Button>
          </FilterBar>
          <p className="text-xs text-gray-500">Tiền đọc từ sổ giao dịch theo ngày ghi (giờ khách sạn). Số order, VAT theo ngày tạo order.</p>
          <div className="grid gap-4 md:grid-cols-4">
            <Metric title="Tổng order" value={report?.totalOrders ?? 0} />
            <Metric title="Giá trị order" value={money(report?.orderValue ?? 0)} />
            <Metric title="Thực thu (đã trừ hoàn)" value={money(report?.totalRevenue ?? 0)} />
            <Metric title="Còn phải thu" value={money(report?.unpaidAmount ?? 0)} tone="amber" />
            <Metric title="Đã hoàn" value={money(report?.money?.refunded ?? 0)} />
            <Metric title="Điều chỉnh (bỏ thiếu)" value={money(report?.money?.adjustments ?? 0)} />
            <Metric title="Đang ghi phòng" value={money(report?.roomChargeOpen ?? 0)} />
            <Metric title="Cần hoàn (order huỷ)" value={money(report?.refundDueAmount ?? 0)} tone="amber" />
            <Metric title="VAT" value={money(report?.vatTotal ?? 0)} />
            <Metric title="Phí phục vụ" value={money(report?.serviceChargeTotal ?? 0)} />
            <Metric title="Đã bồi thường (chi ra)" value={money(report?.money?.compensationPaid ?? 0)} />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <SummaryCard title="Theo trạng thái order" data={report?.byStatus ?? {}} label={statusLabel} />
        <SummaryCard title="Theo thanh toán" data={report?.byPaymentStatus ?? {}} label={paymentLabel} />
        <SummaryCard title="Thực thu theo phương thức" data={Object.fromEntries(Object.entries(report?.money?.byMethod ?? {}).map(([key, value]) => [key, money(value)]))} label={key => METHOD_LABEL[key] ?? key} />
      </div>

      <Card>
        <CardHeader><CardTitle>Loại đồ được giặt nhiều</CardTitle></CardHeader>
        <CardContent>
          <DataTable
            empty="Chưa có dữ liệu bán hàng"
            headers={['Loại đồ', 'Số lượng', 'Số kg', 'Doanh thu']}
            rows={(report?.itemSales ?? []).map(item => [
              pickText(item.name),
              item.quantity,
              item.weightKg ? `${item.weightKg} kg` : '—',
              money(item.revenue),
            ])}
          />
        </CardContent>
      </Card>
    </div>
  );
}

type PriceForm = { itemId: string; serviceType: string; price: string; unit: 'per_item' | 'per_kg'; minWeightKg: string };

/**
 * QR khách ngoài (Q39, đợt 2d): một QR cho cả khách sạn, chỉ chứa hotel + version + chữ ký.
 * Bật/tắt khách ngoài ở Cài đặt khách sạn → Giặt là.
 */
function PublicQrCard({ hotelSlug, onToast }: { hotelSlug: string; onToast: (msg: string, type?: 'success' | 'error') => void }) {
  const [qr, setQr] = useState<{ url: string; dataUrl: string; enabled: boolean } | null>(null);

  async function show(link: { hotelId: string; v: number; sig: string; enabled: boolean }) {
    const url = new URL(LAUNDRY_BASE_URL, window.location.href);
    url.searchParams.set('hotelId', link.hotelId);
    url.searchParams.set('v', String(link.v));
    url.searchParams.set('sig', link.sig);
    const dataUrl = await QRCode.toDataURL(url.toString(), { width: 720, margin: 2, errorCorrectionLevel: 'M' });
    setQr({ url: url.toString(), dataUrl, enabled: link.enabled });
  }

  async function open() {
    try {
      const res = await laundryApi.getPublicQr(hotelSlug);
      await show(res.data);
    } catch {
      onToast('Không tạo được QR khách ngoài', 'error');
    }
  }

  async function rotate() {
    if (!confirm('Đổi QR khách ngoài? Mọi QR đã in sẽ hết hiệu lực, cần in lại.')) return;
    try {
      const res = await laundryApi.rotatePublicQr(hotelSlug);
      await show(res.data);
      onToast('Đã đổi QR. Hãy in lại QR mới.', 'success');
    } catch {
      onToast('Không đổi được QR', 'error');
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><QrCode className="h-5 w-5" /> QR khách ngoài</CardTitle>
        <p className="text-xs text-gray-500">Cho khách không ở khách sạn đặt giặt là (đặt ở quầy, sảnh). Khách phải nhập tên và số điện thoại, không ghi vào phòng. Bật/tắt ở Cài đặt khách sạn → Giặt là.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Button variant="outline" onClick={open}><QrCode className="h-4 w-4" /> Xem QR</Button>
          <Button variant="ghost" onClick={rotate}>Đổi QR</Button>
        </div>
        {qr ? (
          <div className="flex flex-wrap items-start gap-4">
            <img src={qr.dataUrl} alt="QR khách ngoài" className="h-48 w-48 rounded-xl border" />
            <div className="space-y-2 text-sm">
              {!qr.enabled ? <Badge variant="warning">Đang tắt khách ngoài: quét QR sẽ báo không nhận</Badge> : <Badge variant="success">Đang nhận khách ngoài</Badge>}
              <p className="break-all text-xs text-gray-500">{qr.url}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => { navigator.clipboard?.writeText(qr.url); onToast('Đã copy URL', 'success'); }}>Copy URL</Button>
                <Button size="sm" variant="outline" onClick={() => { const a = document.createElement('a'); a.href = qr.dataUrl; a.download = `qr-giat-la-${hotelSlug}.png`; a.click(); }}>Tải ảnh QR</Button>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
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

function Metric({ title, value, tone }: { title: string; value: string | number; tone?: 'amber' }) {
  return (
    <div className={tone === 'amber' ? 'rounded-2xl border border-amber-200 bg-amber-50 p-4' : 'rounded-2xl border bg-white p-4'}>
      <p className="text-sm text-gray-500">{title}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

function SummaryCard({ title, data, label }: { title: string; data: Record<string, number | string>; label: (value: string) => string }) {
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
