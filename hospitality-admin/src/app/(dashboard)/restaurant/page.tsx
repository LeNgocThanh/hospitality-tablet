'use client';

import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { apiKeyApi, hotelApi, restaurantApi } from '@/api/client';
import type { ApiKey, DiningSession, DiningSessionStatus, FoodCategory, FoodItem, FoodMenu, FoodMenuEntry, FoodOrder, FoodOrderPaymentMethod, FoodOrderPaymentStatus, FoodOrderStatus, Hotel, RestaurantTable } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { formatDate, parseApiDate } from '@/lib/utils';
import { BarChart3, ChefHat, ClipboardList, Copy, Download, Edit3, ExternalLink, History, Layers, Plus, Printer, QrCode, RefreshCw, Save, Table2, Trash2, Upload, Utensils, X } from 'lucide-react';

type Tab = 'items' | 'menus' | 'tables' | 'promotions' | 'orders' | 'bills' | 'kitchen' | 'bar' | 'reports';
type ComboItemForm = { itemId: string; quantity: number };
type RestaurantMedia = { type: 'image' | 'video'; url: string; title?: any; publicId?: string; resourceType?: string; originalName?: string };
type PaymentTransaction = {
  id: string;
  hotelId: string;
  targetType: string;
  targetId: string;
  reference: string;
  expectedAmount: string;
  receivedAmount?: string;
  currency: string;
  status: 'pending' | 'matched' | 'within_tolerance' | 'partial' | 'overpaid' | 'unmatched' | 'amount_mismatch' | 'manual_confirmed' | 'cancelled' | 'expired';
  source: string;
  providerTransactionId?: string;
  transferContent?: string;
  note?: string;
  needsReview?: boolean;
  reviewReason?: string;
  reviewResolution?: string;
  reviewNote?: string;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
};
type ModifierOptionForm = {
  value: string;
  labelVi: string;
  labelEn: string;
  priceDelta: string;
  default?: boolean;
};
type ModifierGroupForm = {
  key: string;
  labelVi: string;
  labelEn: string;
  type: 'single' | 'multi';
  /** Khách bắt buộc chọn (backend trả `OPTION_REQUIRED` nếu thiếu và không có giá trị mặc định). */
  required: boolean;
  options: ModifierOptionForm[];
};
type OrderItemRow = NonNullable<FoodOrder['items']>[number];
type ItemForm = {
  sku: string;
  type: 'item' | 'combo';
  nameVi: string;
  nameEn: string;
  categoryId: string;
  price: string;
  media: RestaurantMedia[];
  tags: string;
  station: string;
  sizes: ModifierOptionForm[];
  toppings: ModifierOptionForm[];
  optionGroups: ModifierGroupForm[];
  optionsJson: string;
  comboItems: ComboItemForm[];
  recommendItemIds: string[];
  enabled: boolean;
  available: boolean;
};

const ORDER_STATUSES: FoodOrderStatus[] = ['submitted', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'];
const FINAL_ORDER_STATUSES: FoodOrderStatus[] = ['completed', 'cancelled'];
/** Giống `canTransitionOrderStatus` ở backend: chỉ đi tiến, huỷ được từ mọi trạng thái chưa kết thúc. */
const ORDER_STATUS_SEQUENCE: FoodOrderStatus[] = ['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served', 'completed'];
function orderStatusOptions(current: FoodOrderStatus): FoodOrderStatus[] {
  if (FINAL_ORDER_STATUSES.includes(current)) return [current];
  const index = ORDER_STATUS_SEQUENCE.indexOf(current);
  return [current, ...ORDER_STATUS_SEQUENCE.slice(index + 1), 'cancelled'];
}
const TRANSACTION_STATUS_LABEL: Record<string, string> = {
  pending: 'Chờ tiền về',
  matched: 'Đủ tiền',
  within_tolerance: 'Lệch nhỏ (trong ngưỡng)',
  partial: 'Chuyển thiếu',
  overpaid: 'Chuyển thừa',
  unmatched: 'Không tìm thấy bill',
  amount_mismatch: 'Lệch tiền (cũ)',
  manual_confirmed: 'Xác nhận tay',
};
const REVIEW_RESOLUTIONS: Array<{ value: 'accepted' | 'refunded_outside' | 'kept_as_tip' | 'other'; label: string }> = [
  { value: 'accepted', label: 'Chấp nhận (không cần xử lý thêm)' },
  { value: 'refunded_outside', label: 'Đã hoàn tiền cho khách ngoài hệ thống' },
  { value: 'kept_as_tip', label: 'Giữ làm tiền tip' },
  { value: 'other', label: 'Khác (ghi rõ)' },
];
const PAYMENT_KIND_LABEL: Record<string, string> = { payment: 'Thu', refund: 'Hoàn', adjustment: 'Điều chỉnh' };
const PAYMENT_STATUSES: FoodOrderPaymentStatus[] = ['unpaid', 'partially_paid', 'paid', 'refunded', 'voided'];
const PAYMENT_METHODS: FoodOrderPaymentMethod[] = ['cash', 'bank_transfer', 'card', 'qr', 'room_charge', 'other'];
const STATUS_LABEL: Record<FoodOrderStatus, string> = {
  draft: 'Chờ xác nhận',
  submitted: 'Mới gửi',
  accepted: 'Đã nhận',
  preparing: 'Đang chuẩn bị',
  ready: 'Sẵn sàng',
  served: 'Đã phục vụ',
  completed: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};
const PAYMENT_STATUS_LABEL: Record<FoodOrderPaymentStatus, string> = {
  unpaid: 'Chưa thanh toán',
  partially_paid: 'Thanh toán một phần',
  paid: 'Đã thanh toán',
  refunded: 'Đã hoàn tiền',
  voided: 'Huỷ thanh toán',
};
const PAYMENT_METHOD_LABEL: Record<FoodOrderPaymentMethod, string> = {
  cash: 'Tiền mặt',
  bank_transfer: 'Chuyển khoản',
  card: 'Thẻ',
  qr: 'QR',
  room_charge: 'Ghi nợ phòng',
  other: 'Khác',
};
const ACTIVE_ORDER_STATUSES: FoodOrderStatus[] = ['draft', 'submitted', 'accepted', 'preparing', 'ready', 'served'];
const STATION_QUICK_NEXT: Partial<Record<FoodOrderStatus, FoodOrderStatus>> = {
  submitted: 'accepted',
  accepted: 'preparing',
  preparing: 'ready',
  ready: 'served',
};
const ORDER_WAIT_THRESHOLDS_MIN: Partial<Record<FoodOrderStatus, number>> = {
  submitted: 5,
  accepted: 5,
  preparing: 15,
  ready: 10,
};
const DINING_SESSION_STATUSES: DiningSessionStatus[] = ['open', 'payment_pending', 'paid', 'completed', 'cancelled'];
const DINING_SESSION_LABEL: Record<DiningSessionStatus, string> = {
  open: 'Đang mở',
  payment_pending: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  completed: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};

const emptyCategoryForm = { key: '', nameVi: '', nameEn: '', priority: 0, enabled: true };
const emptyModifierOption = (): ModifierOptionForm => ({ value: '', labelVi: '', labelEn: '', priceDelta: '', default: false });
const emptyModifierGroup = (): ModifierGroupForm => ({ key: '', labelVi: '', labelEn: '', type: 'single', required: false, options: [] });
const emptyItemForm: ItemForm = { sku: '', type: 'item', nameVi: '', nameEn: '', categoryId: '', price: '', media: [], tags: '', station: '', sizes: [], toppings: [], optionGroups: [], optionsJson: '', comboItems: [], recommendItemIds: [], enabled: true, available: true };
const emptyMenuForm = { key: '', nameVi: '', nameEn: '', serviceWindow: '', days: [] as string[], windowFrom: '', windowTo: '', isDefault: false, enabled: true };
const emptyTableForm = { tableCode: '', label: '', area: '', seats: '', status: 'active' };
const emptyPromotionForm = {
  code: '',
  nameVi: '',
  nameEn: '',
  media: [] as RestaurantMedia[],
  enabled: true,
  autoApply: true,
  discountType: 'percent',
  applyMode: 'order',
  discountValue: '',
  maxDiscount: '',
  minSubtotal: '',
  stackable: false,
  stackGroup: '',
  quantityLimit: '',
  usageLimit: '',
  budgetLimit: '',
  maxTotalDiscount: '',
  scopeMenuIds: [] as string[],
  scopeItemIds: [] as string[],
  scopeComboIds: [] as string[],
  scopeCategoryIds: [] as string[],
  scopeTags: '',
  scopeSources: [] as string[],
  startsAt: '',
  endsAt: '',
  days: [] as string[],
  timeFrom: '',
  timeTo: '',
  priority: '100',
};
const PROMOTION_APPLY_MODE_LABEL: Record<string, string> = {
  order: 'Toàn bill',
  matching_items: 'Món/menu khớp phạm vi',
  first_n_items: 'N sản phẩm đầu tiên',
};
const PROMOTION_SOURCE_OPTIONS = [
  { value: 'table', label: 'QR bàn' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'online', label: 'Online' },
  { value: 'voicebot', label: 'Voicebot' },
  { value: 'staff', label: 'Nhân viên' },
];
const FOOD_ORDER_BASE_URL = process.env.NEXT_PUBLIC_FOOD_ORDER_URL || 'http://localhost:5175';
const MENU_DAYS = [
  { key: 'mon', label: 'T2' },
  { key: 'tue', label: 'T3' },
  { key: 'wed', label: 'T4' },
  { key: 'thu', label: 'T5' },
  { key: 'fri', label: 'T6' },
  { key: 'sat', label: 'T7' },
  { key: 'sun', label: 'CN' },
];

function pickText(value: any, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function parseTags(value: string) {
  return value.split(/[,;\n]/g).map(item => item.trim()).filter(Boolean);
}

function selectValues(options: HTMLCollectionOf<HTMLOptionElement>) {
  return Array.from(options).filter(option => option.selected).map(option => option.value);
}

function optionalLimit(value: string) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function money(value: string | number | undefined, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

function normalizeItemMedia(item: FoodItem): RestaurantMedia[] {
  return Array.isArray(item.media) ? item.media.filter(media => media?.url && (media.type === 'image' || media.type === 'video')) : [];
}

function prettyJson(value: any) {
  if (!value || (typeof value === 'object' && !Object.keys(value).length)) return '';
  return JSON.stringify(value, null, 2);
}

function optionToForm(option: any): ModifierOptionForm {
  return {
    value: String(option?.value ?? ''),
    labelVi: pickText(option?.label, 'vi'),
    labelEn: pickText(option?.label, 'en'),
    priceDelta: option?.priceDelta !== undefined && option?.priceDelta !== null ? String(option.priceDelta) : '',
    default: !!option?.default,
  };
}

function optionsToItemForm(options: Record<string, any> | undefined) {
  return {
    sizes: Array.isArray(options?.sizes) ? options.sizes.map(optionToForm) : [],
    toppings: Array.isArray(options?.toppings) ? options.toppings.map(optionToForm) : [],
    optionGroups: Array.isArray(options?.groups)
      ? options.groups.map((group: any) => ({
        key: group?.key ?? '',
        labelVi: pickText(group?.label, 'vi'),
        labelEn: pickText(group?.label, 'en'),
        type: (group?.type === 'multi' ? 'multi' : 'single') as ModifierGroupForm['type'],
        required: !!group?.required,
        options: Array.isArray(group?.options) ? group.options.map(optionToForm) : [],
      }))
      : [],
    advancedJson: prettyJson(Object.fromEntries(Object.entries(options ?? {}).filter(([key]) => !['sizes', 'toppings', 'groups'].includes(key)))),
  };
}

function formOptionsToPayload(form: ItemForm) {
  const build = (rows: ModifierOptionForm[]) => rows
    .filter(row => row.value.trim() || row.labelVi.trim() || row.labelEn.trim())
    .map(row => ({
      value: row.value.trim() || row.labelEn.trim().toLowerCase().replace(/\s+/g, '_') || row.labelVi.trim().toLowerCase().replace(/\s+/g, '_'),
      label: { vi: row.labelVi.trim(), en: row.labelEn.trim() },
      priceDelta: Number(row.priceDelta || 0),
      default: !!row.default,
    }));

  let advanced: Record<string, any> = {};
  if (form.optionsJson.trim()) advanced = JSON.parse(form.optionsJson);
  const sizes = build(form.sizes);
  const toppings = build(form.toppings);
  const groups = form.optionGroups
    .filter(group => group.key.trim() || group.labelVi.trim() || group.labelEn.trim() || group.options.length)
    .map(group => ({
      key: group.key.trim() || group.labelEn.trim().toLowerCase().replace(/\s+/g, '_') || group.labelVi.trim().toLowerCase().replace(/\s+/g, '_'),
      label: { vi: group.labelVi.trim(), en: group.labelEn.trim() },
      type: group.type,
      ...(group.required ? { required: true } : {}),
      options: build(group.options),
    }))
    .filter(group => group.key && group.options.length);
  return {
    ...advanced,
    ...(sizes.length ? { sizes } : {}),
    ...(toppings.length ? { toppings } : {}),
    ...(groups.length ? { groups } : {}),
  };
}

function orderItemName(item: OrderItemRow) {
  return pickText(item.itemSnapshot?.name) || item.itemSnapshot?.sku || item.itemId;
}

function orderItemStation(item: OrderItemRow) {
  return item.itemSnapshot?.station === 'bar' ? 'Bar' : 'Bếp';
}

function orderItemOptionsText(item: OrderItemRow) {
  const applied = item.itemSnapshot?.appliedOptions;
  if (Array.isArray(applied) && applied.length) {
    return applied.map(option => pickText(option.label) || option.value).filter(Boolean).join(', ');
  }
  const rawOptions = item.options ?? {};
  return Object.entries(rawOptions)
    .flatMap(([key, value]) => Array.isArray(value) ? value.map(item => `${key}: ${item}`) : value ? [`${key}: ${value}`] : [])
    .join(', ');
}

function timelineStatusLabel(value: string) {
  const clean = value?.replace(/^payment:/, '') ?? '';
  return (STATUS_LABEL as Record<string, string>)[clean]
    ?? (PAYMENT_STATUS_LABEL as Record<string, string>)[clean]
    ?? clean
    ?? '—';
}

function minutesSince(value?: string | Date) {
  if (!value) return 0;
  const date = parseApiDate(value);
  if (!date) return 0;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
}

function orderWaitInfo(order: FoodOrder) {
  const minutes = minutesSince(order.updatedAt || order.createdAt);
  const threshold = ORDER_WAIT_THRESHOLDS_MIN[order.status] ?? Infinity;
  return {
    minutes,
    overdue: minutes >= threshold,
    warning: minutes >= Math.max(3, threshold - 3),
    threshold,
  };
}

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  }[character] ?? character));
}

export default function RestaurantPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [tab, setTab] = useState<Tab>('items');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState<'image' | 'video' | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [categories, setCategories] = useState<FoodCategory[]>([]);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [menus, setMenus] = useState<FoodMenu[]>([]);
  const [selectedMenuId, setSelectedMenuId] = useState('');
  const [menuEntries, setMenuEntries] = useState<FoodMenuEntry[]>([]);
  const [menuEntriesByMenu, setMenuEntriesByMenu] = useState<Record<string, FoodMenuEntry[]>>({});
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [promotions, setPromotions] = useState<any[]>([]);
  const [orders, setOrders] = useState<FoodOrder[]>([]);
  const [diningSessions, setDiningSessions] = useState<DiningSession[]>([]);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [report, setReport] = useState<{
    totalOrders: number;
    totalRevenue: number;
    byStatus: Record<string, number>;
    payments?: { collected: number; refunded: number; adjustments: number; net: number; byMethod: Record<string, number> };
    billing?: { billCount: number; foodNet: number; discountTotal: number; serviceChargeTotal: number; vatTotal: number; vatAddedTotal: number; roundingTotal: number; billedTotal: number };
    itemSales?: Array<{ itemId: string; name: string | Record<string, string>; sku?: string; quantity: number; revenue: number; orderCount: number }>;
  } | null>(null);

  const [categoryForm, setCategoryForm] = useState(emptyCategoryForm);
  const [itemForm, setItemForm] = useState(emptyItemForm);
  const [menuForm, setMenuForm] = useState(emptyMenuForm);
  const [tableForm, setTableForm] = useState(emptyTableForm);
  const [promotionForm, setPromotionForm] = useState(emptyPromotionForm);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [editingPromotionId, setEditingPromotionId] = useState<string | null>(null);
  const [qrModal, setQrModal] = useState<{ table: RestaurantTable; url: string; dataUrl: string } | null>(null);
  const [billOrder, setBillOrder] = useState<FoodOrder | null>(null);
  const [billInvoiceSession, setBillInvoiceSession] = useState<DiningSession | null>(null);
  const [timelineOrder, setTimelineOrder] = useState<FoodOrder | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [billSession, setBillSession] = useState<DiningSession | null>(null);
  const [billSessionLoading, setBillSessionLoading] = useState(false);
  const [billPaymentModal, setBillPaymentModal] = useState<DiningSession | null>(null);
  const [billPaymentForm, setBillPaymentForm] = useState<{ amount: string; method: FoodOrderPaymentMethod; reference: string; note: string }>({
    amount: '',
    method: 'cash',
    reference: '',
    note: '',
  });
  const [paymentModal, setPaymentModal] = useState<{ order: FoodOrder; paymentStatus: FoodOrderPaymentStatus } | null>(null);
  const [paymentForm, setPaymentForm] = useState<{ method: FoodOrderPaymentMethod; reference: string; paymentNote: string; note: string }>({
    method: 'cash',
    reference: '',
    paymentNote: '',
    note: '',
  });
  const [orderFilter, setOrderFilter] = useState<{ status: string; from: string; to: string; station: string }>({ status: '', from: '', to: '', station: '' });
  const [billFilter, setBillFilter] = useState<{ status: string; from: string; to: string }>({ status: '', from: '', to: '' });

  const categoryById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);
  const regularItems = useMemo(() => items.filter(item => item.type !== 'combo' && item.id !== editingItemId), [items, editingItemId]);
  const selectedHotel = useMemo(() => hotels.find(hotel => hotel.slug === hotelSlug), [hotels, hotelSlug]);
  const visibleOrders = useMemo(() => (
    ['kitchen', 'bar'].includes(tab)
      ? orders.filter(order => ACTIVE_ORDER_STATUSES.includes(order.status))
      : orders
  ), [orders, tab]);
  const groupedVisibleOrders = useMemo(() => {
    const usedBillIds = new Set<string>();
    const grouped: Array<{ order: FoodOrder; billGroupStart: boolean; billGroupSize: number; billGroupIndex: number }> = [];

    visibleOrders.forEach(order => {
      const billId = order.diningSessionId;
      if (!billId) {
        grouped.push({ order, billGroupStart: false, billGroupSize: 1, billGroupIndex: 0 });
        return;
      }
      if (usedBillIds.has(billId)) return;

      const billOrders = visibleOrders.filter(item => item.diningSessionId === billId);
      usedBillIds.add(billId);
      billOrders.forEach((billOrder, index) => {
        grouped.push({
          order: billOrder,
          billGroupStart: index === 0,
          billGroupSize: billOrders.length,
          billGroupIndex: index,
        });
      });
    });

    return grouped;
  }, [visibleOrders]);

  function comboChild(itemId: string) {
    return items.find(item => item.id === itemId);
  }

  function comboOriginalTotal(comboItems = itemForm.comboItems) {
    return comboItems.reduce((sum, combo) => {
      const child = comboChild(combo.itemId);
      return sum + Number(child?.price ?? 0) * Math.max(1, Number(combo.quantity ?? 1));
    }, 0);
  }

  function comboSummary(comboItems?: FoodItem['comboItems']) {
    const rows = (comboItems ?? []).map(combo => {
      const child = comboChild(combo.itemId);
      return child ? `${pickText(child.name)} x${combo.quantity || 1}` : '';
    }).filter(Boolean);
    return rows.join(', ');
  }

  function unavailableComboChildren(item: FoodItem) {
    if (item.type !== 'combo') return [];
    return (item.comboItems ?? [])
      .map(combo => comboChild(combo.itemId))
      .filter((child): child is FoodItem => Boolean(child && child.enabled && !child.available));
  }

  /**
   * QR bàn (Q25/T2): không chứa API key, chỉ hotel + bàn + version + chữ ký do backend cấp.
   * Food-order đổi QR này lấy token đặt món tại bàn.
   */
  function buildTableOrderUrl(link: { hotelId: string; tableCode: string; v: number; sig: string }) {
    const base = FOOD_ORDER_BASE_URL || (typeof window !== 'undefined' ? window.location.origin : '');
    const url = new URL(base, typeof window !== 'undefined' ? window.location.href : undefined);
    url.searchParams.set('hotelId', link.hotelId);
    url.searchParams.set('tableCode', link.tableCode);
    url.searchParams.set('v', String(link.v));
    url.searchParams.set('sig', link.sig);
    return url.toString();
  }

  async function rotateTableQr(table: RestaurantTable) {
    if (!window.confirm(`Đổi QR bàn ${table.tableCode}? Mọi QR đã in của bàn này sẽ hết hiệu lực, cần in lại.`)) return;
    try {
      const res = await restaurantApi.rotateTableQr(hotelSlug, table.id);
      const url = buildTableOrderUrl(res.data);
      const dataUrl = await QRCode.toDataURL(url, { width: 720, margin: 2, errorCorrectionLevel: 'M' });
      setQrModal({ table, url, dataUrl });
      setToast({ msg: 'Đã đổi QR. Hãy in lại QR mới cho bàn.', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không đổi được QR', type: 'error' });
    }
  }

  async function openTable(table: RestaurantTable) {
    try {
      const res = await restaurantApi.openTable(hotelSlug, table.id);
      await loadRestaurantData({ silent: true });
      setToast({ msg: `Đã mở bàn ${table.tableCode} (bill ${res.data?.sessionCode ?? ''})`, type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không mở được bàn', type: 'error' });
    }
  }

  async function openTableQr(table: RestaurantTable) {
    try {
      const link = await restaurantApi.getTableQrLink(hotelSlug, table.id);
      const url = buildTableOrderUrl(link.data);
      const dataUrl = await QRCode.toDataURL(url, { width: 720, margin: 2, errorCorrectionLevel: 'M' });
      setQrModal({ table, url, dataUrl });
    } catch {
      setToast({ msg: 'Không tạo được mã QR cho bàn', type: 'error' });
    }
  }

  async function copyText(value: string) {
    await navigator.clipboard?.writeText(value);
    setToast({ msg: 'Đã copy URL đặt món', type: 'success' });
  }

  function downloadQr() {
    if (!qrModal) return;
    const link = document.createElement('a');
    link.href = qrModal.dataUrl;
    link.download = `qr-${qrModal.table.tableCode}.png`;
    link.click();
  }

  function printBill(order: FoodOrder) {
    const printWindow = window.open('', '_blank', 'width=360,height=720');
    if (!printWindow) {
      setToast({ msg: 'Trình duyệt đang chặn cửa sổ in hóa đơn', type: 'error' });
      return;
    }

    const itemRows = (order.items ?? []).map(item => {
      const optionsText = orderItemOptionsText(item);
      const note = item.note?.trim();
      return `
        <tr>
          <td>
            <strong>${escapeHtml(orderItemName(item))}</strong>
            ${optionsText ? `<div class="muted">Tuỳ chọn: ${escapeHtml(optionsText)}</div>` : ''}
            ${note ? `<div class="muted">Ghi chú: ${escapeHtml(note)}</div>` : ''}
          </td>
          <td class="center">${escapeHtml(item.quantity)}</td>
          <td class="right">${escapeHtml(money(item.unitPrice, order.currency))}</td>
          <td class="right">${escapeHtml(money(item.lineTotal, order.currency))}</td>
        </tr>
      `;
    }).join('');

    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Hóa đơn ${escapeHtml(order.orderCode)}</title>
          <style>
            @page { size: 80mm auto; margin: 4mm; }
            body { font-family: Arial, sans-serif; color: #111827; margin: 0; font-size: 11px; }
            .bill { width: 72mm; margin: 0 auto; }
            .center { text-align: center; }
            .right { text-align: right; }
            .muted { color: #6b7280; font-size: 10px; margin-top: 2px; }
            h1 { font-size: 14px; margin: 0 0 4px; }
            h2 { font-size: 13px; margin: 12px 0 8px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th, td { border-bottom: 1px dashed #d1d5db; padding: 5px 2px; vertical-align: top; font-size: 10px; }
            th { color: #4b5563; font-weight: 700; text-align: left; }
            .meta { display: grid; gap: 3px; margin-top: 10px; font-size: 10px; }
            .total { margin-left: auto; width: 100%; margin-top: 10px; font-size: 11px; }
            .total-row { display: flex; justify-content: space-between; padding: 3px 0; }
            .grand { border-top: 1px solid #111827; margin-top: 4px; padding-top: 6px; font-weight: 800; font-size: 13px; }
            .footer { margin-top: 16px; text-align: center; color: #6b7280; font-size: 10px; }
            @media print { body { margin: 0; } }
          </style>
        </head>
        <body>
          <div class="bill">
            <div class="center">
              <h1>${escapeHtml(selectedHotel?.name || hotelSlug)}</h1>
              ${selectedHotel?.address ? `<div class="muted">${escapeHtml(selectedHotel.address)}</div>` : ''}
              ${selectedHotel?.phone ? `<div class="muted">Tel: ${escapeHtml(selectedHotel.phone)}</div>` : ''}
              <h2>HÓA ĐƠN ĐẶT MÓN</h2>
            </div>
            <div class="meta">
              <div><strong>Mã order:</strong> ${escapeHtml(order.orderCode)}</div>
              <div><strong>Thời gian:</strong> ${escapeHtml(formatDate(order.createdAt))}</div>
              <div><strong>Nguồn:</strong> ${escapeHtml(order.source)}</div>
              <div><strong>Trạng thái:</strong> ${escapeHtml(STATUS_LABEL[order.status] ?? order.status)}</div>
              <div><strong>Thanh toán:</strong> ${escapeHtml(PAYMENT_STATUS_LABEL[order.paymentStatus ?? 'unpaid'] ?? order.paymentStatus ?? 'unpaid')}</div>
              <div><strong>Phương thức:</strong> ${escapeHtml(order.paymentMethod ? PAYMENT_METHOD_LABEL[order.paymentMethod] : '—')}</div>
              ${order.paymentReference ? `<div><strong>Mã GD:</strong> ${escapeHtml(order.paymentReference)}</div>` : ''}
              <div><strong>Bàn/Phòng:</strong> ${escapeHtml(order.tableCode || order.roomNumber || 'Online')}</div>
              <div><strong>Khách:</strong> ${escapeHtml(order.guestName || order.guestPhone || '—')}</div>
            </div>
            ${order.paymentNote?.trim() ? `<p><strong>Ghi chú thanh toán:</strong> ${escapeHtml(order.paymentNote.trim())}</p>` : ''}
            ${order.note?.trim() ? `<p><strong>Ghi chú:</strong> ${escapeHtml(order.note.trim())}</p>` : ''}
            <table>
              <thead>
                <tr><th>Món</th><th class="center">SL</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th></tr>
              </thead>
              <tbody>${itemRows || '<tr><td colspan="4" class="center muted">Chưa có chi tiết món</td></tr>'}</tbody>
            </table>
            <div class="total">
              <div class="total-row"><span>Tạm tính</span><strong>${escapeHtml(money(order.subtotal, order.currency))}</strong></div>
              <div class="total-row"><span>Giảm giá</span><strong>${escapeHtml(money(order.discountTotal, order.currency))}</strong></div>
              <div class="total-row grand"><span>Tổng cộng</span><span>${escapeHtml(money(order.total, order.currency))}</span></div>
            </div>
            <div class="footer">Cảm ơn quý khách. Chúc quý khách ngon miệng!</div>
          </div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  }

  function printDiningBill(session: DiningSession) {
    const printWindow = window.open('', '_blank', 'width=360,height=720');
    if (!printWindow) {
      setToast({ msg: 'Trình duyệt đang chặn cửa sổ in hóa đơn', type: 'error' });
      return;
    }

    const itemRows = (session.orders ?? []).flatMap(order =>
      (order.items ?? []).map(item => {
        const optionsText = orderItemOptionsText(item);
        const note = item.note?.trim();
        return `
          <tr>
            <td>
              <strong>${escapeHtml(orderItemName(item))}</strong>
              <div class="muted">${escapeHtml(order.orderCode)}</div>
              ${optionsText ? `<div class="muted">Tuỳ chọn: ${escapeHtml(optionsText)}</div>` : ''}
              ${note ? `<div class="muted">Ghi chú: ${escapeHtml(note)}</div>` : ''}
            </td>
            <td class="center">${escapeHtml(item.quantity)}</td>
            <td class="right">${escapeHtml(money(item.unitPrice, session.currency))}</td>
            <td class="right">${escapeHtml(money(item.lineTotal, session.currency))}</td>
          </tr>
        `;
      }),
    ).join('');

    const orderCodes = (session.orders ?? []).map(order => order.orderCode).join(', ');
    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Hóa đơn ${escapeHtml(session.sessionCode)}</title>
          <style>
            @page { size: 80mm auto; margin: 4mm; }
            body { font-family: Arial, sans-serif; color: #111827; margin: 0; font-size: 11px; }
            .bill { width: 72mm; margin: 0 auto; }
            .center { text-align: center; }
            .right { text-align: right; }
            .muted { color: #6b7280; font-size: 10px; margin-top: 2px; }
            h1 { font-size: 14px; margin: 0 0 4px; }
            h2 { font-size: 13px; margin: 12px 0 8px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th, td { border-bottom: 1px dashed #d1d5db; padding: 5px 2px; vertical-align: top; font-size: 10px; }
            th { color: #4b5563; font-weight: 700; text-align: left; }
            .meta { display: grid; gap: 3px; margin-top: 10px; font-size: 10px; }
            .total { margin-left: auto; width: 100%; margin-top: 10px; font-size: 11px; }
            .total-row { display: flex; justify-content: space-between; padding: 3px 0; }
            .grand { border-top: 1px solid #111827; margin-top: 4px; padding-top: 6px; font-weight: 800; font-size: 13px; }
            .footer { margin-top: 16px; text-align: center; color: #6b7280; font-size: 10px; }
            @media print { body { margin: 0; } }
          </style>
        </head>
        <body>
          <div class="bill">
            <div class="center">
              <h1>${escapeHtml(selectedHotel?.name || hotelSlug)}</h1>
              ${selectedHotel?.address ? `<div class="muted">${escapeHtml(selectedHotel.address)}</div>` : ''}
              ${selectedHotel?.phone ? `<div class="muted">Tel: ${escapeHtml(selectedHotel.phone)}</div>` : ''}
              <h2>HÓA ĐƠN BILL</h2>
            </div>
            <div class="meta">
              <div><strong>Mã bill:</strong> ${escapeHtml(session.sessionCode)}</div>
              <div><strong>Order:</strong> ${escapeHtml(orderCodes || '—')}</div>
              <div><strong>Thời gian:</strong> ${escapeHtml(formatDate(session.createdAt))}</div>
              <div><strong>Nguồn:</strong> ${escapeHtml(session.source)}</div>
              <div><strong>Trạng thái:</strong> ${escapeHtml(DINING_SESSION_LABEL[session.status] ?? session.status)}</div>
              <div><strong>Thanh toán:</strong> ${escapeHtml(PAYMENT_STATUS_LABEL[session.paymentStatus] ?? session.paymentStatus)}</div>
              <div><strong>Bàn/Phòng:</strong> ${escapeHtml(session.tableCode || session.roomNumber || 'Online')}</div>
              <div><strong>Khách:</strong> ${escapeHtml(session.guestName || session.guestPhone || '—')}</div>
            </div>
            <table>
              <thead>
                <tr><th>Món</th><th class="center">SL</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th></tr>
              </thead>
              <tbody>${itemRows || '<tr><td colspan="4" class="center muted">Chưa có chi tiết món</td></tr>'}</tbody>
            </table>
            <div class="total">
              <div class="total-row"><span>Tạm tính</span><strong>${escapeHtml(money(session.subtotal, session.currency))}</strong></div>
              <div class="total-row"><span>Giảm giá</span><strong>${escapeHtml(money(session.discountTotal, session.currency))}</strong></div>
              ${Number(session.serviceChargeTotal ?? 0) > 0 ? `<div class="total-row"><span>Phí phục vụ (${escapeHtml(String(session.billingSnapshot?.serviceChargePercent ?? 0))}%)</span><strong>${escapeHtml(money(session.serviceChargeTotal ?? 0, session.currency))}</strong></div>` : ''}
              ${Number(session.vatTotal ?? 0) > 0 ? `<div class="total-row"><span>VAT (${escapeHtml(String(session.billingSnapshot?.vatPercent ?? 0))}%)${session.billingSnapshot?.pricesIncludeVat ? ' – đã gồm trong giá' : ''}</span><strong>${escapeHtml(money(session.vatTotal ?? 0, session.currency))}</strong></div>` : ''}
              ${Number(session.roundingTotal ?? 0) !== 0 ? `<div class="total-row"><span>Làm tròn</span><strong>${escapeHtml(money(session.roundingTotal ?? 0, session.currency))}</strong></div>` : ''}
              <div class="total-row"><span>Đã thanh toán</span><strong>${escapeHtml(money(session.paidTotal, session.currency))}</strong></div>
              <div class="total-row grand"><span>Tổng cộng</span><span>${escapeHtml(money(session.total, session.currency))}</span></div>
            </div>
            <div class="footer">Cảm ơn quý khách. Chúc quý khách ngon miệng!</div>
          </div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  }

  useEffect(() => {
    loadHotels();
  }, []);

  useEffect(() => {
    if (hotelSlug) loadRestaurantData();
  }, [hotelSlug]);

  useEffect(() => {
    if (hotelSlug && selectedMenuId) loadMenuEntries(selectedMenuId);
  }, [hotelSlug, selectedMenuId]);

  useEffect(() => {
    if (hotelSlug && ['orders', 'bills', 'kitchen', 'bar'].includes(tab)) loadRestaurantData();
  }, [tab]);

  useEffect(() => {
    if (!hotelSlug || !['kitchen', 'bar'].includes(tab)) return;
    const timer = window.setInterval(() => loadRestaurantData({ silent: true }), 15000);
    return () => window.clearInterval(timer);
  }, [hotelSlug, tab, orderFilter.status, orderFilter.from, orderFilter.to]);

  async function loadHotels() {
    setLoading(true);
    try {
      const res = await hotelApi.list();
      const nextHotels = Array.isArray(res.data) ? res.data : [];
      setHotels(nextHotels);
      setHotelSlug(current => current || nextHotels[0]?.slug || '');
    } catch {
      setToast({ msg: 'Không tải được danh sách khách sạn', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadRestaurantData(options: { silent?: boolean } = {}) {
    if (!hotelSlug) return;
    if (!options.silent) setLoading(true);
    try {
      const [categoriesRes, itemsRes, menusRes, tablesRes, promotionRes, ordersRes, diningSessionsRes, paymentTransactionsRes, reportRes, apiKeysRes] = await Promise.all([
        restaurantApi.listCategories(hotelSlug),
        restaurantApi.listItems(hotelSlug),
        restaurantApi.listMenus(hotelSlug),
        restaurantApi.listTables(hotelSlug),
        restaurantApi.listPromotions(hotelSlug),
        restaurantApi.listOrders(hotelSlug, {
          status: orderFilter.status || undefined,
          from: orderFilter.from || undefined,
          to: orderFilter.to || undefined,
          station: tab === 'kitchen' ? 'kitchen' : tab === 'bar' ? 'bar' : orderFilter.station || undefined,
        }),
        restaurantApi.listDiningSessions(hotelSlug, {
          status: billFilter.status || undefined,
          from: billFilter.from || undefined,
          to: billFilter.to || undefined,
        }),
        restaurantApi.listPaymentTransactions(hotelSlug, { limit: 100 }).catch(() => ({ data: [] })),
        restaurantApi.reportSummary(hotelSlug, { from: orderFilter.from || undefined, to: orderFilter.to || undefined }),
        apiKeyApi.list(hotelSlug).catch(() => ({ data: [] })),
      ]);
      const nextMenus = Array.isArray(menusRes.data) ? menusRes.data : [];
      setCategories(Array.isArray(categoriesRes.data) ? categoriesRes.data : []);
      setItems(Array.isArray(itemsRes.data) ? itemsRes.data : []);
      setMenus(nextMenus);
      setTables(Array.isArray(tablesRes.data) ? tablesRes.data : []);
      setPromotions(Array.isArray(promotionRes.data) ? promotionRes.data : []);
      setOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
      setDiningSessions(Array.isArray(diningSessionsRes.data) ? diningSessionsRes.data : []);
      setPaymentTransactions(Array.isArray(paymentTransactionsRes.data) ? paymentTransactionsRes.data : []);
      setApiKeys(Array.isArray(apiKeysRes.data) ? apiKeysRes.data : []);
      setReport(reportRes.data ?? null);
      const nextSelectedMenu = selectedMenuId && nextMenus.some(menu => menu.id === selectedMenuId) ? selectedMenuId : nextMenus[0]?.id || '';
      setSelectedMenuId(nextSelectedMenu);

      const entriesPairs = await Promise.all(nextMenus.map(async menu => {
        const res = await restaurantApi.listMenuEntries(hotelSlug, menu.id).catch(() => ({ data: [] }));
        return [menu.id, Array.isArray(res.data) ? res.data : []] as const;
      }));
      setMenuEntriesByMenu(Object.fromEntries(entriesPairs));
      if (nextSelectedMenu) setMenuEntries(entriesPairs.find(([menuId]) => menuId === nextSelectedMenu)?.[1] ?? []);
    } catch {
      setToast({ msg: 'Không tải được dữ liệu nhà hàng', type: 'error' });
    } finally {
      if (!options.silent) setLoading(false);
    }
  }

  async function loadMenuEntries(menuId: string) {
    const cached = menuEntriesByMenu[menuId];
    if (cached) return setMenuEntries(cached);
    try {
      const res = await restaurantApi.listMenuEntries(hotelSlug, menuId);
      setMenuEntries(Array.isArray(res.data) ? res.data : []);
    } catch {
      setMenuEntries([]);
    }
  }

  function resetCategoryForm() {
    setEditingCategoryId(null);
    setCategoryForm(emptyCategoryForm);
  }

  function resetItemForm() {
    setEditingItemId(null);
    setItemForm(emptyItemForm);
  }

  async function uploadItemMedia(files: FileList | null, type: 'image' | 'video') {
    if (!files?.length || !hotelSlug) return;
    setUploadingMedia(type);
    try {
      const rows = await Promise.all(Array.from(files).map(file => restaurantApi.uploadMedia(hotelSlug, file, type).then(res => res.data)));
      setItemForm(form => ({
        ...form,
        media: [
          ...form.media,
          ...rows.map(row => ({
            type,
            url: row.url,
            publicId: row.publicId,
            resourceType: row.resourceType,
            originalName: row.originalName,
          })),
        ],
      }));
      setToast({ msg: `Đã upload ${rows.length} ${type === 'image' ? 'ảnh' : 'video'}`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Upload media lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setUploadingMedia(null);
    }
  }

  async function removeItemMedia(index: number) {
    const media = itemForm.media[index];
    if (!media) return;
    try {
      if (hotelSlug && media.publicId) {
        await restaurantApi.deleteMedia(hotelSlug, { publicId: media.publicId, resourceType: media.resourceType as any });
      }
      setItemForm(form => ({ ...form, media: form.media.filter((_, mediaIndex) => mediaIndex !== index) }));
    } catch (err: any) {
      setToast({ msg: `Xóa media lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  async function uploadPromotionMedia(files: FileList | null) {
    if (!files?.length || !hotelSlug) return;
    setUploadingMedia('image');
    try {
      const rows = await Promise.all(Array.from(files).map(file => restaurantApi.uploadMedia(hotelSlug, file, 'image').then(res => res.data)));
      setPromotionForm(form => ({
        ...form,
        media: [
          ...form.media,
          ...rows.map(row => ({
            type: 'image' as const,
            url: row.url,
            publicId: row.publicId,
            resourceType: row.resourceType,
            originalName: row.originalName,
          })),
        ],
      }));
      setToast({ msg: `Đã upload ${rows.length} ảnh khuyến mãi`, type: 'success' });
    } catch (err: any) {
      setToast({ msg: `Upload ảnh khuyến mãi lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    } finally {
      setUploadingMedia(null);
    }
  }

  async function removePromotionMedia(index: number) {
    const media = promotionForm.media[index];
    if (!media) return;
    try {
      if (hotelSlug && media.publicId) {
        await restaurantApi.deleteMedia(hotelSlug, { publicId: media.publicId, resourceType: media.resourceType as any });
      }
      setPromotionForm(form => ({ ...form, media: form.media.filter((_, mediaIndex) => mediaIndex !== index) }));
    } catch (err: any) {
      setToast({ msg: `Xóa ảnh khuyến mãi lỗi: ${err.response?.data?.message ?? err.message}`, type: 'error' });
    }
  }

  function resetMenuForm() {
    setEditingMenuId(null);
    setMenuForm(emptyMenuForm);
  }

  function resetTableForm() {
    setEditingTableId(null);
    setTableForm(emptyTableForm);
  }

  function resetPromotionForm() {
    setEditingPromotionId(null);
    setPromotionForm(emptyPromotionForm);
  }

  async function saveCategory() {
    if (!categoryForm.key.trim() || !categoryForm.nameVi.trim()) return setToast({ msg: 'Cần nhập key và tên danh mục', type: 'error' });
    setSaving(true);
    try {
      const payload = {
        key: categoryForm.key.trim(),
        name: { vi: categoryForm.nameVi.trim(), en: categoryForm.nameEn.trim() },
        priority: Number(categoryForm.priority || 0),
        enabled: categoryForm.enabled,
      };
      if (editingCategoryId) await restaurantApi.updateCategory(hotelSlug, editingCategoryId, payload);
      else await restaurantApi.createCategory(hotelSlug, payload);
      resetCategoryForm();
      await loadRestaurantData();
      setToast({ msg: editingCategoryId ? 'Đã cập nhật danh mục' : 'Đã tạo danh mục', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu danh mục', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveItem() {
    if (!itemForm.sku.trim() || !itemForm.nameVi.trim()) return setToast({ msg: 'Cần nhập SKU và tên món', type: 'error' });
    setSaving(true);
    try {
      let options: Record<string, any> = {};
      try {
        options = formOptionsToPayload(itemForm);
      } catch {
        setSaving(false);
        return setToast({ msg: 'JSON nâng cao không hợp lệ', type: 'error' });
      }
      const media = itemForm.media.filter(item => item.url && (item.type === 'image' || item.type === 'video'));
      const payload = {
        sku: itemForm.sku.trim(),
        type: itemForm.type,
        name: { vi: itemForm.nameVi.trim(), en: itemForm.nameEn.trim() },
        categoryId: itemForm.categoryId || undefined,
        price: itemForm.price || '0',
        currency: 'VND',
        media,
        tags: parseTags(itemForm.tags),
        options,
        metadata: {
          ...(itemForm.station ? { station: itemForm.station } : {}),
          ...(itemForm.recommendItemIds.length ? { recommendItemIds: itemForm.recommendItemIds } : {}),
        },
        comboItems: itemForm.type === 'combo'
          ? itemForm.comboItems
            .filter(combo => combo.itemId)
            .map(combo => ({ itemId: combo.itemId, quantity: Math.max(1, Number(combo.quantity || 1)), required: true }))
          : [],
        enabled: itemForm.enabled,
        available: itemForm.available,
      };
      if (editingItemId) await restaurantApi.updateItem(hotelSlug, editingItemId, payload);
      else await restaurantApi.createItem(hotelSlug, payload);
      resetItemForm();
      await loadRestaurantData();
      setToast({ msg: editingItemId ? 'Đã cập nhật món/combo' : 'Đã tạo món/combo', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu món/combo', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function toggleItemAvailability(item: FoodItem) {
    setSaving(true);
    try {
      await restaurantApi.updateItem(hotelSlug, item.id, { available: !item.available });
      await loadRestaurantData({ silent: true });
      setToast({ msg: !item.available ? 'Đã mở bán lại món' : 'Đã đánh dấu hết món tạm thời', type: 'success' });
    } catch {
      setToast({ msg: 'Không cập nhật được trạng thái bán món', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function toggleItemBestseller(item: FoodItem, nextEnabled: boolean) {
    const tags = Array.from(new Set([...(item.tags ?? []).filter(tag => tag !== 'bestseller'), ...(nextEnabled ? ['bestseller'] : [])]));
    setSaving(true);
    try {
      await restaurantApi.updateItem(hotelSlug, item.id, { tags });
      await loadRestaurantData({ silent: true });
      setToast({ msg: nextEnabled ? 'Đã gán bestseller' : 'Đã gỡ bestseller', type: 'success' });
    } catch {
      setToast({ msg: 'Không cập nhật được bestseller', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveMenu() {
    if (!menuForm.key.trim() || !menuForm.nameVi.trim()) return setToast({ msg: 'Cần nhập key và tên menu', type: 'error' });
    setSaving(true);
    try {
      const timeWindows = menuForm.windowFrom || menuForm.windowTo
        ? [{ from: menuForm.windowFrom || '00:00', to: menuForm.windowTo || '23:59' }]
        : [];
      const payload = {
        key: menuForm.key.trim(),
        name: { vi: menuForm.nameVi.trim(), en: menuForm.nameEn.trim() },
        serviceWindow: menuForm.serviceWindow.trim() || undefined,
        schedule: {
          days: menuForm.days,
          timeWindows,
        },
        enabled: menuForm.enabled,
        isDefault: menuForm.isDefault,
      };
      const res = editingMenuId ? await restaurantApi.updateMenu(hotelSlug, editingMenuId, payload) : await restaurantApi.createMenu(hotelSlug, payload);
      resetMenuForm();
      await loadRestaurantData();
      if (!editingMenuId) setSelectedMenuId(res.data?.id ?? '');
      setToast({ msg: editingMenuId ? 'Đã cập nhật menu' : 'Đã tạo menu', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu menu', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveMenuEntries(nextEntries: FoodMenuEntry[]) {
    if (!selectedMenuId) return;
    setSaving(true);
    try {
      await restaurantApi.replaceMenuEntries(hotelSlug, selectedMenuId, nextEntries.map((entry, index) => ({
        itemId: entry.itemId,
        priority: index + 1,
        priceOverride: entry.priceOverride || undefined,
        tags: entry.tags ?? [],
        enabled: entry.enabled !== false,
      })));
      await loadRestaurantData();
      setToast({ msg: 'Đã lưu món trong menu', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu món trong menu', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveTable() {
    if (!tableForm.tableCode.trim() || !tableForm.label.trim()) return setToast({ msg: 'Cần nhập mã bàn và nhãn bàn', type: 'error' });
    setSaving(true);
    try {
      const payload = {
        tableCode: tableForm.tableCode.trim(),
        label: tableForm.label.trim(),
        area: tableForm.area.trim() || undefined,
        seats: tableForm.seats ? Number(tableForm.seats) : undefined,
        status: tableForm.status,
      };
      if (editingTableId) await restaurantApi.updateTable(hotelSlug, editingTableId, payload);
      else await restaurantApi.createTable(hotelSlug, payload);
      resetTableForm();
      await loadRestaurantData();
      setToast({ msg: editingTableId ? 'Đã cập nhật bàn' : 'Đã tạo bàn', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi lưu bàn', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function savePromotion() {
    if (!promotionForm.code.trim() || !promotionForm.nameVi.trim() || !promotionForm.discountValue) return setToast({ msg: 'Cần nhập mã, tên và giá trị khuyến mãi', type: 'error' });
    setSaving(true);
    try {
      const payload = {
        code: promotionForm.code.trim(),
        name: { vi: promotionForm.nameVi.trim(), en: promotionForm.nameEn.trim() },
        media: promotionForm.media.filter(item => item.url && item.type === 'image'),
        enabled: promotionForm.enabled,
        autoApply: promotionForm.autoApply,
        discountType: promotionForm.discountType,
        applyMode: promotionForm.applyMode,
        discountValue: promotionForm.discountValue || '0',
        maxDiscount: promotionForm.maxDiscount || '0',
        minSubtotal: promotionForm.minSubtotal || '0',
        stackable: promotionForm.stackable,
        stackGroup: promotionForm.stackGroup.trim() || undefined,
        scope: {
          menuIds: promotionForm.scopeMenuIds,
          itemIds: promotionForm.scopeItemIds,
          comboIds: promotionForm.scopeComboIds,
          categoryIds: promotionForm.scopeCategoryIds,
          tags: parseTags(promotionForm.scopeTags),
          sources: promotionForm.scopeSources,
        },
        limits: {
          quantityLimit: optionalLimit(promotionForm.quantityLimit),
          usageLimit: optionalLimit(promotionForm.usageLimit),
          budgetLimit: optionalLimit(promotionForm.budgetLimit),
          maxTotalDiscount: optionalLimit(promotionForm.maxTotalDiscount),
        },
        startsAt: promotionForm.startsAt || undefined,
        endsAt: promotionForm.endsAt || undefined,
        schedule: {
          days: promotionForm.days.map(Number),
          timeFrom: promotionForm.timeFrom || undefined,
          timeTo: promotionForm.timeTo || undefined,
        },
        priority: Number(promotionForm.priority || 100),
      };
      if (editingPromotionId) await restaurantApi.updatePromotion(hotelSlug, editingPromotionId, payload);
      else await restaurantApi.createPromotion(hotelSlug, payload);
      resetPromotionForm();
      await loadRestaurantData();
      setToast({ msg: editingPromotionId ? 'Đã cập nhật khuyến mãi' : 'Đã tạo khuyến mãi', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Lỗi lưu khuyến mãi', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  function editPromotion(row: any) {
    setEditingPromotionId(row.id);
    setPromotionForm({
      code: row.code ?? '',
      nameVi: pickText(row.name, 'vi'),
      nameEn: pickText(row.name, 'en'),
      media: Array.isArray(row.media) ? row.media.filter((item: RestaurantMedia) => item?.url && item.type === 'image') : [],
      enabled: row.enabled !== false,
      autoApply: row.autoApply === true,
      discountType: row.discountType ?? 'percent',
      applyMode: row.applyMode ?? 'order',
      discountValue: String(row.discountValue ?? ''),
      maxDiscount: Number(row.maxDiscount ?? 0) > 0 ? String(row.maxDiscount) : '',
      minSubtotal: Number(row.minSubtotal ?? 0) > 0 ? String(row.minSubtotal) : '',
      stackable: row.stackable === true,
      stackGroup: row.stackGroup ?? '',
      quantityLimit: Number(row.limits?.quantityLimit ?? 0) > 0 ? String(row.limits.quantityLimit) : '',
      usageLimit: Number(row.limits?.usageLimit ?? 0) > 0 ? String(row.limits.usageLimit) : '',
      budgetLimit: Number(row.limits?.budgetLimit ?? 0) > 0 ? String(row.limits.budgetLimit) : '',
      maxTotalDiscount: Number(row.limits?.maxTotalDiscount ?? 0) > 0 ? String(row.limits.maxTotalDiscount) : '',
      scopeMenuIds: Array.isArray(row.scope?.menuIds) ? row.scope.menuIds : [],
      scopeItemIds: Array.isArray(row.scope?.itemIds) ? row.scope.itemIds : [],
      scopeComboIds: Array.isArray(row.scope?.comboIds) ? row.scope.comboIds : [],
      scopeCategoryIds: Array.isArray(row.scope?.categoryIds) ? row.scope.categoryIds : [],
      scopeTags: Array.isArray(row.scope?.tags) ? row.scope.tags.join(', ') : '',
      scopeSources: Array.isArray(row.scope?.sources) ? row.scope.sources : [],
      startsAt: row.startsAt ? String(row.startsAt).slice(0, 16) : '',
      endsAt: row.endsAt ? String(row.endsAt).slice(0, 16) : '',
      days: Array.isArray(row.schedule?.days) ? row.schedule.days.map(String) : [],
      timeFrom: row.schedule?.timeFrom ?? '',
      timeTo: row.schedule?.timeTo ?? '',
      priority: String(row.priority ?? 100),
    });
  }

  async function deletePromotion(id: string) {
    if (!confirm('Xóa khuyến mãi này?')) return;
    await restaurantApi.deletePromotion(hotelSlug, id);
    await loadRestaurantData();
    setToast({ msg: 'Đã xóa khuyến mãi', type: 'success' });
  }

  async function deleteRecord(kind: 'category' | 'item' | 'menu' | 'table', id: string) {
    if (!confirm('Bạn chắc chắn muốn xoá mục này?')) return;
    setSaving(true);
    try {
      if (kind === 'category') await restaurantApi.deleteCategory(hotelSlug, id);
      if (kind === 'item') await restaurantApi.deleteItem(hotelSlug, id);
      if (kind === 'menu') await restaurantApi.deleteMenu(hotelSlug, id);
      if (kind === 'table') await restaurantApi.deleteTable(hotelSlug, id);
      await loadRestaurantData();
      setToast({ msg: 'Đã xoá thành công', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi xoá dữ liệu', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function updateOrderStatus(order: FoodOrder, status: FoodOrderStatus) {
    if (FINAL_ORDER_STATUSES.includes(order.status) || status === order.status) return;
    if (status === 'completed' && order.paymentStatus !== 'paid') {
      setToast({ msg: 'Order phải được đánh dấu đã thanh toán trước khi hoàn thành', type: 'error' });
      return;
    }
    const note = window.prompt(`Ghi chú khi chuyển "${STATUS_LABEL[order.status]}" → "${STATUS_LABEL[status]}"`, '');
    if (note === null) return;
    try {
      await restaurantApi.updateOrderStatus(hotelSlug, order.id, status, note.trim() || undefined);
      await loadRestaurantData();
      setToast({ msg: 'Đã cập nhật trạng thái order', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Lỗi cập nhật order', type: 'error' });
    }
  }

  async function quickAdvanceOrder(order: FoodOrder) {
    const nextStatus = STATION_QUICK_NEXT[order.status];
    if (!nextStatus || FINAL_ORDER_STATUSES.includes(order.status)) return;
    try {
      await restaurantApi.updateOrderStatus(hotelSlug, order.id, nextStatus, `Quick action ${tab}`);
      await loadRestaurantData({ silent: true });
      setToast({ msg: `Đã chuyển ${order.orderCode} sang ${STATUS_LABEL[nextStatus]}`, type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Lỗi cập nhật order', type: 'error' });
    }
  }

  async function updateOrderPaymentStatus(order: FoodOrder, paymentStatus: FoodOrderPaymentStatus) {
    const current = order.paymentStatus ?? 'unpaid';
    if (paymentStatus === current) return;
    setPaymentForm({
      method: order.paymentMethod ?? 'cash',
      reference: order.paymentReference ?? '',
      paymentNote: order.paymentNote ?? '',
      note: '',
    });
    setPaymentModal({ order, paymentStatus });
  }

  async function submitPaymentUpdate() {
    if (!paymentModal) return;
    const { order, paymentStatus } = paymentModal;
    const shouldKeepPaymentDetails = ['partially_paid', 'paid', 'refunded'].includes(paymentStatus);
    try {
      await restaurantApi.updateOrderPaymentStatus(hotelSlug, order.id, {
        paymentStatus,
        paymentMethod: shouldKeepPaymentDetails ? paymentForm.method : undefined,
        paymentReference: shouldKeepPaymentDetails ? paymentForm.reference.trim() : '',
        paymentNote: shouldKeepPaymentDetails ? paymentForm.paymentNote.trim() : '',
        note: paymentForm.note.trim() || undefined,
      });
      setPaymentModal(null);
      await loadRestaurantData();
      setToast({ msg: 'Đã cập nhật trạng thái thanh toán', type: 'success' });
    } catch {
      setToast({ msg: 'Lỗi cập nhật thanh toán', type: 'error' });
    }
  }

  async function openOrderTimeline(order: FoodOrder) {
    setTimelineLoading(true);
    setTimelineOrder(order);
    try {
      const res = await restaurantApi.getOrder(hotelSlug, order.id);
      setTimelineOrder(res.data);
    } catch {
      setToast({ msg: 'Không tải được timeline order', type: 'error' });
    } finally {
      setTimelineLoading(false);
    }
  }

  async function openBillSession(session: DiningSession) {
    setBillSession(session);
    setBillSessionLoading(true);
    try {
      const res = await restaurantApi.getDiningSession(hotelSlug, session.id);
      setBillSession(res.data);
    } catch {
      setToast({ msg: 'Không tải được chi tiết bill session', type: 'error' });
    } finally {
      setBillSessionLoading(false);
    }
  }

  async function openOrderInvoice(order: FoodOrder) {
    if (!order.diningSessionId) {
      setBillOrder(order);
      return;
    }
    try {
      const res = await restaurantApi.getDiningSession(hotelSlug, order.diningSessionId);
      setBillInvoiceSession(res.data);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không tải được bill để in', type: 'error' });
    }
  }

  async function addBillPayment(session: DiningSession) {
    const remaining = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
    setBillPaymentForm({
      amount: remaining.toFixed(0),
      method: 'cash',
      reference: '',
      note: '',
    });
    setBillPaymentModal(session);
  }

  async function submitBillPayment() {
    if (!billPaymentModal) return;
    try {
      const res = await restaurantApi.addDiningPayment(hotelSlug, billPaymentModal.id, {
        amount: billPaymentForm.amount,
        method: billPaymentForm.method,
        reference: billPaymentForm.reference.trim() || undefined,
        note: billPaymentForm.note.trim() || undefined,
      });
      setBillSession(res.data);
      setBillPaymentModal(null);
      await loadRestaurantData({ silent: true });
      setToast({ msg: 'Đã ghi nhận thanh toán bill', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không ghi nhận được thanh toán', type: 'error' });
    }
  }

  async function confirmPaymentTransaction(transaction: PaymentTransaction) {
    const note = window.prompt('Ghi chú xác nhận giao dịch QR', transaction.status === 'amount_mismatch' ? 'Xác nhận tay giao dịch lệch số tiền' : 'Xác nhận tay giao dịch QR');
    if (note === null) return;
    try {
      await restaurantApi.confirmPaymentTransaction(hotelSlug, transaction.id, { note: note.trim() || undefined });
      await loadRestaurantData({ silent: true });
      setToast({ msg: 'Đã xác nhận giao dịch và ghi nhận thanh toán', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không xác nhận được giao dịch', type: 'error' });
    }
  }

  async function resolvePaymentReview(transaction: PaymentTransaction) {
    if (transaction.status === 'unmatched') {
      const code = window.prompt('Gán giao dịch vào bill nào? Nhập mã bill (DS...). Để trống nếu muốn đánh dấu cách xử lý khác.', '');
      if (code === null) return;
      if (code.trim()) {
        const session = diningSessions.find(item => item.sessionCode.toUpperCase() === code.trim().toUpperCase());
        if (!session) {
          setToast({ msg: 'Không thấy bill này trong danh sách đang lọc', type: 'error' });
          return;
        }
        const note = window.prompt('Ghi chú gán giao dịch', `Gán vào bill ${session.sessionCode}`);
        if (note === null) return;
        try {
          await restaurantApi.resolvePaymentReview(hotelSlug, transaction.id, { resolution: 'assigned', diningSessionId: session.id, note: note.trim() || undefined });
          await loadRestaurantData({ silent: true });
          setToast({ msg: `Đã gán và ghi tiền vào bill ${session.sessionCode}`, type: 'success' });
        } catch (error: any) {
          setToast({ msg: error.response?.data?.message ?? 'Không gán được giao dịch', type: 'error' });
        }
        return;
      }
    }
    const choice = window.prompt(
      `Cách xử lý (nhập số):\n${REVIEW_RESOLUTIONS.map((item, index) => `${index + 1}. ${item.label}`).join('\n')}`,
      '1',
    );
    if (choice === null) return;
    const resolution = REVIEW_RESOLUTIONS[Number(choice) - 1];
    if (!resolution) {
      setToast({ msg: 'Lựa chọn không hợp lệ', type: 'error' });
      return;
    }
    const note = window.prompt(resolution.value === 'accepted' ? 'Ghi chú (có thể để trống)' : 'Ghi chú cách xử lý (bắt buộc)', '');
    if (note === null) return;
    try {
      await restaurantApi.resolvePaymentReview(hotelSlug, transaction.id, { resolution: resolution.value, note: note.trim() || undefined });
      await loadRestaurantData({ silent: true });
      setToast({ msg: 'Đã đánh dấu tra soát', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không lưu được tra soát', type: 'error' });
    }
  }

  async function refundBill(session: DiningSession, payment?: NonNullable<DiningSession['payments']>[number]) {
    const amount = payment
      ? Math.abs(Number(payment.amount))
      : Number(window.prompt('Số tiền hoàn', String(session.balance?.overpaid || '')) ?? NaN);
    if (!payment && (!Number.isFinite(amount) || amount <= 0)) return;
    const reason = window.prompt(payment ? `Lý do huỷ khoản ${money(payment.amount, payment.currency)} (bắt buộc)` : 'Lý do hoàn tiền (bắt buộc)', '');
    if (!reason?.trim()) return;
    try {
      const res = await restaurantApi.refundDiningPayment(hotelSlug, session.id, payment
        ? { voidPaymentId: payment.id, reason: reason.trim() }
        : { amount, method: 'cash', reason: reason.trim() });
      setBillSession(res.data);
      await loadRestaurantData({ silent: true });
      setToast({ msg: payment ? 'Đã huỷ khoản thu' : 'Đã ghi hoàn tiền', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Không hoàn được tiền', type: 'error' });
    }
  }

  async function completeBillSession(session: DiningSession) {
    const note = window.prompt('Ghi chú đóng bill (có thể để trống)', '');
    if (note === null) return;
    try {
      await restaurantApi.updateDiningSessionStatus(hotelSlug, session.id, { status: 'completed', note: note.trim() || undefined });
      setBillSession(null);
      await loadRestaurantData({ silent: true });
      setToast({ msg: 'Đã hoàn thành bill session', type: 'success' });
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? 'Bill cần thanh toán đủ trước khi hoàn thành', type: 'error' });
    }
  }

  const tabs: Array<{ id: Tab; label: string; icon: any }> = [
    { id: 'items', label: 'Món & combo', icon: ChefHat },
    { id: 'menus', label: 'Menu', icon: Layers },
    { id: 'tables', label: 'Bàn', icon: Table2 },
    { id: 'promotions', label: 'Khuyến mãi', icon: Plus },
    { id: 'orders', label: 'Orders', icon: ClipboardList },
    { id: 'bills', label: 'Bills', icon: ClipboardList },
    { id: 'kitchen', label: 'Bếp', icon: ChefHat },
    { id: 'bar', label: 'Bar', icon: Utensils },
    { id: 'reports', label: 'Báo cáo', icon: BarChart3 },
  ];

  if (loading && !hotels.length) {
    return <div className="flex h-screen items-center justify-center"><Spinner /></div>;
  }

  return (
    <div className="p-6 space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Utensils className="w-6 h-6 text-indigo-600" />
            Nhà hàng & đặt món
          </h1>
          <p className="text-sm text-gray-500">Quản lý món, menu, bàn, order và báo cáo theo khách sạn.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={event => setHotelSlug(event.target.value)} className="w-64">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
          <Button variant="outline" onClick={() => loadRestaurantData()} disabled={!hotelSlug || loading}>
            <RefreshCw className="w-4 h-4" /> Tải lại
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${tab === id ? 'bg-indigo-600 text-white' : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'}`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'items' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <Card>
            <CardHeader><CardTitle>{editingCategoryId ? 'Sửa danh mục' : 'Tạo danh mục'}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Input placeholder="key, ví dụ breakfast" value={categoryForm.key} onChange={e => setCategoryForm(f => ({ ...f, key: e.target.value }))} />
              <Input placeholder="Tên VI" value={categoryForm.nameVi} onChange={e => setCategoryForm(f => ({ ...f, nameVi: e.target.value }))} />
              <Input placeholder="Tên EN" value={categoryForm.nameEn} onChange={e => setCategoryForm(f => ({ ...f, nameEn: e.target.value }))} />
              <Input type="number" placeholder="Ưu tiên" value={categoryForm.priority} onChange={e => setCategoryForm(f => ({ ...f, priority: Number(e.target.value) }))} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={categoryForm.enabled} onChange={e => setCategoryForm(f => ({ ...f, enabled: e.target.checked }))} /> Đang bật</label>
              <div className="flex gap-2">
                <Button onClick={saveCategory} loading={saving}><Save className="w-4 h-4" /> {editingCategoryId ? 'Lưu danh mục' : 'Tạo danh mục'}</Button>
                {editingCategoryId && <Button variant="outline" onClick={resetCategoryForm}><X className="w-4 h-4" /> Huỷ</Button>}
              </div>
            </CardContent>
          </Card>

          <Card className="xl:col-span-2">
            <CardHeader><CardTitle>Danh sách danh mục</CardTitle></CardHeader>
            <CardContent>
              {!categories.length ? <Empty message="Chưa có danh mục" /> : (
                <div className="space-y-2">
                  {categories.map(category => (
                    <div key={category.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3">
                      <div>
                        <p className="font-semibold text-gray-900">{pickText(category.name)}</p>
                        <p className="text-xs text-gray-500">{category.key} · ưu tiên {category.priority}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={category.enabled ? 'success' : 'gray'}>{category.enabled ? 'Bật' : 'Tắt'}</Badge>
                        <Button variant="ghost" size="icon" onClick={() => { setEditingCategoryId(category.id); setCategoryForm({ key: category.key, nameVi: pickText(category.name, 'vi'), nameEn: pickText(category.name, 'en'), priority: category.priority, enabled: category.enabled }); }}><Edit3 className="w-4 h-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => deleteRecord('category', category.id)}><Trash2 className="w-4 h-4 text-red-500" /></Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="xl:col-span-3">
            <CardHeader><CardTitle>{editingItemId ? 'Sửa món/combo' : 'Tạo món/combo'}</CardTitle></CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input placeholder="SKU, ví dụ PHO_BO" value={itemForm.sku} onChange={e => setItemForm(f => ({ ...f, sku: e.target.value }))} />
              <Select value={itemForm.type} onChange={e => setItemForm(f => ({ ...f, type: e.target.value as ItemForm['type'], comboItems: e.target.value === 'combo' ? f.comboItems : [] }))}>
                <option value="item">Món lẻ</option>
                <option value="combo">Combo</option>
              </Select>
              <Input placeholder="Tên món VI" value={itemForm.nameVi} onChange={e => setItemForm(f => ({ ...f, nameVi: e.target.value }))} />
              <Input placeholder="Tên món EN" value={itemForm.nameEn} onChange={e => setItemForm(f => ({ ...f, nameEn: e.target.value }))} />
              <Select value={itemForm.categoryId} onChange={e => setItemForm(f => ({ ...f, categoryId: e.target.value }))}>
                <option value="">Chưa chọn danh mục</option>
                {categories.map(category => <option key={category.id} value={category.id}>{pickText(category.name)}</option>)}
              </Select>
              <Input type="number" placeholder="Giá VND" value={itemForm.price} onChange={e => setItemForm(f => ({ ...f, price: e.target.value }))} />
              <div className="md:col-span-2 rounded-xl border border-gray-200 bg-gray-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-gray-900">Ảnh / video món</p>
                    <p className="text-xs text-gray-500">Upload Cloudinary, tên file có mã khách sạn + thời gian để tránh trùng.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                      <Upload className="h-4 w-4" /> {uploadingMedia === 'image' ? 'Đang upload ảnh...' : 'Thêm ảnh'}
                      <input className="hidden" type="file" accept="image/*" multiple disabled={!!uploadingMedia} onChange={e => { void uploadItemMedia(e.target.files, 'image'); e.currentTarget.value = ''; }} />
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                      <Upload className="h-4 w-4" /> {uploadingMedia === 'video' ? 'Đang upload video...' : 'Thêm video'}
                      <input className="hidden" type="file" accept="video/*" multiple disabled={!!uploadingMedia} onChange={e => { void uploadItemMedia(e.target.files, 'video'); e.currentTarget.value = ''; }} />
                    </label>
                  </div>
                </div>
                {itemForm.media.length > 0 && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {itemForm.media.map((media, index) => (
                      <div key={`${media.url}-${index}`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                        {media.type === 'image' ? (
                          <img src={media.url} alt={media.originalName ?? `media-${index + 1}`} className="h-32 w-full object-cover" />
                        ) : (
                          <video src={media.url} className="h-32 w-full bg-black object-cover" controls />
                        )}
                        <div className="flex items-center justify-between gap-2 p-2">
                          <a className="min-w-0 truncate text-xs text-indigo-600 hover:underline" href={media.url} target="_blank" rel="noreferrer">
                            {media.originalName || media.publicId || media.url}
                          </a>
                          <Button type="button" variant="ghost" size="icon" onClick={() => void removeItemMedia(index)} title="Xóa media">
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <Input className="md:col-span-2" placeholder="Tags: bestseller, recommended, chef_pick" value={itemForm.tags} onChange={e => setItemForm(f => ({ ...f, tags: e.target.value }))} />
              <Select value={itemForm.station} onChange={e => setItemForm(f => ({ ...f, station: e.target.value }))}>
                <option value="">Tự nhận bếp/bar</option>
                <option value="kitchen">Bếp</option>
                <option value="bar">Bar</option>
              </Select>
              <div className="text-xs text-gray-500 flex items-center">
                Size/topping dùng được cho mọi món. Bếp/bar chỉ là khu xử lý order.
              </div>
              {(['sizes', 'toppings'] as const).map(kind => (
                <div key={kind} className="md:col-span-2 rounded-2xl border border-gray-200 bg-gray-50/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-gray-900">{kind === 'sizes' ? 'Size / kích cỡ' : 'Topping / món thêm'}</p>
                      <p className="text-xs text-gray-500">{kind === 'sizes' ? 'Khách chọn một size, có thể đặt size mặc định.' : 'Khách có thể chọn nhiều topping.'}</p>
                    </div>
                    <Button type="button" variant="outline" onClick={() => setItemForm(form => ({ ...form, [kind]: [...form[kind], emptyModifierOption()] }))}>
                      <Plus className="w-4 h-4" /> Thêm {kind === 'sizes' ? 'size' : 'topping'}
                    </Button>
                  </div>
                  {!itemForm[kind].length ? (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-5 text-center text-sm text-gray-500">
                      Chưa có {kind === 'sizes' ? 'size' : 'topping'} nào.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {itemForm[kind].map((option, index) => (
                        <div key={index} className="grid grid-cols-1 gap-2 rounded-xl border border-gray-200 bg-white p-3 md:grid-cols-[140px_1fr_1fr_130px_110px_auto] md:items-center">
                          <Input placeholder="Mã: large" value={option.value} onChange={e => setItemForm(form => ({ ...form, [kind]: form[kind].map((row, rowIndex) => rowIndex === index ? { ...row, value: e.target.value } : row) }))} />
                          <Input placeholder="Tên VI" value={option.labelVi} onChange={e => setItemForm(form => ({ ...form, [kind]: form[kind].map((row, rowIndex) => rowIndex === index ? { ...row, labelVi: e.target.value } : row) }))} />
                          <Input placeholder="Tên EN" value={option.labelEn} onChange={e => setItemForm(form => ({ ...form, [kind]: form[kind].map((row, rowIndex) => rowIndex === index ? { ...row, labelEn: e.target.value } : row) }))} />
                          <Input type="number" placeholder="+ giá" value={option.priceDelta} onChange={e => setItemForm(form => ({ ...form, [kind]: form[kind].map((row, rowIndex) => rowIndex === index ? { ...row, priceDelta: e.target.value } : row) }))} />
                          <label className="flex items-center gap-2 text-sm text-gray-700">
                            <input
                              type="checkbox"
                              checked={!!option.default}
                              onChange={e => setItemForm(form => ({
                                ...form,
                                [kind]: form[kind].map((row, rowIndex) => ({
                                  ...row,
                                  default: kind === 'sizes' ? rowIndex === index && e.target.checked : rowIndex === index ? e.target.checked : row.default,
                                })),
                              }))}
                            />
                            Mặc định
                          </label>
                          <Button type="button" variant="ghost" size="icon" onClick={() => setItemForm(form => ({ ...form, [kind]: form[kind].filter((_, rowIndex) => rowIndex !== index) }))}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div className="md:col-span-2 rounded-2xl border border-dashed border-gray-300 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-gray-900">Nhóm lựa chọn khác</p>
                    <p className="text-xs text-gray-500">Ví dụ: crust, sauce, độ ngọt, mức cay. Admin nhập bằng form, không cần JSON.</p>
                  </div>
                  <Button type="button" variant="outline" onClick={() => setItemForm(form => ({ ...form, optionGroups: [...form.optionGroups, emptyModifierGroup()] }))}>
                    <Plus className="w-4 h-4" /> Thêm nhóm
                  </Button>
                </div>
                {!itemForm.optionGroups.length ? (
                  <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-5 text-center text-sm text-gray-500">
                    Chưa có nhóm lựa chọn khác.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {itemForm.optionGroups.map((group, groupIndex) => (
                      <div key={groupIndex} className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3">
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-[140px_1fr_1fr_130px_auto_auto] md:items-center">
                          <Input placeholder="Key: crust" value={group.key} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, key: e.target.value } : row) }))} />
                          <Input placeholder="Label VI" value={group.labelVi} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, labelVi: e.target.value } : row) }))} />
                          <Input placeholder="Label EN" value={group.labelEn} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, labelEn: e.target.value } : row) }))} />
                          <Select value={group.type} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, type: e.target.value as ModifierGroupForm['type'] } : row) }))}>
                            <option value="single">Chọn 1</option>
                            <option value="multi">Chọn nhiều</option>
                          </Select>
                          <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-gray-600" title="Khách phải chọn ít nhất một giá trị (hoặc có giá trị mặc định)">
                            <input type="checkbox" checked={group.required} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, required: e.target.checked } : row) }))} />
                            Bắt buộc
                          </label>
                          <Button type="button" variant="ghost" size="icon" onClick={() => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.filter((_, rowIndex) => rowIndex !== groupIndex) }))}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-gray-600">Options trong nhóm</p>
                            <Button type="button" variant="outline" size="sm" onClick={() => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: [...row.options, emptyModifierOption()] } : row) }))}>
                              <Plus className="w-4 h-4" /> Thêm option
                            </Button>
                          </div>
                          {!group.options.length ? (
                            <p className="rounded-lg border border-dashed border-gray-300 bg-white px-3 py-2 text-xs text-gray-500">Chưa có option.</p>
                          ) : group.options.map((option, optionIndex) => (
                            <div key={optionIndex} className="grid grid-cols-1 gap-2 rounded-lg bg-white p-2 md:grid-cols-[140px_1fr_1fr_120px_100px_auto] md:items-center">
                              <Input placeholder="Mã" value={option.value} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: row.options.map((item, itemIndex) => itemIndex === optionIndex ? { ...item, value: e.target.value } : item) } : row) }))} />
                              <Input placeholder="Tên VI" value={option.labelVi} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: row.options.map((item, itemIndex) => itemIndex === optionIndex ? { ...item, labelVi: e.target.value } : item) } : row) }))} />
                              <Input placeholder="Tên EN" value={option.labelEn} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: row.options.map((item, itemIndex) => itemIndex === optionIndex ? { ...item, labelEn: e.target.value } : item) } : row) }))} />
                              <Input type="number" placeholder="+ giá" value={option.priceDelta} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: row.options.map((item, itemIndex) => itemIndex === optionIndex ? { ...item, priceDelta: e.target.value } : item) } : row) }))} />
                              <label className="flex items-center gap-2 text-sm text-gray-700">
                                <input type="checkbox" checked={!!option.default} onChange={e => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: row.options.map((item, itemIndex) => ({ ...item, default: row.type === 'single' ? itemIndex === optionIndex && e.target.checked : itemIndex === optionIndex ? e.target.checked : item.default })) } : row) }))} />
                                Mặc định
                              </label>
                              <Button type="button" variant="ghost" size="icon" onClick={() => setItemForm(form => ({ ...form, optionGroups: form.optionGroups.map((row, rowIndex) => rowIndex === groupIndex ? { ...row, options: row.options.filter((_, itemIndex) => itemIndex !== optionIndex) } : row) }))}>
                                <Trash2 className="w-4 h-4 text-red-500" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="md:col-span-2 flex flex-wrap gap-4 text-sm text-gray-700">
                <label className="flex items-center gap-2"><input type="checkbox" checked={itemForm.enabled} onChange={e => setItemForm(f => ({ ...f, enabled: e.target.checked }))} /> Hiển thị</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={itemForm.available} onChange={e => setItemForm(f => ({ ...f, available: e.target.checked }))} /> Đang bán</label>
              </div>
              <div className="md:col-span-2 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 space-y-3">
                <div>
                  <p className="font-semibold text-gray-900">Món gợi ý đi kèm</p>
                  <p className="text-xs text-gray-500">Khi khách chọn món này, food-order sẽ gợi ý các món dưới đây.</p>
                </div>
                <Select
                  value=""
                  onChange={event => {
                    const itemId = event.target.value;
                    if (!itemId) return;
                    setItemForm(form => form.recommendItemIds.includes(itemId)
                      ? form
                      : { ...form, recommendItemIds: [...form.recommendItemIds, itemId] });
                  }}
                >
                  <option value="">Thêm món gợi ý...</option>
                  {items
                    .filter(item => item.id !== editingItemId && item.enabled)
                    .map(item => <option key={item.id} value={item.id}>{pickText(item.name)} · {money(item.price, item.currency)}</option>)}
                </Select>
                {!itemForm.recommendItemIds.length ? (
                  <p className="text-xs text-gray-500">Chưa có món gợi ý.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {itemForm.recommendItemIds.map(itemId => {
                      const item = items.find(row => row.id === itemId);
                      return (
                        <Badge key={itemId} variant="success" className="gap-1">
                          {item ? pickText(item.name) : itemId}
                          <button type="button" onClick={() => setItemForm(form => ({ ...form, recommendItemIds: form.recommendItemIds.filter(id => id !== itemId) }))}>×</button>
                        </Badge>
                      );
                    })}
                  </div>
                )}
              </div>
              {itemForm.type === 'combo' && (
                <div className="md:col-span-2 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-gray-900">Món trong combo</p>
                      <p className="text-xs text-gray-500">Chọn các món lẻ tạo thành combo, sau đó đặt giá combo ở ô giá.</p>
                    </div>
                    <Select
                      value=""
                      onChange={event => {
                        const itemId = event.target.value;
                        if (!itemId) return;
                        setItemForm(form => form.comboItems.some(combo => combo.itemId === itemId)
                          ? form
                          : { ...form, comboItems: [...form.comboItems, { itemId, quantity: 1 }] });
                      }}
                      className="w-full md:w-72"
                    >
                      <option value="">Thêm món vào combo</option>
                      {regularItems.map(item => <option key={item.id} value={item.id}>{pickText(item.name)} · {money(item.price, item.currency)}</option>)}
                    </Select>
                  </div>
                  {!itemForm.comboItems.length ? (
                    <div className="rounded-xl border border-dashed border-indigo-200 bg-white px-4 py-5 text-center text-sm text-gray-500">
                      Chưa có món nào trong combo.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {itemForm.comboItems.map(combo => {
                        const child = comboChild(combo.itemId);
                        return (
                          <div key={combo.itemId} className="grid grid-cols-1 gap-2 rounded-xl border border-gray-200 bg-white p-3 md:grid-cols-[1fr_120px_140px_auto] md:items-center">
                            <div>
                              <p className="font-medium text-gray-900">{pickText(child?.name) || combo.itemId}</p>
                              <p className="text-xs text-gray-500">{child?.sku || 'missing'} · {money(child?.price ?? 0, child?.currency)}</p>
                            </div>
                            <Input
                              type="number"
                              min={1}
                              value={combo.quantity}
                              onChange={event => setItemForm(form => ({
                                ...form,
                                comboItems: form.comboItems.map(item => item.itemId === combo.itemId ? { ...item, quantity: Math.max(1, Number(event.target.value || 1)) } : item),
                              }))}
                            />
                            <p className="text-sm font-semibold text-indigo-700">{money(Number(child?.price ?? 0) * Math.max(1, Number(combo.quantity || 1)), child?.currency)}</p>
                            <Button variant="ghost" size="icon" onClick={() => setItemForm(form => ({ ...form, comboItems: form.comboItems.filter(item => item.itemId !== combo.itemId) }))}>
                              <Trash2 className="w-4 h-4 text-red-500" />
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2 text-sm md:grid-cols-3">
                    <div className="rounded-xl bg-white px-4 py-3">
                      <span className="text-gray-500">Giá gốc món lẻ</span>
                      <p className="font-bold text-gray-900">{money(comboOriginalTotal())}</p>
                    </div>
                    <div className="rounded-xl bg-white px-4 py-3">
                      <span className="text-gray-500">Giá combo</span>
                      <p className="font-bold text-indigo-700">{money(itemForm.price || 0)}</p>
                    </div>
                    <div className="rounded-xl bg-white px-4 py-3">
                      <span className="text-gray-500">Khuyến mãi</span>
                      <p className="font-bold text-emerald-600">{money(Math.max(0, comboOriginalTotal() - Number(itemForm.price || 0)))}</p>
                    </div>
                  </div>
                </div>
              )}
              <div className="md:col-span-2 flex gap-2">
                <Button onClick={saveItem} loading={saving}><Save className="w-4 h-4" /> {editingItemId ? 'Lưu món/combo' : 'Tạo món/combo'}</Button>
                {editingItemId && <Button variant="outline" onClick={resetItemForm}><X className="w-4 h-4" /> Huỷ</Button>}
              </div>
            </CardContent>
          </Card>

          <Card className="xl:col-span-3">
            <CardHeader><CardTitle>Danh sách món</CardTitle></CardHeader>
            <CardContent>
              {!items.length ? <Empty message="Chưa có món ăn" /> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Món</th><th>Danh mục</th><th>Giá</th><th>Tags</th><th>Trạng thái</th><th></th></tr></thead>
                    <tbody>
                      {items.map(item => {
                        const unavailableChildren = unavailableComboChildren(item);
                        const comboNeedsAttention = item.type === 'combo' && item.enabled && item.available && unavailableChildren.length > 0;
                        return (
                        <tr key={item.id} className={`border-b last:border-0 ${comboNeedsAttention ? 'bg-red-50' : item.enabled && !item.available ? 'bg-amber-50' : ''}`}>
                          <td className="py-3">
                            <div className="flex flex-wrap items-center gap-2 font-medium text-gray-900">
                              <span>{pickText(item.name)}</span>
                              {comboNeedsAttention && (
                                <Badge variant="danger" title={unavailableChildren.map(child => pickText(child.name)).join(', ')}>
                                  Combo có món hết
                                </Badge>
                              )}
                            </div>
                            <div className="text-xs text-gray-500">{item.sku} · {item.type}</div>
                            {comboNeedsAttention && (
                              <p className="mt-1 text-xs font-medium text-red-600">
                                Món con đang hết: {unavailableChildren.map(child => pickText(child.name)).join(', ')}
                              </p>
                            )}
                          </td>
                          <td>{pickText(categoryById.get(item.categoryId ?? '')?.name) || '—'}</td>
                          <td>{money(item.price, item.currency)}</td>
                          <td><div className="flex flex-wrap gap-1">{(item.tags ?? []).map(tag => <Badge key={tag} variant="gray">{tag}</Badge>)}</div></td>
                          <td>
                            {!item.enabled ? (
                              <Badge variant="gray">Đang ẩn</Badge>
                            ) : item.available ? (
                              <Badge variant="success">Đang bán</Badge>
                            ) : (
                              <Badge variant="warning">Hết món</Badge>
                            )}
                          </td>
                          <td className="text-right">
                            {item.enabled && (
                              <Button variant="outline" size="sm" onClick={() => toggleItemAvailability(item)} disabled={saving}>
                                {item.available ? 'Hết món' : 'Mở bán'}
                              </Button>
                            )}
                            <Button variant="ghost" size="icon" onClick={() => {
                              const optionForm = optionsToItemForm(item.options);
                              setEditingItemId(item.id);
                              setItemForm({
                                sku: item.sku,
                                type: item.type,
                                nameVi: pickText(item.name, 'vi'),
                                nameEn: pickText(item.name, 'en'),
                                categoryId: item.categoryId ?? '',
                                price: item.price,
                                media: normalizeItemMedia(item),
                                tags: (item.tags ?? []).join(', '),
                                station: item.metadata?.station ?? item.options?.station ?? '',
                                sizes: optionForm.sizes,
                                toppings: optionForm.toppings,
                                optionGroups: optionForm.optionGroups,
                                optionsJson: optionForm.advancedJson,
                                comboItems: (item.comboItems ?? []).map(combo => ({ itemId: combo.itemId, quantity: Math.max(1, Number(combo.quantity || 1)) })),
                                recommendItemIds: Array.isArray(item.metadata?.recommendItemIds) ? item.metadata.recommendItemIds : [],
                                enabled: item.enabled,
                                available: item.available,
                              });
                            }}><Edit3 className="w-4 h-4" /></Button>
                            <Button variant="ghost" size="icon" onClick={() => deleteRecord('item', item.id)}><Trash2 className="w-4 h-4 text-red-500" /></Button>
                          </td>
                        </tr>
                      );})}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'menus' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <Card>
            <CardHeader><CardTitle>{editingMenuId ? 'Sửa menu' : 'Tạo menu'}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Input placeholder="key, ví dụ breakfast_today" value={menuForm.key} onChange={e => setMenuForm(f => ({ ...f, key: e.target.value }))} />
              <Input placeholder="Tên VI" value={menuForm.nameVi} onChange={e => setMenuForm(f => ({ ...f, nameVi: e.target.value }))} />
              <Input placeholder="Tên EN" value={menuForm.nameEn} onChange={e => setMenuForm(f => ({ ...f, nameEn: e.target.value }))} />
              <Input placeholder="Khung giờ, ví dụ 06:30-10:00" value={menuForm.serviceWindow} onChange={e => setMenuForm(f => ({ ...f, serviceWindow: e.target.value }))} />
              <div className="rounded-xl border border-gray-200 p-3 space-y-3">
                <p className="text-sm font-semibold text-gray-800">Lịch mở menu</p>
                <div className="flex flex-wrap gap-2">
                  {MENU_DAYS.map(day => (
                    <label key={day.key} className={`rounded-full border px-3 py-1 text-xs ${menuForm.days.includes(day.key) ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-gray-200 text-gray-600'}`}>
                      <input type="checkbox" className="sr-only" checked={menuForm.days.includes(day.key)} onChange={event => setMenuForm(form => ({ ...form, days: event.target.checked ? [...form.days, day.key] : form.days.filter(key => key !== day.key) }))} />
                      {day.label}
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input type="time" value={menuForm.windowFrom} onChange={e => setMenuForm(f => ({ ...f, windowFrom: e.target.value }))} />
                  <Input type="time" value={menuForm.windowTo} onChange={e => setMenuForm(f => ({ ...f, windowTo: e.target.value }))} />
                </div>
                <p className="text-xs text-gray-500">Để trống ngày/giờ nghĩa là menu dùng mọi lúc.</p>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={menuForm.isDefault} onChange={e => setMenuForm(f => ({ ...f, isDefault: e.target.checked }))} /> Menu mặc định</label>
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={menuForm.enabled} onChange={e => setMenuForm(f => ({ ...f, enabled: e.target.checked }))} /> Đang bật</label>
              <div className="flex gap-2">
                <Button onClick={saveMenu} loading={saving}><Save className="w-4 h-4" /> {editingMenuId ? 'Lưu menu' : 'Tạo menu'}</Button>
                {editingMenuId && <Button variant="outline" onClick={resetMenuForm}><X className="w-4 h-4" /> Huỷ</Button>}
              </div>
            </CardContent>
          </Card>

          <Card className="xl:col-span-2">
            <CardHeader><CardTitle>Danh sách menu</CardTitle></CardHeader>
            <CardContent>
              {!menus.length ? <Empty message="Chưa có menu" /> : (
                <div className="space-y-3">
                  {menus.map(menu => {
                    const assigned = menuEntriesByMenu[menu.id] ?? [];
                    return (
                      <div key={menu.id} className={`rounded-xl border p-4 ${selectedMenuId === menu.id ? 'border-indigo-300 bg-indigo-50/50' : 'border-gray-200'}`}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <button className="text-left" onClick={() => setSelectedMenuId(menu.id)}>
                            <p className="font-semibold text-gray-900">{pickText(menu.name)}</p>
                            <p className="text-xs text-gray-500">{menu.key}{menu.serviceWindow ? ` · ${menu.serviceWindow}` : ''}</p>
                          </button>
                          <div className="flex items-center gap-2">
                            {menu.isDefault && <Badge variant="info">Mặc định</Badge>}
                            <Badge variant={menu.enabled ? 'success' : 'gray'}>{menu.enabled ? 'Bật' : 'Tắt'}</Badge>
                            <Button variant="ghost" size="icon" onClick={() => {
                              const firstWindow = Array.isArray(menu.schedule?.timeWindows) ? menu.schedule.timeWindows[0] : null;
                              setEditingMenuId(menu.id);
                              setMenuForm({
                                key: menu.key,
                                nameVi: pickText(menu.name, 'vi'),
                                nameEn: pickText(menu.name, 'en'),
                                serviceWindow: menu.serviceWindow ?? '',
                                days: Array.isArray(menu.schedule?.days) ? menu.schedule.days : [],
                                windowFrom: firstWindow?.from ?? '',
                                windowTo: firstWindow?.to ?? '',
                                isDefault: menu.isDefault,
                                enabled: menu.enabled,
                              });
                            }}><Edit3 className="w-4 h-4" /></Button>
                            <Button variant="ghost" size="icon" onClick={() => deleteRecord('menu', menu.id)}><Trash2 className="w-4 h-4 text-red-500" /></Button>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-1">
                          {assigned.length ? assigned.map(entry => <Badge key={entry.id} variant="gray">{pickText(entry.item?.name) || entry.itemId}</Badge>) : <span className="text-xs text-gray-400">Chưa gán món</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="xl:col-span-3">
            <CardHeader><CardTitle>Gán món vào menu</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <Select value={selectedMenuId} onChange={e => setSelectedMenuId(e.target.value)}>
                <option value="">Chọn menu</option>
                {menus.map(menu => <option key={menu.id} value={menu.id}>{pickText(menu.name)}{menu.isDefault ? ' · mặc định' : ''}</option>)}
              </Select>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {items.map(item => {
                  const checked = menuEntries.some(entry => entry.itemId === item.id);
                  return (
                    <label key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
                      <span>
                        <span className="font-medium text-gray-900">{pickText(item.name)}</span>
                        <span className="block text-xs text-gray-500">{money(item.price, item.currency)}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e => {
                          if (e.target.checked) {
                            setMenuEntries(prev => [...prev, { id: `draft-${item.id}`, hotelId: hotelSlug, menuId: selectedMenuId, itemId: item.id, item, priority: prev.length + 1, tags: [], enabled: true, createdAt: '', updatedAt: '' }]);
                          } else {
                            setMenuEntries(prev => prev.filter(entry => entry.itemId !== item.id));
                          }
                        }}
                      />
                    </label>
                  );
                })}
              </div>
              <Button onClick={() => saveMenuEntries(menuEntries)} loading={saving} disabled={!selectedMenuId}>
                <Save className="w-4 h-4" /> Lưu món trong menu
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'tables' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <Card>
            <CardHeader><CardTitle>{editingTableId ? 'Sửa bàn' : 'Tạo bàn'}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Input placeholder="Mã bàn, ví dụ A01" value={tableForm.tableCode} onChange={e => setTableForm(f => ({ ...f, tableCode: e.target.value }))} />
              <Input placeholder="Nhãn, ví dụ Bàn A01" value={tableForm.label} onChange={e => setTableForm(f => ({ ...f, label: e.target.value }))} />
              <Input placeholder="Khu vực" value={tableForm.area} onChange={e => setTableForm(f => ({ ...f, area: e.target.value }))} />
              <Input type="number" placeholder="Số ghế" value={tableForm.seats} onChange={e => setTableForm(f => ({ ...f, seats: e.target.value }))} />
              <Select value={tableForm.status} onChange={e => setTableForm(f => ({ ...f, status: e.target.value }))}>
                <option value="active">active</option>
                <option value="inactive">inactive</option>
                <option value="maintenance">maintenance</option>
              </Select>
              <div className="flex gap-2">
                <Button onClick={saveTable} loading={saving}><Save className="w-4 h-4" /> {editingTableId ? 'Lưu bàn' : 'Tạo bàn'}</Button>
                {editingTableId && <Button variant="outline" onClick={resetTableForm}><X className="w-4 h-4" /> Huỷ</Button>}
              </div>
            </CardContent>
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader><CardTitle>Danh sách bàn</CardTitle></CardHeader>
            <CardContent>
              {!tables.length ? <Empty message="Chưa có bàn" /> : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {tables.map(table => (
                    <div key={table.id} className="rounded-xl border border-gray-200 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div><p className="font-semibold text-gray-900">{table.label}</p><p className="text-xs text-gray-500">{table.tableCode} · {table.area || 'Chưa gán khu vực'} · {table.seats || 0} ghế</p></div>
                        <Badge variant={table.status === 'active' ? 'success' : 'gray'}>{table.status}</Badge>
                      </div>
                      <p className="mt-2 text-xs text-gray-500">URL gợi ý: <span className="font-mono">/t/{table.tableCode}</span></p>
                      <p className="mt-1 text-xs text-gray-500">QR đã ký, không chứa API key · version {table.qrVersion ?? 1}</p>
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => openTable(table)}>Mở bàn</Button>
                        <Button variant="outline" size="sm" onClick={() => openTableQr(table)}><QrCode className="w-4 h-4" /> QR</Button>
                        <Button variant="outline" size="sm" onClick={() => rotateTableQr(table)}>Đổi QR</Button>
                        <Button variant="ghost" size="icon" onClick={() => { setEditingTableId(table.id); setTableForm({ tableCode: table.tableCode, label: table.label, area: table.area ?? '', seats: table.seats ? String(table.seats) : '', status: table.status }); }}><Edit3 className="w-4 h-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => deleteRecord('table', table.id)}><Trash2 className="w-4 h-4 text-red-500" /></Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'promotions' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <Card>
            <CardHeader><CardTitle>{editingPromotionId ? 'Sửa khuyến mãi' : 'Tạo khuyến mãi'}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <Input placeholder="Mã: HAPPY_HOUR" value={promotionForm.code} onChange={e => setPromotionForm(f => ({ ...f, code: e.target.value }))} />
              <Input placeholder="Tên VI" value={promotionForm.nameVi} onChange={e => setPromotionForm(f => ({ ...f, nameVi: e.target.value }))} />
              <Input placeholder="Tên EN" value={promotionForm.nameEn} onChange={e => setPromotionForm(f => ({ ...f, nameEn: e.target.value }))} />
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-gray-800">Ảnh khuyến mãi</p>
                    <p className="text-xs text-gray-500">Dùng Cloudinary restaurant, hiển thị trong app đặt món.</p>
                  </div>
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50">
                    <Upload className="h-4 w-4" />
                    {uploadingMedia === 'image' ? 'Đang upload...' : 'Upload ảnh'}
                    <input type="file" accept="image/*" multiple className="hidden" onChange={e => void uploadPromotionMedia(e.target.files)} />
                  </label>
                </div>
                {promotionForm.media.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {promotionForm.media.map((media, index) => (
                      <div key={`${media.url}-${index}`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                        <img src={media.url} alt={media.originalName ?? `promotion-${index + 1}`} className="h-24 w-full object-cover" />
                        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                          <span className="min-w-0 truncate text-xs text-gray-500">{media.originalName || media.publicId || 'Ảnh khuyến mãi'}</span>
                          <Button type="button" variant="ghost" size="icon" onClick={() => void removePromotionMedia(index)} title="Xóa ảnh">
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Select value={promotionForm.discountType} onChange={e => setPromotionForm(f => ({ ...f, discountType: e.target.value }))}>
                  <option value="percent">Giảm theo %</option>
                  <option value="fixed">Giảm số tiền</option>
                </Select>
                <Input placeholder={promotionForm.discountType === 'percent' ? 'VD: 10' : 'VD: 50000'} value={promotionForm.discountValue} onChange={e => setPromotionForm(f => ({ ...f, discountValue: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Đơn tối thiểu" value={promotionForm.minSubtotal} onChange={e => setPromotionForm(f => ({ ...f, minSubtotal: e.target.value }))} />
                <Input placeholder="Giảm tối đa" value={promotionForm.maxDiscount} onChange={e => setPromotionForm(f => ({ ...f, maxDiscount: e.target.value }))} />
              </div>
              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3">
                <p className="mb-2 text-sm font-semibold text-indigo-900">Cách áp dụng</p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <Select value={promotionForm.applyMode} onChange={e => setPromotionForm(f => ({ ...f, applyMode: e.target.value }))}>
                    <option value="order">Toàn bill</option>
                    <option value="matching_items">Chỉ món/menu khớp phạm vi</option>
                    <option value="first_n_items">N sản phẩm đầu tiên</option>
                  </Select>
                  <Input placeholder="N sản phẩm đầu tiên, VD: 10" value={promotionForm.quantityLimit} onChange={e => setPromotionForm(f => ({ ...f, quantityLimit: e.target.value }))} />
                  <Input placeholder="Giới hạn lượt dùng" value={promotionForm.usageLimit} onChange={e => setPromotionForm(f => ({ ...f, usageLimit: e.target.value }))} />
                  <Input placeholder="Giới hạn ngân sách" value={promotionForm.budgetLimit} onChange={e => setPromotionForm(f => ({ ...f, budgetLimit: e.target.value }))} />
                  <Input placeholder="Tổng giảm tối đa / order" value={promotionForm.maxTotalDiscount} onChange={e => setPromotionForm(f => ({ ...f, maxTotalDiscount: e.target.value }))} />
                  <Input placeholder="Nhóm cộng dồn, VD: happy_hour" value={promotionForm.stackGroup} onChange={e => setPromotionForm(f => ({ ...f, stackGroup: e.target.value }))} />
                </div>
                <div className="mt-3 flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={promotionForm.stackable} onChange={e => setPromotionForm(f => ({ ...f, stackable: e.target.checked }))} /> Cho phép cộng dồn</label>
                </div>
                <p className="mt-2 text-xs text-indigo-700">Nếu không cộng dồn, hệ thống chọn khuyến mãi ưu tiên tốt nhất. Cùng nhóm cộng dồn chỉ áp dụng một khuyến mãi.</p>
              </div>
              <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3">
                <p className="mb-2 text-sm font-semibold text-gray-800">Phạm vi áp dụng</p>
                <div className="grid grid-cols-1 gap-3">
                  <label className="space-y-1 text-xs font-semibold text-gray-500">
                    Menu
                    <select multiple value={promotionForm.scopeMenuIds} onChange={e => setPromotionForm(f => ({ ...f, scopeMenuIds: selectValues(e.currentTarget.selectedOptions) }))} className="min-h-24 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500">
                      {menus.map(menu => <option key={menu.id} value={menu.id}>{pickText(menu.name)}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-gray-500">
                    Món lẻ
                    <select multiple value={promotionForm.scopeItemIds} onChange={e => setPromotionForm(f => ({ ...f, scopeItemIds: selectValues(e.currentTarget.selectedOptions) }))} className="min-h-24 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500">
                      {items.filter(item => item.type !== 'combo').map(item => <option key={item.id} value={item.id}>{pickText(item.name)} · {item.sku}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-gray-500">
                    Combo
                    <select multiple value={promotionForm.scopeComboIds} onChange={e => setPromotionForm(f => ({ ...f, scopeComboIds: selectValues(e.currentTarget.selectedOptions) }))} className="min-h-20 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500">
                      {items.filter(item => item.type === 'combo').map(item => <option key={item.id} value={item.id}>{pickText(item.name)} · {item.sku}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-gray-500">
                    Danh mục
                    <select multiple value={promotionForm.scopeCategoryIds} onChange={e => setPromotionForm(f => ({ ...f, scopeCategoryIds: selectValues(e.currentTarget.selectedOptions) }))} className="min-h-20 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500">
                      {categories.map(category => <option key={category.id} value={category.id}>{pickText(category.name)}</option>)}
                    </select>
                  </label>
                  <Input placeholder="Tag áp dụng, cách nhau bằng dấu phẩy: bestseller, lunch" value={promotionForm.scopeTags} onChange={e => setPromotionForm(f => ({ ...f, scopeTags: e.target.value }))} />
                  <div>
                    <p className="mb-2 text-xs font-semibold text-gray-500">Nguồn order</p>
                    <div className="flex flex-wrap gap-2">
                      {PROMOTION_SOURCE_OPTIONS.map(source => (
                        <button
                          key={source.value}
                          type="button"
                          onClick={() => setPromotionForm(f => ({ ...f, scopeSources: f.scopeSources.includes(source.value) ? f.scopeSources.filter(item => item !== source.value) : [...f.scopeSources, source.value] }))}
                          className={`rounded-full px-3 py-1 text-xs font-medium ${promotionForm.scopeSources.includes(source.value) ? 'bg-indigo-600 text-white' : 'bg-white text-gray-600 border border-gray-200'}`}
                        >
                          {source.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-gray-400">Để trống phạm vi = áp dụng toàn bộ.</p>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input type="datetime-local" value={promotionForm.startsAt} onChange={e => setPromotionForm(f => ({ ...f, startsAt: e.target.value }))} />
                <Input type="datetime-local" value={promotionForm.endsAt} onChange={e => setPromotionForm(f => ({ ...f, endsAt: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input type="time" value={promotionForm.timeFrom} onChange={e => setPromotionForm(f => ({ ...f, timeFrom: e.target.value }))} />
                <Input type="time" value={promotionForm.timeTo} onChange={e => setPromotionForm(f => ({ ...f, timeTo: e.target.value }))} />
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold text-gray-500">Ngày áp dụng</p>
                <div className="flex flex-wrap gap-2">
                  {MENU_DAYS.map((day, index) => {
                    const value = String(index === 6 ? 0 : index + 1);
                    return (
                      <button
                        key={day.key}
                        type="button"
                        onClick={() => setPromotionForm(f => ({ ...f, days: f.days.includes(value) ? f.days.filter(item => item !== value) : [...f.days, value] }))}
                        className={`rounded-full px-3 py-1 text-xs font-medium ${promotionForm.days.includes(value) ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-xs text-gray-400">Để trống = mọi ngày.</p>
              </div>
              <Input placeholder="Ưu tiên" value={promotionForm.priority} onChange={e => setPromotionForm(f => ({ ...f, priority: e.target.value }))} />
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={promotionForm.autoApply} onChange={e => setPromotionForm(f => ({ ...f, autoApply: e.target.checked }))} /> Tự áp dụng khi đủ điều kiện</label>
              <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={promotionForm.enabled} onChange={e => setPromotionForm(f => ({ ...f, enabled: e.target.checked }))} /> Đang bật</label>
              <div className="flex gap-2">
                <Button onClick={savePromotion} loading={saving}><Save className="w-4 h-4" /> {editingPromotionId ? 'Lưu' : 'Tạo'}</Button>
                {editingPromotionId && <Button variant="outline" onClick={resetPromotionForm}><X className="w-4 h-4" /> Huỷ</Button>}
              </div>
            </CardContent>
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader><CardTitle>Danh sách khuyến mãi</CardTitle></CardHeader>
            <CardContent>
              {!promotions.length ? <Empty message="Chưa có khuyến mãi" /> : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead><tr className="text-left text-gray-500"><th className="py-2">Ảnh</th><th>Mã</th><th>Tên</th><th>Giảm</th><th>Áp dụng</th><th>Giới hạn</th><th>Trạng thái</th><th /></tr></thead>
                    <tbody>
                      {promotions.map(row => (
                        <tr key={row.id} className="border-t">
                          <td className="py-3">
                            {row.media?.[0]?.url ? (
                              <img src={row.media[0].url} alt={pickText(row.name)} className="h-12 w-16 rounded-xl object-cover" />
                            ) : (
                              <div className="flex h-12 w-16 items-center justify-center rounded-xl bg-gray-100 text-gray-400">
                                <Upload className="h-4 w-4" />
                              </div>
                            )}
                          </td>
                          <td className="py-3 font-semibold">{row.code}</td>
                          <td>{pickText(row.name)}</td>
                          <td>{row.discountType === 'percent' ? `${Number(row.discountValue)}%` : money(row.discountValue)}</td>
                          <td className="text-gray-500">
                            <div>{PROMOTION_APPLY_MODE_LABEL[row.applyMode ?? 'order'] ?? row.applyMode}</div>
                            <div className="text-xs">Từ {money(row.minSubtotal)}{Number(row.maxDiscount ?? 0) > 0 ? ` · tối đa ${money(row.maxDiscount)}` : ''}</div>
                            {row.stackable ? <Badge variant="info" className="mt-1">Cộng dồn</Badge> : null}
                          </td>
                          <td className="text-xs text-gray-500">
                            <div>Lượt: {Number(row.usageCount ?? 0)}{Number(row.limits?.usageLimit ?? 0) > 0 ? ` / ${row.limits.usageLimit}` : ''}</div>
                            <div>Ngân sách: {money(row.budgetUsed)}{Number(row.limits?.budgetLimit ?? 0) > 0 ? ` / ${money(row.limits.budgetLimit)}` : ''}</div>
                            {Number(row.limits?.maxTotalDiscount ?? 0) > 0 && <div>Cap/order: {money(row.limits.maxTotalDiscount)}</div>}
                          </td>
                          <td><Badge variant={row.enabled ? 'success' : 'gray'}>{row.enabled ? 'Bật' : 'Tắt'}</Badge>{row.autoApply ? <Badge variant="info" className="ml-1">Auto</Badge> : null}</td>
                          <td className="text-right">
                            <Button variant="ghost" size="icon" onClick={() => editPromotion(row)}><Edit3 className="w-4 h-4" /></Button>
                            <Button variant="ghost" size="icon" onClick={() => deletePromotion(row.id)}><Trash2 className="w-4 h-4 text-red-500" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'bills' && (
        <Card>
          <CardHeader>
            <CardTitle>Bill / Dining Sessions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <Select value={billFilter.status} onChange={e => setBillFilter(f => ({ ...f, status: e.target.value }))}>
                <option value="">Tất cả bill</option>
                {DINING_SESSION_STATUSES.map(status => <option key={status} value={status}>{DINING_SESSION_LABEL[status]}</option>)}
              </Select>
              <Input type="date" value={billFilter.from} onChange={e => setBillFilter(f => ({ ...f, from: e.target.value }))} />
              <Input type="date" value={billFilter.to} onChange={e => setBillFilter(f => ({ ...f, to: e.target.value }))} />
              <Button variant="outline" onClick={() => loadRestaurantData()}><RefreshCw className="w-4 h-4" /> Lọc bill</Button>
            </div>

            {paymentTransactions.some(transaction => transaction.needsReview || ['pending', 'amount_mismatch'].includes(transaction.status)) && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-amber-900">Giao dịch QR cần tra soát</p>
                    <p className="text-xs text-amber-700">Tiền về luôn được ghi đúng số thực nhận. Thiếu, thừa, lệch nhỏ hoặc không tìm thấy bill cần nhân viên kiểm tra và ghi cách xử lý.</p>
                  </div>
                  <Badge variant="warning">{paymentTransactions.filter(transaction => transaction.needsReview).length} cần tra soát</Badge>
                </div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {paymentTransactions
                    .filter(transaction => transaction.needsReview || ['pending', 'amount_mismatch'].includes(transaction.status))
                    .sort((left, right) => Number(Boolean(right.needsReview)) - Number(Boolean(left.needsReview)))
                    .slice(0, 12)
                    .map(transaction => (
                      <div key={transaction.id} className="rounded-xl border border-amber-200 bg-white p-3 text-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-gray-900">{transaction.reference || 'Chưa gắn bill'}</p>
                            <p className="mt-1 break-all text-xs text-gray-500">{transaction.transferContent || transaction.providerTransactionId || '—'}</p>
                          </div>
                          <Badge variant={transaction.needsReview ? 'danger' : 'warning'}>{TRANSACTION_STATUS_LABEL[transaction.status] ?? transaction.status}</Badge>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg bg-gray-50 p-2">
                            <p className="text-gray-500">Cần thu lúc tiền về</p>
                            <p className="font-bold text-gray-900">{transaction.status === 'unmatched' ? '—' : money(transaction.expectedAmount, transaction.currency)}</p>
                          </div>
                          <div className="rounded-lg bg-gray-50 p-2">
                            <p className="text-gray-500">Đã nhận</p>
                            <p className="font-bold text-gray-900">{transaction.receivedAmount ? money(transaction.receivedAmount, transaction.currency) : '—'}</p>
                          </div>
                        </div>
                        {transaction.needsReview ? (
                          <Button className="mt-3 w-full" size="sm" onClick={() => resolvePaymentReview(transaction)}>
                            {transaction.status === 'unmatched' ? 'Gán bill / tra soát' : 'Đánh dấu đã tra soát'}
                          </Button>
                        ) : (
                          <Button className="mt-3 w-full" size="sm" variant="outline" onClick={() => confirmPaymentTransaction(transaction)}>
                            Xác nhận tay (đã thấy tiền trong tài khoản)
                          </Button>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}

            {!diningSessions.length ? <Empty message="Chưa có bill session" /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-gray-500">
                      <th className="py-2">Bill</th>
                      <th>Bàn/khách</th>
                      <th>Trạng thái</th>
                      <th>Tổng</th>
                      <th>Đã trả</th>
                      <th>Còn lại</th>
                      <th>Cập nhật</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {diningSessions.map(session => {
                      const remaining = Math.max(0, Number(session.total ?? 0) - Number(session.paidTotal ?? 0));
                      const overpaid = Math.max(0, Number(session.paidTotal ?? 0) - Number(session.total ?? 0));
                      return (
                        <tr key={session.id} className="border-b last:border-0">
                          <td className="py-3 font-semibold text-gray-900">{session.sessionCode}</td>
                          <td>
                            <div>{session.tableCode || session.roomNumber || 'Online'}</div>
                            <div className="text-xs text-gray-500">{session.guestName || session.guestPhone || session.metadata?.sourceApiKeyLabel || '—'}</div>
                          </td>
                          <td>
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={session.status === 'completed' ? 'success' : session.status === 'cancelled' ? 'gray' : 'info'}>{DINING_SESSION_LABEL[session.status]}</Badge>
                              <Badge variant={session.paymentStatus === 'paid' ? 'success' : session.paymentStatus === 'unpaid' ? 'gray' : 'warning'}>{PAYMENT_STATUS_LABEL[session.paymentStatus] ?? session.paymentStatus}</Badge>
                            </div>
                          </td>
                          <td>{money(session.total, session.currency)}</td>
                          <td>{money(session.paidTotal, session.currency)}</td>
                          <td className={overpaid > 0 ? 'font-semibold text-rose-700' : remaining > 0 ? 'font-semibold text-amber-700' : 'font-semibold text-emerald-700'}>
                            {overpaid > 0 ? `Thừa ${money(overpaid, session.currency)}` : money(remaining, session.currency)}
                          </td>
                          <td>{formatDate(session.updatedAt)}</td>
                          <td className="text-right">
                            <Button variant="outline" size="sm" onClick={() => openBillSession(session)}>
                              Chi tiết bill
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {['orders', 'kitchen', 'bar'].includes(tab) && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>{tab === 'kitchen' ? 'Bếp xử lý' : tab === 'bar' ? 'Bar xử lý' : 'Theo dõi order'}</CardTitle>
                {['kitchen', 'bar'].includes(tab) && (
                  <p className="mt-1 text-sm text-gray-500">Tự làm mới mỗi 15 giây · chỉ hiển thị order chưa hoàn tất/huỷ</p>
                )}
              </div>
              {['kitchen', 'bar'].includes(tab) && (
                <Badge variant="info">{visibleOrders.length} order đang mở</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
              <Select value={orderFilter.status} onChange={e => setOrderFilter(f => ({ ...f, status: e.target.value }))}>
                <option value="">Tất cả trạng thái</option>
                {ORDER_STATUSES.map(status => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
              </Select>
              {tab === 'orders' && (
                <Select value={orderFilter.station} onChange={e => setOrderFilter(f => ({ ...f, station: e.target.value }))}>
                  <option value="">Tất cả quầy</option>
                  <option value="kitchen">Bếp</option>
                  <option value="bar">Bar</option>
                </Select>
              )}
              <Input type="date" value={orderFilter.from} onChange={e => setOrderFilter(f => ({ ...f, from: e.target.value }))} />
              <Input type="date" value={orderFilter.to} onChange={e => setOrderFilter(f => ({ ...f, to: e.target.value }))} />
              <Button variant="outline" onClick={() => loadRestaurantData()} className={tab === 'orders' ? '' : 'md:col-span-2'}><RefreshCw className="w-4 h-4" /> Lọc order</Button>
            </div>
            {!visibleOrders.length ? <Empty message="Chưa có order" /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Order</th><th>Bàn/khách</th><th>Món đã gọi</th><th>Nguồn</th><th>Tổng</th><th>Ghi chú</th><th>Thời gian</th><th>Phục vụ</th><th>Thanh toán</th><th>Thao tác</th></tr></thead>
                  <tbody>
                    {groupedVisibleOrders.map(({ order, billGroupStart, billGroupSize, billGroupIndex }) => {
                      const wait = orderWaitInfo(order);
                      const nextStatus = STATION_QUICK_NEXT[order.status];
                      const isBillOrder = Boolean(order.diningSessionId);
                      const rowClass = [
                        'border-b last:border-0',
                        wait.overdue ? 'bg-red-50' : wait.warning ? 'bg-amber-50' : '',
                        isBillOrder ? 'border-l-4 border-r-4 border-indigo-300 bg-indigo-50/30' : '',
                        isBillOrder && billGroupStart ? 'border-t-4' : '',
                        isBillOrder && billGroupIndex === billGroupSize - 1 ? 'border-b-4' : '',
                      ].filter(Boolean).join(' ');
                      return (
                      <tr key={order.id} className={rowClass}>
                        <td className="py-3 font-medium text-gray-900">
                          <div>{order.orderCode}</div>
                          {['kitchen', 'bar'].includes(tab) && (
                            <Badge variant={wait.overdue ? 'danger' : wait.warning ? 'warning' : 'gray'}>
                              Chờ {wait.minutes} phút
                            </Badge>
                          )}
                        </td>
                        <td><div>{order.tableCode || order.roomNumber || 'Online'}</div><div className="text-xs text-gray-500">{order.guestName || order.guestPhone || '—'}</div></td>
                        <td className="min-w-[320px] max-w-xl">
                          {!order.items?.length ? (
                            <span className="text-xs text-gray-400">Chưa có chi tiết món</span>
                          ) : (
                            <div className="space-y-2">
                              {order.items.map(item => {
                                const optionsText = orderItemOptionsText(item);
                                return (
                                  <div key={item.id} className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                      <div>
                                        <p className="font-semibold text-gray-900">{orderItemName(item)} <span className="text-indigo-600">x{item.quantity}</span></p>
                                        <p className="text-xs text-gray-500">{money(item.unitPrice, order.currency)} / món · {money(item.lineTotal, order.currency)}</p>
                                      </div>
                                      <Badge variant={orderItemStation(item) === 'Bar' ? 'info' : 'gray'}>{orderItemStation(item)}</Badge>
                                    </div>
                                    {optionsText && <p className="mt-1 text-xs text-emerald-700">Tuỳ chọn: {optionsText}</p>}
                                    {item.note?.trim() && <p className="mt-1 text-xs text-amber-700">Ghi chú món: {item.note}</p>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td>{order.source}</td>
                        <td>{money(order.total, order.currency)}</td>
                        <td className="max-w-xs whitespace-pre-wrap text-xs text-gray-600">{order.note?.trim() || '—'}</td>
                        <td>{formatDate(order.createdAt)}</td>
                        <td>
                          <Select value={order.status} onChange={e => updateOrderStatus(order, e.target.value as FoodOrderStatus)} disabled={FINAL_ORDER_STATUSES.includes(order.status)} className="w-36">
                            {orderStatusOptions(order.status).map(status => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
                          </Select>
                          {order.status === 'draft' && (
                            // T2: order đầu tiên của bill bàn chờ staff xác nhận khách thật đang ngồi bàn.
                            <Button className="mt-1 w-36" size="sm" onClick={() => updateOrderStatus(order, 'submitted')}>Xác nhận order</Button>
                          )}
                        </td>
                        {(!isBillOrder || billGroupStart) && (
                          <td rowSpan={isBillOrder ? billGroupSize : undefined} className={isBillOrder ? 'align-middle bg-indigo-50/70' : undefined}>
                            {isBillOrder ? (
                              <button
                                type="button"
                                onClick={() => openOrderInvoice(order)}
                                className="group min-w-[150px] rounded-2xl border-2 border-indigo-300 bg-white px-3 py-2 text-left shadow-sm transition hover:border-indigo-500 hover:bg-indigo-50"
                                title="Mở hóa đơn bill gom nhiều order"
                              >
                                <div className="flex items-center gap-2">
                                  <Badge variant="info">Bill</Badge>
                                  <span className="text-xs font-semibold text-indigo-700">{PAYMENT_STATUS_LABEL[order.paymentStatus ?? 'unpaid'] ?? order.paymentStatus}</span>
                                </div>
                                <p className="mt-1 font-mono text-xs font-semibold text-indigo-900">{order.metadata?.diningSessionCode || order.diningSessionId}</p>
                                <p className="mt-0.5 text-[11px] text-indigo-500 group-hover:text-indigo-700">Gồm {billGroupSize} order · xem/in bill</p>
                              </button>
                            ) : (
                              <div className="space-y-1">
                                {/* Chỉ order cũ không gắn bill mới sửa tay được; order thuộc bill thanh toán ở tab Bills. */}
                                <Select value={order.paymentStatus ?? 'unpaid'} onChange={e => updateOrderPaymentStatus(order, e.target.value as FoodOrderPaymentStatus)} className="w-40">
                                  {PAYMENT_STATUSES.map(status => <option key={status} value={status}>{PAYMENT_STATUS_LABEL[status]}</option>)}
                                </Select>
                                {(order.paymentMethod || order.paymentReference) && (
                                  <p className="text-xs text-gray-500">
                                    {order.paymentMethod ? PAYMENT_METHOD_LABEL[order.paymentMethod] : ''}
                                    {order.paymentReference ? ` · ${order.paymentReference}` : ''}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                        <td>
                          <div className="flex flex-wrap gap-2">
                            {['kitchen', 'bar'].includes(tab) && nextStatus && (
                              <Button variant="outline" size="sm" onClick={() => quickAdvanceOrder(order)}>
                                {STATUS_LABEL[nextStatus]}
                              </Button>
                            )}
                            <Button variant="outline" size="sm" onClick={() => openOrderTimeline(order)}>
                              <History className="w-4 h-4" /> Timeline
                            </Button>
                            {(!isBillOrder || billGroupStart) && (
                              <Button variant="outline" size="sm" onClick={() => openOrderInvoice(order)}>
                                <Printer className="w-4 h-4" /> {isBillOrder ? 'In bill' : 'In hóa đơn'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'reports' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Card className="md:col-span-3">
            <CardHeader><CardTitle>Khoảng thời gian báo cáo</CardTitle></CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto]">
                <Input type="date" value={orderFilter.from} onChange={e => setOrderFilter(f => ({ ...f, from: e.target.value }))} />
                <Input type="date" value={orderFilter.to} onChange={e => setOrderFilter(f => ({ ...f, to: e.target.value }))} />
                <Button variant="outline" onClick={() => loadRestaurantData()}><RefreshCw className="w-4 h-4" /> Lọc báo cáo</Button>
              </div>
            </CardContent>
          </Card>
          <Card><CardHeader><CardTitle>Tổng order</CardTitle></CardHeader><CardContent><p className="text-3xl font-bold text-gray-900">{report?.totalOrders ?? 0}</p></CardContent></Card>
          <Card>
            <CardHeader><CardTitle>Tiền thực thu</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="text-3xl font-bold text-emerald-600">{money(report?.totalRevenue ?? 0)}</p>
              <div className="flex justify-between"><span className="text-gray-500">Đã thu</span><span>{money(report?.payments?.collected ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Đã hoàn</span><span>{money(report?.payments?.refunded ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Điều chỉnh tolerance</span><span>{money(report?.payments?.adjustments ?? 0)}</span></div>
              {Object.entries(report?.payments?.byMethod ?? {}).map(([method, amount]) => (
                <div key={method} className="flex justify-between text-xs"><span className="text-gray-500">{PAYMENT_METHOD_LABEL[method as FoodOrderPaymentMethod] ?? method}</span><span>{money(amount)}</span></div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Doanh thu theo bill</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Số bill</span><span>{report?.billing?.billCount ?? 0}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Tiền món (sau giảm giá)</span><span>{money(report?.billing?.foodNet ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Phí phục vụ</span><span>{money(report?.billing?.serviceChargeTotal ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">VAT</span><span>{money(report?.billing?.vatTotal ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Làm tròn</span><span>{money(report?.billing?.roundingTotal ?? 0)}</span></div>
              <div className="flex justify-between font-semibold"><span>Tổng bill</span><span>{money(report?.billing?.billedTotal ?? 0)}</span></div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Theo trạng thái</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {Object.entries(report?.byStatus ?? {}).map(([status, count]) => (
                <div key={status} className="flex items-center justify-between text-sm"><span>{STATUS_LABEL[status as FoodOrderStatus] ?? status}</span><Badge variant="gray">{count}</Badge></div>
              ))}
            </CardContent>
          </Card>
          <Card className="md:col-span-3">
            <CardHeader><CardTitle>Báo cáo theo món</CardTitle></CardHeader>
            <CardContent>
              {!report?.itemSales?.length ? <Empty message="Chưa có dữ liệu món đã bán" /> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-gray-500">
                        <th className="py-2">Món</th>
                        <th>Số lượng bán</th>
                        <th>Số order</th>
                        <th>Doanh thu</th>
                        <th>Bestseller</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.itemSales.map(row => {
                        const item = items.find(current => current.id === row.itemId);
                        const isBestseller = Boolean(item?.tags?.includes('bestseller'));
                        return (
                          <tr key={row.itemId} className="border-b last:border-0">
                            <td className="py-3">
                              <div className="font-semibold text-gray-900">{pickText(row.name)}</div>
                              <div className="text-xs text-gray-500">{row.sku || item?.sku || row.itemId}</div>
                            </td>
                            <td className="font-semibold text-gray-900">{row.quantity}</td>
                            <td>{row.orderCount}</td>
                            <td>{money(row.revenue)}</td>
                            <td>
                              {item ? (
                                <Button variant={isBestseller ? 'outline' : 'success'} size="sm" onClick={() => toggleItemBestseller(item, !isBestseller)} disabled={saving}>
                                  {isBestseller ? 'Gỡ bestseller' : 'Gán bestseller'}
                                </Button>
                              ) : (
                                <span className="text-xs text-gray-400">Không tìm thấy món</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {billSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Bill {billSession.sessionCode}</h2>
                <p className="text-sm text-gray-500">{billSession.tableCode || billSession.roomNumber || 'Online'} · {formatDate(billSession.createdAt)}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setBillSession(null)}><X className="w-4 h-4" /></Button>
            </div>

            {billSessionLoading ? <div className="flex justify-center py-10"><Spinner /></div> : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm md:grid-cols-4">
                  <div><span className="text-gray-500">Trạng thái:</span><p className="font-bold">{DINING_SESSION_LABEL[billSession.status]}</p></div>
                  <div><span className="text-gray-500">Thanh toán:</span><p className="font-bold">{PAYMENT_STATUS_LABEL[billSession.paymentStatus] ?? billSession.paymentStatus}</p></div>
                  <div><span className="text-gray-500">Tổng bill:</span><p className="font-bold">{money(billSession.total, billSession.currency)}</p></div>
                  <div>
                    <span className="text-gray-500">{(billSession.balance?.overpaid ?? 0) > 0 ? 'Thừa:' : 'Còn lại:'}</span>
                    <p className={`font-bold ${(billSession.balance?.overpaid ?? 0) > 0 ? 'text-rose-700' : 'text-amber-700'}`}>
                      {money((billSession.balance?.overpaid ?? 0) > 0 ? billSession.balance!.overpaid : Math.max(0, Number(billSession.total ?? 0) - Number(billSession.paidTotal ?? 0)), billSession.currency)}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-gray-200 p-4 text-sm">
                  <div className="flex justify-between py-0.5"><span className="text-gray-500">Tiền món</span><span>{money(billSession.subtotal, billSession.currency)}</span></div>
                  {Number(billSession.discountTotal ?? 0) > 0 && <div className="flex justify-between py-0.5"><span className="text-gray-500">Giảm giá</span><span>-{money(billSession.discountTotal, billSession.currency)}</span></div>}
                  {Number(billSession.serviceChargeTotal ?? 0) > 0 && (
                    <div className="flex justify-between py-0.5"><span className="text-gray-500">Phí phục vụ ({billSession.billingSnapshot?.serviceChargePercent ?? 0}%)</span><span>{money(billSession.serviceChargeTotal ?? 0, billSession.currency)}</span></div>
                  )}
                  {Number(billSession.vatTotal ?? 0) > 0 && (
                    <div className="flex justify-between py-0.5">
                      <span className="text-gray-500">VAT ({billSession.billingSnapshot?.vatPercent ?? 0}%){billSession.billingSnapshot?.pricesIncludeVat ? ' – đã gồm trong giá' : ''}</span>
                      <span>{money(billSession.vatTotal ?? 0, billSession.currency)}</span>
                    </div>
                  )}
                  {Number(billSession.roundingTotal ?? 0) !== 0 && <div className="flex justify-between py-0.5"><span className="text-gray-500">Làm tròn</span><span>{money(billSession.roundingTotal ?? 0, billSession.currency)}</span></div>}
                  <div className="flex justify-between border-t pt-1 font-semibold"><span>Tổng bill</span><span>{money(billSession.total, billSession.currency)}</span></div>
                  <div className="flex justify-between py-0.5"><span className="text-gray-500">Đã thanh toán</span><span>{money(billSession.paidTotal, billSession.currency)}</span></div>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  {!['completed', 'cancelled'].includes(billSession.status) && (
                    <Button variant="outline" onClick={() => addBillPayment(billSession)}>Thêm thanh toán</Button>
                  )}
                  {Number(billSession.paidTotal ?? 0) > 0 && (
                    <Button variant="outline" onClick={() => refundBill(billSession)}>Hoàn tiền</Button>
                  )}
                  {billSession.paymentStatus === 'paid' && !['completed', 'cancelled'].includes(billSession.status) && (
                    <Button onClick={() => completeBillSession(billSession)}>Hoàn thành bill</Button>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 font-semibold text-gray-900">Các lần gọi món</h3>
                  <div className="space-y-3">
                    {(billSession.orders ?? []).map((order, index) => (
                      <div key={order.id} className="rounded-2xl border border-gray-200 p-4">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-gray-900">Lần gọi món #{index + 1} · {order.orderCode}</p>
                            <p className="text-xs text-gray-500">{formatDate(order.createdAt)} · {STATUS_LABEL[order.status] ?? order.status}</p>
                          </div>
                          <span className="font-semibold text-indigo-700">{money(order.total, order.currency)}</span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                          {(order.items ?? []).map(item => (
                            <div key={item.id} className="rounded-xl bg-gray-50 px-3 py-2 text-sm">
                              <div className="flex justify-between gap-2">
                                <span className="font-medium">{orderItemName(item)} x{item.quantity}</span>
                                <span>{money(item.lineTotal ?? item.unitPrice ?? 0, order.currency)}</span>
                              </div>
                              {orderItemOptionsText(item) && <p className="mt-1 text-xs text-emerald-700">{orderItemOptionsText(item)}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <h3 className="mb-2 font-semibold text-gray-900">Thanh toán</h3>
                    {!(billSession.payments?.length) ? <Empty message="Chưa có thanh toán" /> : (
                      <div className="space-y-2">
                        {billSession.payments.map(payment => (
                          <div key={payment.id} className="rounded-xl border border-gray-200 px-3 py-2 text-sm">
                            <div className="flex justify-between gap-2">
                              <span>
                                <Badge variant={payment.kind === 'refund' ? 'danger' : payment.kind === 'adjustment' ? 'gray' : 'success'}>{PAYMENT_KIND_LABEL[payment.kind ?? 'payment']}</Badge>{' '}
                                {PAYMENT_METHOD_LABEL[payment.method] ?? payment.method}{payment.reference ? ` · ${payment.reference}` : ''}
                              </span>
                              <strong className={Number(payment.amount) < 0 ? 'text-rose-700' : ''}>{money(payment.amount, payment.currency)}</strong>
                            </div>
                            <p className="text-xs text-gray-500">{formatDate(payment.createdAt)} · {payment.actor || '—'}{payment.note ? ` · ${payment.note}` : ''}</p>
                            {payment.kind !== 'refund' && !payment.metadata?.voidedByPaymentId && (
                              <button type="button" className="mt-1 text-xs font-medium text-rose-600 hover:underline" onClick={() => refundBill(billSession, payment)}>
                                Huỷ khoản này
                              </button>
                            )}
                            {payment.metadata?.voidedByPaymentId && <p className="mt-1 text-xs text-rose-600">Đã huỷ</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-2 font-semibold text-gray-900">Timeline bill</h3>
                    {!(billSession.events?.length) ? <Empty message="Chưa có event" /> : (
                      <div className="space-y-2">
                        {billSession.events.map(event => (
                          <div key={event.id} className="rounded-xl border border-gray-200 px-3 py-2 text-sm">
                            <div className="flex justify-between gap-2">
                              <strong>{event.event}</strong>
                              <span className="text-xs text-gray-500">{formatDate(event.createdAt)}</span>
                            </div>
                            <p className="text-xs text-gray-500">Actor: {event.actor || 'system'}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {billPaymentModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Thêm thanh toán bill</h2>
                <p className="text-sm text-gray-500">
                  {billPaymentModal.sessionCode} · Còn lại {money(Math.max(0, Number(billPaymentModal.total ?? 0) - Number(billPaymentModal.paidTotal ?? 0)), billPaymentModal.currency)}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setBillPaymentModal(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Số tiền thanh toán</label>
                <Input
                  type="number"
                  value={billPaymentForm.amount}
                  onChange={e => setBillPaymentForm(form => ({ ...form, amount: e.target.value }))}
                  placeholder="VD: 250000"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Phương thức thanh toán</label>
                <Select
                  value={billPaymentForm.method}
                  onChange={e => setBillPaymentForm(form => ({ ...form, method: e.target.value as FoodOrderPaymentMethod }))}
                >
                  {PAYMENT_METHODS.map(method => (
                    <option key={method} value={method}>{PAYMENT_METHOD_LABEL[method]}</option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Mã giao dịch / tham chiếu</label>
                <Input
                  value={billPaymentForm.reference}
                  onChange={e => setBillPaymentForm(form => ({ ...form, reference: e.target.value }))}
                  placeholder="VD: QR ref, room charge, mã chuyển khoản..."
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Ghi chú</label>
                <textarea
                  value={billPaymentForm.note}
                  onChange={e => setBillPaymentForm(form => ({ ...form, note: e.target.value }))}
                  rows={2}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  placeholder="Ghi chú nội bộ nếu có"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setBillPaymentModal(null)}>Huỷ</Button>
              <Button onClick={submitBillPayment}>Lưu thanh toán</Button>
            </div>
          </div>
        </div>
      )}

      {timelineOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900">
                  <History className="h-5 w-5 text-indigo-600" /> Timeline {timelineOrder.orderCode}
                </h2>
                <p className="text-sm text-gray-500">
                  {timelineOrder.tableCode || timelineOrder.roomNumber || 'Online'} · {money(timelineOrder.total, timelineOrder.currency)}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setTimelineOrder(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm md:grid-cols-3">
              <div><span className="text-gray-500">Phục vụ:</span> <strong>{STATUS_LABEL[timelineOrder.status] ?? timelineOrder.status}</strong></div>
              <div><span className="text-gray-500">Thanh toán:</span> <strong>{PAYMENT_STATUS_LABEL[timelineOrder.paymentStatus ?? 'unpaid']}</strong></div>
              <div><span className="text-gray-500">Method:</span> <strong>{timelineOrder.paymentMethod ? PAYMENT_METHOD_LABEL[timelineOrder.paymentMethod] : '—'}</strong></div>
              {timelineOrder.paymentReference && <div className="md:col-span-3"><span className="text-gray-500">Mã giao dịch:</span> {timelineOrder.paymentReference}</div>}
            </div>

            {timelineLoading ? (
              <div className="flex justify-center py-10"><Spinner /></div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-emerald-900">Tạo order</p>
                    <span className="text-xs text-emerald-700">{formatDate(timelineOrder.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm text-emerald-800">
                    Nguồn: {timelineOrder.source} · {timelineOrder.metadata?.sourceApiKeyLabel ?? timelineOrder.metadata?.sourceApiKeyId ?? '—'}
                  </p>
                </div>
                {!(timelineOrder.statusLogs?.length) ? (
                  <Empty message="Chưa có log thay đổi trạng thái" />
                ) : timelineOrder.statusLogs
                  .slice()
                  .sort((left, right) => (parseApiDate(right.createdAt)?.getTime() ?? 0) - (parseApiDate(left.createdAt)?.getTime() ?? 0))
                  .map(log => {
                    const isPayment = log.fromStatus?.startsWith('payment:') || log.toStatus?.startsWith('payment:');
                    return (
                      <div key={log.id} className={`rounded-2xl border p-4 ${isPayment ? 'border-sky-200 bg-sky-50' : 'border-gray-200 bg-white'}`}>
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={isPayment ? 'info' : 'gray'}>{isPayment ? 'Thanh toán' : 'Phục vụ'}</Badge>
                              <p className="font-semibold text-gray-900">
                                {timelineStatusLabel(log.fromStatus)} â†’ {timelineStatusLabel(log.toStatus)}
                              </p>
                            </div>
                            <p className="mt-1 text-sm text-gray-600">{log.note || '—'}</p>
                            <p className="mt-1 text-xs text-gray-400">Actor: {log.actor || 'system'}</p>
                          </div>
                          <span className="text-xs text-gray-500">{formatDate(log.createdAt)}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <Button variant="outline" onClick={() => setTimelineOrder(null)}>Đóng</Button>
            </div>
          </div>
        </div>
      )}

      {paymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Cập nhật thanh toán</h2>
                <p className="text-sm text-gray-500">
                  {paymentModal.order.orderCode} · {PAYMENT_STATUS_LABEL[paymentModal.order.paymentStatus ?? 'unpaid']} → {PAYMENT_STATUS_LABEL[paymentModal.paymentStatus]}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setPaymentModal(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="space-y-4">
              {['partially_paid', 'paid', 'refunded'].includes(paymentModal.paymentStatus) && (
                <>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Phương thức thanh toán</label>
                    <Select
                      value={paymentForm.method}
                      onChange={e => setPaymentForm(form => ({ ...form, method: e.target.value as FoodOrderPaymentMethod }))}
                    >
                      {PAYMENT_METHODS.map(method => (
                        <option key={method} value={method}>{PAYMENT_METHOD_LABEL[method]}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Mã giao dịch / mã chuyển khoản / ghi nợ phòng</label>
                    <Input
                      value={paymentForm.reference}
                      onChange={e => setPaymentForm(form => ({ ...form, reference: e.target.value }))}
                      placeholder="VD: GD123456, Room 402, QR ref..."
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Ghi chú thanh toán riêng</label>
                    <textarea
                      value={paymentForm.paymentNote}
                      onChange={e => setPaymentForm(form => ({ ...form, paymentNote: e.target.value }))}
                      rows={2}
                      className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                      placeholder="VD: khách chuyển khoản thiếu 10.000đ, ghi nợ phòng..."
                    />
                  </div>
                </>
              )}
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Ghi chú chuyển trạng thái</label>
                <textarea
                  value={paymentForm.note}
                  onChange={e => setPaymentForm(form => ({ ...form, note: e.target.value }))}
                  rows={2}
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  placeholder="Ghi chú nội bộ cho timeline"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setPaymentModal(null)}>Huỷ</Button>
              <Button onClick={submitPaymentUpdate}>Lưu thanh toán</Button>
            </div>
          </div>
        </div>
      )}

      {billInvoiceSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Hóa đơn bill {billInvoiceSession.sessionCode}</h2>
                <p className="text-sm text-gray-500">{selectedHotel?.name || hotelSlug} · {formatDate(billInvoiceSession.createdAt)}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setBillInvoiceSession(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4 text-sm text-gray-700 md:grid-cols-3">
              <div><span className="text-gray-500">Bàn/Phòng:</span> <strong>{billInvoiceSession.tableCode || billInvoiceSession.roomNumber || 'Online'}</strong></div>
              <div><span className="text-gray-500">Khách:</span> <strong>{billInvoiceSession.guestName || billInvoiceSession.guestPhone || '—'}</strong></div>
              <div><span className="text-gray-500">Nguồn:</span> <strong>{billInvoiceSession.source}</strong></div>
              <div><span className="text-gray-500">Trạng thái bill:</span> <strong>{DINING_SESSION_LABEL[billInvoiceSession.status] ?? billInvoiceSession.status}</strong></div>
              <div><span className="text-gray-500">Thanh toán:</span> <strong>{PAYMENT_STATUS_LABEL[billInvoiceSession.paymentStatus] ?? billInvoiceSession.paymentStatus}</strong></div>
              <div><span className="text-gray-500">Số order:</span> <strong>{billInvoiceSession.orders?.length ?? 0}</strong></div>
            </div>

            <div className="mt-4 space-y-3">
              {(billInvoiceSession.orders ?? []).map(order => (
                <div key={order.id} className="rounded-2xl border border-gray-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 px-4 py-3">
                    <div>
                      <p className="font-semibold text-gray-900">{order.orderCode}</p>
                      <p className="text-xs text-gray-500">{formatDate(order.createdAt)} · {STATUS_LABEL[order.status] ?? order.status}</p>
                    </div>
                    <div className="text-right text-sm font-semibold text-gray-900">{money(order.total, order.currency)}</div>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {order.items?.map(item => {
                      const optionsText = orderItemOptionsText(item);
                      return (
                        <div key={item.id} className="grid grid-cols-[1fr_auto] gap-3 px-4 py-3 text-sm">
                          <div>
                            <p className="font-semibold text-gray-900">{orderItemName(item)} <span className="text-indigo-600">x{item.quantity}</span></p>
                            {optionsText && <p className="mt-1 text-xs text-emerald-700">Tuỳ chọn: {optionsText}</p>}
                            {item.note?.trim() && <p className="mt-1 text-xs text-amber-700">Ghi chú: {item.note}</p>}
                          </div>
                          <div className="text-right font-semibold">{money(item.lineTotal, billInvoiceSession.currency)}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="ml-auto mt-4 w-full max-w-xs rounded-2xl bg-gray-50 p-4 text-sm">
              <div className="flex justify-between py-1"><span>Tạm tính</span><strong>{money(billInvoiceSession.subtotal, billInvoiceSession.currency)}</strong></div>
              <div className="flex justify-between py-1"><span>Giảm giá</span><strong>{money(billInvoiceSession.discountTotal, billInvoiceSession.currency)}</strong></div>
              {Number(billInvoiceSession.serviceChargeTotal ?? 0) > 0 && <div className="flex justify-between py-1"><span>Phí phục vụ ({billInvoiceSession.billingSnapshot?.serviceChargePercent ?? 0}%)</span><strong>{money(billInvoiceSession.serviceChargeTotal ?? 0, billInvoiceSession.currency)}</strong></div>}
              {Number(billInvoiceSession.vatTotal ?? 0) > 0 && <div className="flex justify-between py-1"><span>VAT ({billInvoiceSession.billingSnapshot?.vatPercent ?? 0}%){billInvoiceSession.billingSnapshot?.pricesIncludeVat ? ' – đã gồm' : ''}</span><strong>{money(billInvoiceSession.vatTotal ?? 0, billInvoiceSession.currency)}</strong></div>}
              {Number(billInvoiceSession.roundingTotal ?? 0) !== 0 && <div className="flex justify-between py-1"><span>Làm tròn</span><strong>{money(billInvoiceSession.roundingTotal ?? 0, billInvoiceSession.currency)}</strong></div>}
              <div className="flex justify-between py-1"><span>Đã thanh toán</span><strong>{money(billInvoiceSession.paidTotal, billInvoiceSession.currency)}</strong></div>
              <div className="mt-2 flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-900"><span>Tổng cộng</span><span>{money(billInvoiceSession.total, billInvoiceSession.currency)}</span></div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setBillInvoiceSession(null)}>Đóng</Button>
              <Button onClick={() => printDiningBill(billInvoiceSession)}><Printer className="w-4 h-4" /> In bill</Button>
            </div>
          </div>
        </div>
      )}

      {billOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Hóa đơn {billOrder.orderCode}</h2>
                <p className="text-sm text-gray-500">{selectedHotel?.name || hotelSlug} · {formatDate(billOrder.createdAt)}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setBillOrder(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700 md:grid-cols-2">
              <div><span className="text-gray-500">Bàn/Phòng:</span> <strong>{billOrder.tableCode || billOrder.roomNumber || 'Online'}</strong></div>
              <div><span className="text-gray-500">Khách:</span> <strong>{billOrder.guestName || billOrder.guestPhone || '—'}</strong></div>
              <div><span className="text-gray-500">Nguồn:</span> <strong>{billOrder.source}</strong></div>
              <div><span className="text-gray-500">Trạng thái:</span> <strong>{STATUS_LABEL[billOrder.status] ?? billOrder.status}</strong></div>
              <div><span className="text-gray-500">Thanh toán:</span> <strong>{PAYMENT_STATUS_LABEL[billOrder.paymentStatus ?? 'unpaid'] ?? billOrder.paymentStatus ?? 'unpaid'}</strong></div>
              <div><span className="text-gray-500">Phương thức:</span> <strong>{billOrder.paymentMethod ? PAYMENT_METHOD_LABEL[billOrder.paymentMethod] : '—'}</strong></div>
              <div><span className="text-gray-500">Mã giao dịch:</span> <strong>{billOrder.paymentReference || '—'}</strong></div>
              {billOrder.paymentNote?.trim() && <div className="md:col-span-2"><span className="text-gray-500">Ghi chú thanh toán:</span> {billOrder.paymentNote}</div>}
              {billOrder.note?.trim() && <div className="md:col-span-2"><span className="text-gray-500">Ghi chú:</span> {billOrder.note}</div>}
            </div>

            <div className="mt-4 overflow-x-auto rounded-2xl border border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-gray-500">
                  <tr><th className="px-4 py-3">Món</th><th className="px-4 py-3 text-center">SL</th><th className="px-4 py-3 text-right">Đơn giá</th><th className="px-4 py-3 text-right">Thành tiền</th></tr>
                </thead>
                <tbody>
                  {!billOrder.items?.length ? (
                    <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-400">Chưa có chi tiết món</td></tr>
                  ) : billOrder.items.map(item => {
                    const optionsText = orderItemOptionsText(item);
                    return (
                      <tr key={item.id} className="border-t border-gray-100">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-gray-900">{orderItemName(item)}</p>
                          {optionsText && <p className="mt-1 text-xs text-emerald-700">Tuỳ chọn: {optionsText}</p>}
                          {item.note?.trim() && <p className="mt-1 text-xs text-amber-700">Ghi chú: {item.note}</p>}
                        </td>
                        <td className="px-4 py-3 text-center">{item.quantity}</td>
                        <td className="px-4 py-3 text-right">{money(item.unitPrice, billOrder.currency)}</td>
                        <td className="px-4 py-3 text-right font-semibold">{money(item.lineTotal, billOrder.currency)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="ml-auto mt-4 w-full max-w-xs rounded-2xl bg-gray-50 p-4 text-sm">
              <div className="flex justify-between py-1"><span>Tạm tính</span><strong>{money(billOrder.subtotal, billOrder.currency)}</strong></div>
              <div className="flex justify-between py-1"><span>Giảm giá</span><strong>{money(billOrder.discountTotal, billOrder.currency)}</strong></div>
              <div className="mt-2 flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-900"><span>Tổng cộng</span><span>{money(billOrder.total, billOrder.currency)}</span></div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => setBillOrder(null)}>Đóng</Button>
              <Button onClick={() => printBill(billOrder)}><Printer className="w-4 h-4" /> In hóa đơn</Button>
            </div>
          </div>
        </div>
      )}

      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">QR đặt món</h2>
                <p className="text-sm text-gray-500">{qrModal.table.label} · {qrModal.table.tableCode}</p>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setQrModal(null)}><X className="w-4 h-4" /></Button>
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-4">
              <img src={qrModal.dataUrl} alt={`QR ${qrModal.table.tableCode}`} className="mx-auto h-72 w-72" />
            </div>
            <p className="mt-3 break-all rounded-xl bg-gray-50 p-3 font-mono text-xs text-gray-600">{qrModal.url}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => copyText(qrModal.url)}><Copy className="w-4 h-4" /> Copy URL</Button>
              <Button variant="outline" onClick={downloadQr}><Download className="w-4 h-4" /> Tải PNG</Button>
              <a href={qrModal.url} target="_blank" rel="noreferrer" className="col-span-2 inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                <ExternalLink className="w-4 h-4" /> Mở trang đặt món
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
