import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, CheckCircle2, ChefHat, ChevronLeft, ChevronRight, Clock, Minus, Plus, RefreshCw, Search, ShoppingCart, Sparkles, Table2, Tag, Trash2, Utensils } from 'lucide-react';
import { Badge, Button, Card, Input, Textarea, cn } from '@hospitality/ui';
import {
  DEFAULT_ROOM_NUMBER,
  DEFAULT_TABLE_CODE,
  RUNTIME_APP_KEY,
  RUNTIME_HOTEL_ID,
  RUNTIME_LANG,
  RUNTIME_SESSION_ID,
  RUNTIME_SOURCE,
  RUNTIME_SOURCE_TABLET_LABEL,
  type ApiKeyRoomContext,
  type DiningSession,
  type FoodItem,
  type FoodMenu,
  type FoodOrder,
  type FoodPromotion,
  type RestaurantTable,
  type VietqrPaymentRequest,
  restaurantApi,
  setGuestToken,
  waitForTableQr,
} from './api/client';

type CartLine = {
  key: string;
  item: FoodItem;
  menuId?: string;
  menuName?: string;
  priceOverride?: string;
  quantity: number;
  note?: string;
  options: Record<string, any>;
};

type Toast = { type: 'success' | 'error'; message: string };
type Lang = 'vi' | 'en';
type ModifierOption = { value: string; label?: string | Record<string, string>; priceDelta?: number | string; default?: boolean };
type ModifierGroup = { key: string; label?: string | Record<string, string>; type?: 'single' | 'multi'; required?: boolean; options?: ModifierOption[] };
const APP_KEY = 'food_order';

const TAG_LABELS: Record<string, string> = {
  bestseller: 'Bán chạy',
  recommended: 'Nên chọn',
  chef_pick: 'Bếp khuyên dùng',
  spicy: 'Cay',
  vegetarian: 'Chay',
};
const TAG_LABELS_EN: Record<string, string> = {
  bestseller: 'Bestseller',
  recommended: 'Recommended',
  chef_pick: 'Chef pick',
  spicy: 'Spicy',
  vegetarian: 'Vegetarian',
};
const ORDER_STATUS_LABEL: Record<string, string> = {
  draft: 'Chờ nhân viên xác nhận',
  submitted: 'Mới gửi',
  accepted: 'Đã nhận',
  preparing: 'Đang chuẩn bị',
  ready: 'Sẵn sàng',
  served: 'Đã phục vụ',
  completed: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};
const ORDER_STATUS_LABEL_EN: Record<string, string> = {
  draft: 'Waiting for staff confirmation',
  submitted: 'Submitted',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
const PAYMENT_STATUS_LABEL: Record<string, string> = {
  unpaid: 'Chưa thanh toán',
  partially_paid: 'Thanh toán một phần',
  paid: 'Đã thanh toán',
  refunded: 'Đã hoàn tiền',
  voided: 'Huỷ thanh toán',
};
const PAYMENT_STATUS_LABEL_EN: Record<string, string> = {
  unpaid: 'Unpaid',
  partially_paid: 'Partially paid',
  paid: 'Paid',
  refunded: 'Refunded',
  voided: 'Voided',
};

const UI_TEXT = {
  vi: {
    title: 'Đặt món tại bàn',
    subtitle: 'Chọn món từ menu đang phục vụ, nhà hàng sẽ nhận order ngay.',
    table: 'Bàn',
    orderNow: 'Order ngay',
    lastOrder: 'Order gần nhất',
    chooseMenu: 'Chọn menu',
    noMenu: 'Chưa có menu',
    defaultMenu: 'mặc định',
    serviceWindow: 'Khung giờ',
    noServiceWindow: 'Không giới hạn giờ',
    searchPlaceholder: 'Tìm món, combo, tag...',
    menuTab: 'Thực đơn',
    promotionsTab: 'Khuyến mãi',
    activePromotions: 'Khuyến mãi đang áp dụng',
    otherPromotions: 'Khuyến mãi khác',
    noPromotions: 'Hiện chưa có khuyến mãi đang bật.',
    currentTime: 'Thời gian hiện tại',
    applyingNow: 'Đang được áp dụng tại thời điểm mở app',
    notApplyingNow: 'Chưa áp dụng tại thời điểm này',
    applyPeriod: 'Thời gian áp dụng',
    applyDays: 'Ngày áp dụng',
    applyHours: 'Giờ áp dụng',
    everyDay: 'Mọi ngày',
    noLimit: 'Không giới hạn',
    autoApplyPromo: 'Tự áp dụng khi đủ điều kiện',
    minBill: 'Đơn từ',
    maxDiscount: 'Giảm tối đa',
    promotionLower: 'khuyến mãi',
    serviceCharge: 'Phí phục vụ',
    vat: 'VAT',
    vatIncluded: 'đã gồm trong giá',
    rounding: 'Làm tròn',
    paidAmount: 'Đã trả',
    overpaid: 'Trả dư, nhân viên sẽ hoàn lại',
    all: 'Tất cả',
    noActiveMenu: 'Chưa có menu đang áp dụng cho khách sạn này.',
    soldOut: 'Hết món',
    fallbackDescription: 'Món ngon được nhà hàng chuẩn bị trong ngày.',
    includes: 'Gồm',
    hasOptions: 'Có lựa chọn size/topping',
    saving: 'Tiết kiệm',
    add: 'Thêm',
    unavailable: 'Hết',
    cartTitle: 'Giỏ món',
    selectedItems: 'món đã chọn',
    emptyCart: 'Chưa có món nào trong giỏ.',
    fromMenu: 'Từ menu',
    recommendations: 'Gợi ý đi kèm',
    yourOrder: 'Order của bạn',
    online: 'Online',
    bill: 'Bill',
    totalBill: 'Tổng bill',
    refresh: 'Làm mới',
    status: 'Trạng thái',
    payment: 'Thanh toán',
    vietqrTitle: 'Thanh toán VietQR',
    vietqrHint: 'Quét mã bằng app ngân hàng và giữ đúng nội dung chuyển khoản.',
    transferContent: 'Nội dung CK',
    account: 'Tài khoản',
    note: 'Ghi chú',
    otherItems: 'món khác',
    cancelOrder: 'Huỷ order',
    cancelling: 'Đang huỷ...',
    autoUpdate: 'Hệ thống tự cập nhật trạng thái mỗi 10 giây.',
    fulfillment: 'Nhận món',
    dineIn: 'Ăn tại nhà hàng',
    roomDelivery: 'Giao lên phòng',
    roomPlaceholder: 'Số phòng',
    guestName: 'Tên khách',
    guestPhone: 'SĐT',
    notePlaceholder: 'Ghi chú chung: ít cay, dị ứng...',
    estimatedTotal: 'Tổng tạm tính',
    submitOrder: 'Gửi order',
    snapshotNote: 'Giá và món được lưu snapshot tại thời điểm đặt để không bị ảnh hưởng khi nhà hàng cập nhật menu.',
    language: 'Ngôn ngữ',
    loadOrderError: 'Không tải được trạng thái order.',
    loadBillError: 'Không tải được bill.',
    cancelReasonPrompt: 'Lý do huỷ order (có thể để trống)',
    cancelSuccess: 'Đã huỷ order',
    cancelError: 'Không huỷ được order. Có thể nhà hàng đã nhận xử lý.',
    loadMenuError: 'Không tải được menu. Vui lòng thử lại.',
    tableNotFound: 'Không tìm thấy bàn đang hoạt động.',
    tableCheckError: 'Không kiểm tra được mã bàn.',
    soldOutToast: 'Món này hiện đã hết. Vui lòng chọn món khác.',
    emptyCartToast: 'Bạn chưa chọn món nào.',
    roomRequiredToast: 'Vui lòng nhập số phòng để nhà hàng giao món.',
    submitSuccess: 'Đã gửi order',
    submitSuccessSuffix: 'Nhà hàng sẽ xử lý ngay.',
    submitError: 'Không gửi được order. Vui lòng thử lại.',
    itemsUnavailableToast: 'Một số món đã hết hoặc ngoài giờ phục vụ. Vui lòng tải lại menu và chọn lại.',
    tableNotFoundToast: 'Không tìm thấy bàn này. Vui lòng kiểm tra mã bàn hoặc gọi nhân viên.',
    tableNotOpenToast: 'Bàn chưa được mở. Vui lòng gọi nhân viên để mở bàn trước khi gọi món.',
    tableQrInvalidToast: 'Mã QR bàn đã hết hiệu lực. Vui lòng quét lại mã trên bàn hoặc gọi nhân viên.',
    awaitingConfirmationHint: 'Nhân viên sẽ đến xác nhận order đầu tiên, sau đó món được chuyển vào bếp.',
    optionRequiredToast: 'Vui lòng chọn',
    optionInvalidToast: 'Lựa chọn của món không còn hợp lệ. Vui lòng tải lại menu và chọn lại.',
    billClosedToast: 'Bill trước đã đóng. Vui lòng gửi lại order để mở bill mới.',
    promotionUnavailableToast: 'Khuyến mãi vừa hết lượt hoặc hết hạn. Vui lòng gửi lại order.',
    requiredMark: 'bắt buộc',
  },
  en: {
    title: 'Table ordering',
    subtitle: 'Choose from the active menu and the restaurant will receive your order right away.',
    table: 'Table',
    orderNow: 'Order now',
    lastOrder: 'Latest order',
    chooseMenu: 'Choose menu',
    noMenu: 'No menu',
    defaultMenu: 'default',
    serviceWindow: 'Service time',
    noServiceWindow: 'No time limit',
    searchPlaceholder: 'Search dishes, combos, tags...',
    menuTab: 'Menu',
    promotionsTab: 'Promotions',
    activePromotions: 'Active promotions',
    otherPromotions: 'Other promotions',
    noPromotions: 'No enabled promotions are available right now.',
    currentTime: 'Current time',
    applyingNow: 'Currently active when opening the app',
    notApplyingNow: 'Not active right now',
    applyPeriod: 'Apply period',
    applyDays: 'Apply days',
    applyHours: 'Apply hours',
    everyDay: 'Every day',
    noLimit: 'No limit',
    autoApplyPromo: 'Auto-applied when eligible',
    minBill: 'Min. bill',
    maxDiscount: 'Max discount',
    promotionLower: 'promotion',
    serviceCharge: 'Service charge',
    vat: 'VAT',
    vatIncluded: 'included in prices',
    rounding: 'Rounding',
    paidAmount: 'Paid',
    overpaid: 'Overpaid, staff will refund you',
    all: 'All',
    noActiveMenu: 'No active menu is available for this hotel.',
    soldOut: 'Sold out',
    fallbackDescription: 'A tasty dish prepared by the restaurant today.',
    includes: 'Includes',
    hasOptions: 'Size/topping options available',
    saving: 'Save',
    add: 'Add',
    unavailable: 'Unavailable',
    cartTitle: 'Cart',
    selectedItems: 'items selected',
    emptyCart: 'Your cart is empty.',
    fromMenu: 'From menu',
    recommendations: 'Recommended with this',
    yourOrder: 'Your order',
    online: 'Online',
    bill: 'Bill',
    totalBill: 'Bill total',
    refresh: 'Refresh',
    status: 'Status',
    payment: 'Payment',
    vietqrTitle: 'VietQR payment',
    vietqrHint: 'Scan with your banking app and keep the transfer content unchanged.',
    transferContent: 'Transfer content',
    account: 'Account',
    note: 'Note',
    otherItems: 'more items',
    cancelOrder: 'Cancel order',
    cancelling: 'Cancelling...',
    autoUpdate: 'The system updates the status every 10 seconds.',
    fulfillment: 'Fulfillment',
    dineIn: 'Dine in',
    roomDelivery: 'Room delivery',
    roomPlaceholder: 'Room number',
    guestName: 'Guest name',
    guestPhone: 'Phone',
    notePlaceholder: 'General note: less spicy, allergies...',
    estimatedTotal: 'Estimated total',
    submitOrder: 'Submit order',
    snapshotNote: 'Prices and items are snapshotted when ordering, so later menu updates will not affect this order.',
    language: 'Language',
    loadOrderError: 'Could not load order status.',
    loadBillError: 'Could not load bill.',
    cancelReasonPrompt: 'Cancel reason (optional)',
    cancelSuccess: 'Cancelled order',
    cancelError: 'Could not cancel this order. The restaurant may already be processing it.',
    loadMenuError: 'Could not load the menu. Please try again.',
    tableNotFound: 'No active table found.',
    tableCheckError: 'Could not check this table code.',
    soldOutToast: 'This item is sold out. Please choose another item.',
    emptyCartToast: 'Please choose at least one item.',
    roomRequiredToast: 'Please enter your room number for room delivery.',
    submitSuccess: 'Submitted order',
    submitSuccessSuffix: 'The restaurant will process it right away.',
    submitError: 'Could not submit your order. Please try again.',
    itemsUnavailableToast: 'Some items are sold out or not served right now. Please reload the menu and choose again.',
    tableNotFoundToast: 'This table was not found. Please check the table code or ask our staff.',
    tableNotOpenToast: 'This table is not open yet. Please ask our staff to open it before ordering.',
    tableQrInvalidToast: 'This table QR code is no longer valid. Please scan the code on the table again or ask our staff.',
    awaitingConfirmationHint: 'Our staff will confirm your first order, then it goes to the kitchen.',
    optionRequiredToast: 'Please choose',
    optionInvalidToast: 'An item option is no longer valid. Please reload the menu and choose again.',
    billClosedToast: 'Your previous bill was closed. Please send the order again to open a new bill.',
    promotionUnavailableToast: 'The promotion has just run out or expired. Please send the order again.',
    requiredMark: 'required',
  },
} as const;

function pickText(value: unknown, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const map = value as Record<string, string>;
    return map[lang] ?? map.vi ?? map.en ?? Object.values(map).find(Boolean) ?? '';
  }
  return '';
}

function formatMoney(value: string | number | undefined, currency = 'VND') {
  const amount = Number(value ?? 0);
  return `${amount.toLocaleString('vi-VN')} ${currency}`;
}

function tagLabel(tag: string, lang: Lang) {
  return lang === 'en' ? TAG_LABELS_EN[tag] ?? TAG_LABELS[tag] ?? tag : TAG_LABELS[tag] ?? tag;
}

function orderStatusLabel(status: string, lang: Lang) {
  return lang === 'en' ? ORDER_STATUS_LABEL_EN[status] ?? ORDER_STATUS_LABEL[status] ?? status : ORDER_STATUS_LABEL[status] ?? status;
}

function paymentStatusLabel(status: string | undefined, lang: Lang) {
  if (!status) return '';
  return lang === 'en' ? PAYMENT_STATUS_LABEL_EN[status] ?? PAYMENT_STATUS_LABEL[status] ?? status : PAYMENT_STATUS_LABEL[status] ?? status;
}

function formatDateTime(value: string | Date | undefined, lang: Lang) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatCurrentDateTime(lang: Lang, value = Date.now()) {
  return new Date(value).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN', {
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function miniAppPayload(extra?: Record<string, any>) {
  return {
    hotelId: RUNTIME_HOTEL_ID,
    lang: RUNTIME_LANG,
    source: RUNTIME_SOURCE || 'online',
    sourceTabletLabel: RUNTIME_SOURCE_TABLET_LABEL,
    roomNumber: DEFAULT_ROOM_NUMBER,
    tableCode: DEFAULT_TABLE_CODE,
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

function promotionDiscountLabel(promotion: FoodPromotion, currency = 'VND') {
  return promotion.discountType === 'percent'
    ? `${Number(promotion.discountValue ?? 0)}%`
    : formatMoney(promotion.discountValue, currency);
}

function promotionImage(promotion: FoodPromotion) {
  return promotion.media?.find(media => media.type === 'image' && media.url)?.url ?? '';
}

function promotionCodesFromOrders(orders: FoodOrder[]) {
  return Array.from(new Set(
    orders
      .map(order => order.metadata?.promotion?.code)
      .filter((code): code is string => typeof code === 'string' && Boolean(code.trim())),
  ));
}

function promotionDaysLabel(promotion: FoodPromotion, lang: Lang) {
  const days = Array.isArray(promotion.schedule?.days) ? promotion.schedule.days.map(Number) : [];
  if (!days.length) return UI_TEXT[lang].everyDay;
  const vi = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days.map(day => (lang === 'en' ? en : vi)[day] ?? String(day)).join(', ');
}

function promotionPeriodLabel(promotion: FoodPromotion, lang: Lang) {
  const from = formatDateTime(promotion.startsAt, lang);
  const to = formatDateTime(promotion.endsAt, lang);
  if (from && to) return `${from} - ${to}`;
  if (from) return lang === 'en' ? `From ${from}` : `Từ ${from}`;
  if (to) return lang === 'en' ? `Until ${to}` : `Đến ${to}`;
  return UI_TEXT[lang].noLimit;
}

function promotionHoursLabel(promotion: FoodPromotion, lang: Lang) {
  const from = String(promotion.schedule?.timeFrom ?? '');
  const to = String(promotion.schedule?.timeTo ?? '');
  if (from && to) return `${from} - ${to}`;
  if (from) return lang === 'en' ? `From ${from}` : `Từ ${from}`;
  if (to) return lang === 'en' ? `Until ${to}` : `Đến ${to}`;
  return UI_TEXT[lang].noLimit;
}

function PromotionCard({ promotion, lang }: { promotion: FoodPromotion; lang: Lang }) {
  const text = UI_TEXT[lang];
  const image = promotionImage(promotion);
  return (
    <Card className={cn('overflow-hidden', promotion.isActiveNow ? 'border-emerald-100 bg-emerald-50/60' : 'border-slate-200 bg-white')}>
      <div className="grid gap-0 md:grid-cols-[180px_1fr]">
        <div className={cn('h-44 md:h-full', promotion.isActiveNow ? 'bg-emerald-100' : 'bg-slate-100')}>
          {image ? (
            <img src={image} alt={pickText(promotion.name, lang)} className="h-full w-full object-cover" />
          ) : (
            <div className={cn('flex h-full items-center justify-center', promotion.isActiveNow ? 'text-emerald-600' : 'text-slate-400')}>
              <Tag className="h-12 w-12" />
            </div>
          )}
        </div>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={promotion.isActiveNow ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-white'}>{promotion.code}</Badge>
            <Badge className={promotion.isActiveNow ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}>
              {promotion.isActiveNow ? text.applyingNow : text.notApplyingNow}
            </Badge>
            {promotion.autoApply && <Badge className="bg-white text-emerald-700">{text.autoApplyPromo}</Badge>}
          </div>
          <div>
            <h3 className="text-lg font-bold text-slate-950">{pickText(promotion.name, lang)}</h3>
            {promotion.description && <p className="mt-1 text-sm text-slate-600">{promotion.description}</p>}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-2xl bg-white p-3">
              <p className="text-slate-400">{text.promotionsTab}</p>
              <p className="mt-1 font-bold text-emerald-700">{promotionDiscountLabel(promotion)}</p>
            </div>
            <div className="rounded-2xl bg-white p-3">
              <p className="text-slate-400">{text.minBill}</p>
              <p className="mt-1 font-bold text-slate-900">{formatMoney(promotion.minSubtotal ?? 0)}</p>
            </div>
          </div>
          <div className="space-y-1 rounded-2xl bg-white p-3 text-xs text-slate-600">
            <p><span className="font-semibold text-slate-800">{text.applyPeriod}:</span> {promotionPeriodLabel(promotion, lang)}</p>
            <p><span className="font-semibold text-slate-800">{text.applyDays}:</span> {promotionDaysLabel(promotion, lang)}</p>
            <p><span className="font-semibold text-slate-800">{text.applyHours}:</span> {promotionHoursLabel(promotion, lang)}</p>
          </div>
          {Number(promotion.maxDiscount ?? 0) > 0 && (
            <p className="text-xs font-semibold text-emerald-700">{text.maxDiscount}: {formatMoney(promotion.maxDiscount)}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

function getTableCodeFromUrl() {
  const url = new URL(window.location.href);
  const queryTable = url.searchParams.get('table') || url.searchParams.get('tableCode');
  if (queryTable) return queryTable;
  const parts = url.pathname.split('/').filter(Boolean);
  const tableIndex = parts.findIndex(part => part === 't' || part === 'table');
  if (tableIndex >= 0 && parts[tableIndex + 1]) return parts[tableIndex + 1];
  return DEFAULT_TABLE_CODE;
}

function firstImage(item: FoodItem) {
  return item.media?.find(media => media.type === 'image')?.url ?? '';
}

function itemImages(item: FoodItem) {
  return (item.media ?? []).filter(media => media.type === 'image' && media.url).map(media => media.url);
}

function comboChildImages(item: FoodItem) {
  return (item.comboItems ?? [])
    .map(combo => combo.itemSnapshot?.media?.find(media => media.type === 'image' && media.url)?.url)
    .filter((url): url is string => Boolean(url));
}

function displayImages(item: FoodItem) {
  const ownImages = itemImages(item);
  if (ownImages.length || item.type !== 'combo') return { images: ownImages, comboFallback: false };
  return { images: comboChildImages(item), comboFallback: true };
}

function ItemMediaSlider({ item, alt }: { item: FoodItem; alt: string }) {
  const { images, comboFallback } = displayImages(item);
  const [index, setIndex] = useState(0);
  const safeIndex = images.length ? index % images.length : 0;
  const hasMany = images.length > 1;

  useEffect(() => {
    setIndex(0);
  }, [item.id, images.length]);

  if (!images.length) {
    return (
      <div className="flex h-full items-center justify-center text-slate-400">
        <ChefHat className="h-12 w-12" />
      </div>
    );
  }

  if (comboFallback) {
    return (
      <div className="relative h-full w-full">
        <div className="grid h-full w-full grid-cols-2 gap-1 bg-slate-200 p-1">
          {images.slice(0, 4).map((image, imageIndex) => (
            <img key={`${image}-${imageIndex}`} src={image} alt={alt} className="h-full min-h-0 w-full rounded-lg object-cover" />
          ))}
        </div>
        {images.length > 4 && (
          <div className="absolute bottom-2 right-2 rounded-full bg-slate-950/70 px-2 py-1 text-xs font-bold text-white">
            +{images.length - 4}
          </div>
        )}
        <div className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-1 text-[11px] font-bold text-indigo-700 shadow">
          Combo
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <img src={images[safeIndex]} alt={alt} className="h-full w-full object-cover" />
      {hasMany && (
        <>
          <button
            type="button"
            onClick={event => {
              event.stopPropagation();
              setIndex(current => (current - 1 + images.length) % images.length);
            }}
            className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow hover:bg-white"
            aria-label="Previous image"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={event => {
              event.stopPropagation();
              setIndex(current => (current + 1) % images.length);
            }}
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow hover:bg-white"
            aria-label="Next image"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1">
            {images.map((image, imageIndex) => (
              <span key={`${image}-${imageIndex}`} className={cn('h-1.5 w-1.5 rounded-full bg-white/70', imageIndex === safeIndex && 'w-4 bg-white')} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function comboOriginalTotal(item: FoodItem) {
  return Number(item.metadata?.comboOriginalTotal ?? 0)
    || (item.comboItems ?? []).reduce((sum, combo) => sum + Number(combo.lineTotal ?? 0), 0);
}

function comboSaving(item: FoodItem) {
  return Number(item.metadata?.comboSaving ?? 0) || Math.max(0, comboOriginalTotal(item) - Number(item.price ?? 0));
}

function comboLineText(item: FoodItem, lang: Lang) {
  return (item.comboItems ?? [])
    .map(combo => {
      const name = pickText(combo.itemSnapshot?.name, lang);
      return name ? `${name} x${combo.quantity || 1}` : '';
    })
    .filter(Boolean)
    .join(', ');
}

function modifierGroups(item: FoodItem): ModifierGroup[] {
  const options = item.options ?? {};
  const sizes = Array.isArray(options.sizes)
    ? [{ key: 'size', label: { vi: 'Kích cỡ', en: 'Size' }, type: 'single' as const, options: options.sizes }]
    : [];
  const toppings = Array.isArray(options.toppings)
    ? [{ key: 'toppings', label: { vi: 'Topping', en: 'Topping' }, type: 'multi' as const, options: options.toppings }]
    : [];
  const groups = Array.isArray(options.groups) ? options.groups : [];
  return [...sizes, ...toppings, ...groups].filter(group => group?.key);
}

/** Nhóm option bắt buộc chưa chọn của một dòng giỏ (backend trả `OPTION_REQUIRED` nếu gửi thiếu). */
function missingRequiredGroup(item: FoodItem, selected: Record<string, any>) {
  return modifierGroups(item).find(group => {
    if (!group.required) return false;
    const raw = selected[group.key];
    const values = Array.isArray(raw) ? raw : raw !== undefined && raw !== null && raw !== '' ? [raw] : [];
    return values.length === 0;
  });
}

function defaultOptionsForItem(item: FoodItem) {
  return modifierGroups(item).reduce<Record<string, any>>((result, group) => {
    const defaults = (group.options ?? []).filter(option => option.default);
    if (group.type === 'multi') result[group.key] = defaults.map(option => option.value);
    else result[group.key] = defaults[0]?.value ?? '';
    return result;
  }, {});
}

function selectedOptionList(item: FoodItem, selected: Record<string, any>) {
  return modifierGroups(item).flatMap(group => {
    const raw = selected[group.key];
    const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return values
      .map(value => (group.options ?? []).find(option => option.value === value))
      .filter(Boolean) as ModifierOption[];
  });
}

function optionDelta(item: FoodItem, selected: Record<string, any>) {
  return selectedOptionList(item, selected).reduce((sum, option) => sum + Number(option.priceDelta ?? 0), 0);
}

function lineUnitPrice(line: CartLine) {
  return Number(line.priceOverride ?? line.item.price ?? 0) + optionDelta(line.item, line.options);
}

function optionSummary(item: FoodItem, selected: Record<string, any>, lang: Lang) {
  return selectedOptionList(item, selected).map(option => pickText(option.label, lang) || option.value).join(', ');
}

function orderItemName(item: NonNullable<FoodOrder['items']>[number], lang: Lang) {
  return pickText(item.itemSnapshot?.name, lang) || item.itemSnapshot?.sku || item.itemId;
}

function orderItemOptions(item: NonNullable<FoodOrder['items']>[number], lang: Lang) {
  const applied = item.itemSnapshot?.appliedOptions;
  if (Array.isArray(applied) && applied.length) {
    return applied.map(option => pickText(option.label, lang) || option.value).filter(Boolean).join(', ');
  }
  return '';
}

function parseClockToMinutes(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function getMenuWindowWarning(serviceWindow?: string, lang: Lang = 'vi') {
  const text = serviceWindow?.trim();
  if (!text) return '';
  const match = text.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
  if (!match) return lang === 'en'
    ? `This menu has service time "${text}". Please check before ordering.`
    : `Menu này có ghi khung giờ "${text}", vui lòng kiểm tra lại trước khi đặt.`;

  const start = parseClockToMinutes(match[1]);
  const end = parseClockToMinutes(match[2]);
  if (start === null || end === null) return lang === 'en'
    ? `This menu has an invalid service time format: "${text}".`
    : `Menu này có khung giờ "${text}" chưa đúng định dạng.`;

  const now = new Date();
  const current = now.getHours() * 60 + now.getMinutes();
  const inWindow = start <= end
    ? current >= start && current <= end
    : current >= start || current <= end;

  return inWindow ? '' : lang === 'en'
    ? `This menu is usually served from ${match[1]} to ${match[2]}. It may not be available right now.`
    : `Menu này thường phục vụ trong khung ${match[1]}-${match[2]}. Hiện tại có thể chưa đến hoặc đã qua giờ phục vụ.`;
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window === 'undefined') return 'vi';
    const fromUrl = new URLSearchParams(window.location.search).get('lang');
    const saved = window.localStorage.getItem('hospitality-food-order:lang');
    return fromUrl === 'en' || saved === 'en' ? 'en' : 'vi';
  });
  const [menus, setMenus] = useState<FoodMenu[]>([]);
  const [menu, setMenu] = useState<FoodMenu | null>(null);
  const [promotions, setPromotions] = useState<FoodPromotion[]>([]);
  const [viewMode, setViewMode] = useState<'menu' | 'promotions'>('menu');
  const [tableCode, setTableCode] = useState(getTableCodeFromUrl);
  const [table, setTable] = useState<RestaurantTable | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [fulfillmentType, setFulfillmentType] = useState<'restaurant' | 'room'>(() => DEFAULT_ROOM_NUMBER ? 'room' : 'restaurant');
  const [roomNumber, setRoomNumber] = useState(DEFAULT_ROOM_NUMBER);
  const [apiKeyContext, setApiKeyContext] = useState<ApiKeyRoomContext>({});
  const locationLocked = Boolean(apiKeyContext.roomNumber || apiKeyContext.tableCode);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [trackedOrder, setTrackedOrder] = useState<FoodOrder | null>(null);
  const [trackedBill, setTrackedBill] = useState<DiningSession | null>(null);
  const [vietqrPayment, setVietqrPayment] = useState<VietqrPaymentRequest | null>(null);
  // Bill + số còn phải trả của lần lấy QR gần nhất: chỉ gọi lại endpoint QR khi số tiền đổi (A12).
  const vietqrRequestKeyRef = useRef('');
  // QR vẽ ngay trên máy từ `qrPayload` (chuẩn EMVCo), không gửi số tài khoản/số tiền sang dịch vụ ngoài (A10).
  const [vietqrDataUrl, setVietqrDataUrl] = useState('');
  useEffect(() => {
    const payload = vietqrPayment?.qrPayload;
    if (!payload) {
      setVietqrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 1, width: 320 })
      .then(url => { if (!cancelled) setVietqrDataUrl(url); })
      .catch(() => { if (!cancelled) setVietqrDataUrl(''); });
    return () => { cancelled = true; };
  }, [vietqrPayment?.qrPayload]);

  const [trackingLoading, setTrackingLoading] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [lastOrderCode, setLastOrderCode] = useState('');
  const [nowTick, setNowTick] = useState(Date.now());
  const text = UI_TEXT[lang];

  const entries = useMemo(() => (menu?.entries ?? [])
    .filter(entry => entry.enabled && entry.item?.enabled)
    .map(entry => ({ ...entry, menuId: menu?.id, menuName: pickText(menu?.name, lang) })), [menu, lang]);
  const allMenuEntries = useMemo(() => menus.flatMap(menuItem => (menuItem.entries ?? [])
    .filter(entry => entry.enabled && entry.item?.enabled)
    .map(entry => ({ ...entry, menuId: menuItem.id, menuName: pickText(menuItem.name, lang) }))), [menus, lang]);
  const displayedEntries = selectedTag === 'bestseller' ? allMenuEntries : entries;
  const allTags = useMemo(() => {
    const set = new Set<string>();
    allMenuEntries.forEach(entry => [...(entry.item.tags ?? []), ...(entry.tags ?? [])].forEach(tag => set.add(tag)));
    return Array.from(set);
  }, [allMenuEntries]);

  const filteredEntries = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return displayedEntries.filter(entry => {
      const item = entry.item;
      const name = pickText(item.name, lang).toLowerCase();
      const description = pickText(item.description, lang).toLowerCase();
      const tags = [...(item.tags ?? []), ...(entry.tags ?? [])];
      if (selectedTag && !tags.includes(selectedTag)) return false;
      if (!keyword) return true;
      return name.includes(keyword) || description.includes(keyword) || item.sku.toLowerCase().includes(keyword) || tags.some(tag => tag.toLowerCase().includes(keyword));
    });
  }, [displayedEntries, query, selectedTag, lang]);

  const cartTotal = useMemo(() => cart.reduce((sum, line) => sum + lineUnitPrice(line) * line.quantity, 0), [cart]);
  const cartCount = useMemo(() => cart.reduce((sum, line) => sum + line.quantity, 0), [cart]);
  const recommendationEntries = useMemo(() => {
    const cartItemIds = new Set(cart.map(line => line.item.id));
    const recommendedIds = new Set(
      cart.flatMap(line => Array.isArray(line.item.metadata?.recommendItemIds) ? line.item.metadata.recommendItemIds : []),
    );
    return allMenuEntries
      .filter(entry => recommendedIds.has(entry.item.id) && !cartItemIds.has(entry.item.id) && entry.item.available)
      .filter((entry, index, rows) => rows.findIndex(row => row.item.id === entry.item.id) === index)
      .slice(0, 4);
  }, [allMenuEntries, cart]);
  const menuWindowWarning = useMemo(() => getMenuWindowWarning(menu?.serviceWindow, lang), [menu?.serviceWindow, lang]);
  const activePromotions = useMemo(() => promotions.filter(promotion => promotion.isActiveNow), [promotions]);
  const otherPromotions = useMemo(() => promotions.filter(promotion => !promotion.isActiveNow), [promotions]);

  useEffect(() => {
    postMiniAppEvent('miniapp.ready', { appKey: APP_KEY }, { refreshActivities: false });
    loadData();
    loadApiKeyContext();
    waitForTableQr().then(error => {
      if (error) setToast({ type: 'error', message: text.tableQrInvalidToast });
    });
  }, []);

  useEffect(() => {
    window.localStorage.setItem('hospitality-food-order:lang', lang);
  }, [lang]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setGuestToken(window.localStorage.getItem(guestTokenStorageKey()));
    const savedOrderId = window.localStorage.getItem(orderStorageKey());
    if (savedOrderId) refreshTrackedOrder(savedOrderId, false);
  }, []);

  useEffect(() => {
    const raw = window.localStorage.getItem(customerStorageKey());
    if (!raw) return;
    try {
      const saved = JSON.parse(raw);
      setGuestName(saved.guestName ?? '');
      setGuestPhone(saved.guestPhone ?? '');
      setRoomNumber(saved.roomNumber ?? '');
      if (saved.fulfillmentType === 'room' || saved.fulfillmentType === 'restaurant') {
        setFulfillmentType(saved.fulfillmentType);
      }
    } catch {
      window.localStorage.removeItem(customerStorageKey());
    }
  }, [tableCode]);

  useEffect(() => {
    window.localStorage.setItem(customerStorageKey(), JSON.stringify({
      guestName,
      guestPhone,
      roomNumber,
      fulfillmentType,
    }));
  }, [guestName, guestPhone, roomNumber, fulfillmentType, tableCode]);

  useEffect(() => {
    if (!trackedOrder || ['completed', 'cancelled'].includes(trackedOrder.status)) return;
    const timer = window.setInterval(() => refreshTrackedOrder(trackedOrder.id, false), 10000);
    return () => window.clearInterval(timer);
  }, [trackedOrder?.id, trackedOrder?.status]);

  function orderStorageKey() {
    return `hospitality-food-order:last-order:${RUNTIME_HOTEL_ID || 'hotel'}:${tableCode || 'online'}:${RUNTIME_SESSION_ID || 'session'}`;
  }

  function guestTokenStorageKey() {
    return `hospitality-food-order:guest-token:${RUNTIME_HOTEL_ID || 'hotel'}:${tableCode || 'online'}:${RUNTIME_SESSION_ID || 'session'}`;
  }

  function customerStorageKey() {
    return `hospitality-food-order:customer:${RUNTIME_HOTEL_ID || 'hotel'}:${tableCode || 'online'}:${RUNTIME_SESSION_ID || 'session'}`;
  }

  async function refreshTrackedOrder(orderId = trackedOrder?.id, showLoading = true) {
    if (!orderId) return;
    if (showLoading) setTrackingLoading(true);
    try {
      const res = await restaurantApi.order(orderId);
      let nextOrder = res.data;
      if (nextOrder.diningSessionId) {
        const bill = await refreshTrackedBill(nextOrder.diningSessionId, false);
        if (bill) {
          nextOrder = {
            ...nextOrder,
            paymentStatus: bill.paymentStatus,
            metadata: {
              ...(nextOrder.metadata ?? {}),
              diningSessionCode: bill.sessionCode,
            },
          };
        }
      } else {
        setTrackedBill(null);
        setVietqrPayment(null);
      }
      setTrackedOrder(nextOrder);
      setLastOrderCode(res.data.orderCode);
      window.localStorage.setItem(orderStorageKey(), res.data.id);
    } catch {
      window.localStorage.removeItem(orderStorageKey());
      if (showLoading) {
        postMiniAppEvent('miniapp.error', {
          code: 'FOOD_ORDER_LOAD_FAILED',
          message: text.loadOrderError,
          orderId,
        }, { refreshActivities: false });
      }
      if (showLoading) setToast({ type: 'error', message: text.loadOrderError });
    } finally {
      if (showLoading) setTrackingLoading(false);
    }
  }

  async function refreshTrackedBill(diningSessionId = trackedBill?.id, showLoading = true) {
    if (!diningSessionId) return null;
    if (showLoading) setTrackingLoading(true);
    try {
      const res = await restaurantApi.diningSession(diningSessionId);
      setTrackedBill(res.data);
      const remaining = Math.max(0, Number(res.data.total ?? 0) - Number(res.data.paidTotal ?? 0));
      const requestKey = `${res.data.id}:${remaining}`;
      if (res.data.paymentStatus === 'paid' || remaining <= 0) {
        vietqrRequestKeyRef.current = requestKey;
        setVietqrPayment(null);
      } else if (vietqrRequestKeyRef.current !== requestKey) {
        vietqrRequestKeyRef.current = requestKey;
        refreshVietqrPayment(res.data.id);
      }
      return res.data;
    } catch {
      if (showLoading) {
        postMiniAppEvent('miniapp.error', {
          code: 'FOOD_BILL_LOAD_FAILED',
          message: text.loadBillError,
          diningSessionId,
        }, { refreshActivities: false });
      }
      if (showLoading) setToast({ type: 'error', message: text.loadBillError });
      return null;
    } finally {
      if (showLoading) setTrackingLoading(false);
    }
  }

  async function refreshVietqrPayment(diningSessionId: string) {
    try {
      const res = await restaurantApi.diningSessionVietqr(diningSessionId);
      setVietqrPayment(res.data.enabled ? res.data : null);
    } catch {
      // Lỗi thì cho phép thử lại ở lần poll sau.
      vietqrRequestKeyRef.current = '';
      setVietqrPayment(null);
    }
  }

  async function cancelTrackedOrder() {
    if (!trackedOrder || !['draft', 'submitted'].includes(trackedOrder.status)) return;
    const reason = window.prompt(text.cancelReasonPrompt, '');
    if (reason === null) return;
    setCancellingOrder(true);
    try {
      const res = await restaurantApi.cancelOrder(trackedOrder.id, {
        reason: reason.trim() || undefined,
      });
      setTrackedOrder(res.data);
      if (res.data.diningSessionId) await refreshTrackedBill(res.data.diningSessionId, false);
      setToast({ type: 'success', message: `${text.cancelSuccess} ${res.data.orderCode}.` });
      postMiniAppEvent('food_order.cancelled', {
        orderId: res.data.id,
        orderCode: res.data.orderCode,
        status: res.data.status,
        diningSessionId: res.data.diningSessionId,
        tableCode: res.data.tableCode ?? (tableCode.trim() || undefined),
        roomNumber: res.data.roomNumber ?? (roomNumber.trim() || undefined),
      });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'FOOD_ORDER_CANCEL_FAILED',
        message: text.cancelError,
        orderId: trackedOrder.id,
        orderCode: trackedOrder.orderCode,
      }, { refreshActivities: false });
      setToast({ type: 'error', message: text.cancelError });
    } finally {
      setCancellingOrder(false);
    }
  }

  async function loadData() {
    setLoading(true);
    try {
      const [menusRes, activeMenuRes, promotionsRes, tableRes] = await Promise.all([
        restaurantApi.menus().catch(() => ({ data: [] as FoodMenu[] })),
        restaurantApi.menu(),
        restaurantApi.promotions().catch(() => ({ data: [] as FoodPromotion[] })),
        tableCode ? restaurantApi.table(tableCode).catch(() => ({ data: null })) : Promise.resolve({ data: null }),
      ]);
      const nextMenus = Array.isArray(menusRes.data) ? menusRes.data : [];
      setMenus(nextMenus);
      setPromotions(Array.isArray(promotionsRes.data) ? promotionsRes.data : []);
      setMenu(current => {
        if (current?.id) return nextMenus.find(item => item.id === current.id) ?? activeMenuRes.data ?? nextMenus[0] ?? null;
        return activeMenuRes.data ?? nextMenus[0] ?? null;
      });
      setTable(tableRes.data);
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'FOOD_MENU_LOAD_FAILED',
        message: text.loadMenuError,
      }, { refreshActivities: false });
      setToast({ type: 'error', message: text.loadMenuError });
    } finally {
      setLoading(false);
    }
  }

  async function loadApiKeyContext() {
    try {
      const res = await restaurantApi.context();
      const context = res.data.context ?? {};
      setApiKeyContext(context);
      // Key gắn phòng/bàn: backend luôn dùng vị trí của key, nên app hiển thị đúng vị trí đó và khoá ô nhập.
      if (context.tableCode) {
        setTableCode(context.tableCode);
        restaurantApi.table(context.tableCode).then(tableRes => setTable(tableRes.data)).catch(() => {});
      }
      if (context.roomNumber) {
        setRoomNumber(context.roomNumber);
        if (context.locationType === 'room') setFulfillmentType('room');
      }
    } catch {
      setApiKeyContext({});
    }
  }

  async function reloadTable() {
    if (!tableCode.trim()) return setTable(null);
    try {
      const res = await restaurantApi.table(tableCode.trim());
      setTable(res.data);
      if (!res.data) setToast({ type: 'error', message: text.tableNotFound });
    } catch {
      postMiniAppEvent('miniapp.error', {
        code: 'FOOD_TABLE_CHECK_FAILED',
        message: text.tableCheckError,
        tableCode: tableCode.trim(),
      }, { refreshActivities: false });
      setToast({ type: 'error', message: text.tableCheckError });
    }
  }

  function addToCart(entry: { item: FoodItem; priceOverride?: string; menuId?: string; menuName?: string }) {
    const item = entry.item;
    if (!item.available) {
      setToast({ type: 'error', message: text.soldOutToast });
      return;
    }
    const key = `${entry.menuId ?? menu?.id ?? 'no-menu'}:${item.id}:${entry.priceOverride ?? item.price ?? ''}`;
    setCart(prev => {
      const existing = prev.find(line => line.key === key);
      if (existing) return prev.map(line => line.key === key ? { ...line, quantity: line.quantity + 1 } : line);
      return [...prev, {
        key,
        item,
        menuId: entry.menuId ?? menu?.id,
        menuName: entry.menuName ?? pickText(menu?.name, lang),
        priceOverride: entry.priceOverride,
        quantity: 1,
        options: defaultOptionsForItem(item),
      }];
    });
  }

  function updateLineOptions(lineKey: string, group: ModifierGroup, value: string, checked?: boolean) {
    setCart(prev => prev.map(line => {
      if (line.key !== lineKey) return line;
      const current = line.options[group.key];
      if (group.type === 'multi') {
        const values = Array.isArray(current) ? current : [];
        return {
          ...line,
          options: {
            ...line.options,
            [group.key]: checked ? Array.from(new Set([...values, value])) : values.filter(item => item !== value),
          },
        };
      }
      return { ...line, options: { ...line.options, [group.key]: value } };
    }));
  }

  function selectMenu(menuId: string) {
    const next = menus.find(item => item.id === menuId) ?? null;
    setMenu(next);
    setSelectedTag('');
    setQuery('');
  }

  function updateQuantity(lineKey: string, delta: number) {
    setCart(prev => prev
      .map(line => line.key === lineKey ? { ...line, quantity: Math.max(0, line.quantity + delta) } : line)
      .filter(line => line.quantity > 0));
  }

  async function submitOrder() {
    if (!cart.length) return setToast({ type: 'error', message: text.emptyCartToast });
    if (!tableCode.trim() && fulfillmentType === 'room' && !roomNumber.trim()) {
      return setToast({ type: 'error', message: text.roomRequiredToast });
    }
    for (const line of cart) {
      const group = missingRequiredGroup(line.item, line.options);
      if (group) {
        return setToast({ type: 'error', message: `${text.optionRequiredToast} ${pickText(group.label, lang) || group.key}: ${pickText(line.item.name, lang)}` });
      }
    }
    setSubmitting(true);
    try {
      const res = await restaurantApi.createOrder({
        tableCode: tableCode.trim() || undefined,
        guestName: guestName.trim() || undefined,
        guestPhone: guestPhone.trim() || undefined,
        roomNumber: fulfillmentType === 'room' ? roomNumber.trim() || undefined : undefined,
        note: note.trim() || undefined,
        source: tableCode.trim() ? 'table' : RUNTIME_SOURCE === 'tablet' ? 'tablet' : 'online',
        // Bill để gộp order được backend xác định qua X-Guest-Token; phòng/bàn lấy từ key nếu key gắn vị trí.
        metadata: {
          menuIds: Array.from(new Set(cart.map(line => line.menuId).filter(Boolean))) as string[],
          fulfillmentType: tableCode.trim() ? 'table' : fulfillmentType,
        },
        items: cart.map(line => ({ itemId: line.item.id, menuId: line.menuId, quantity: line.quantity, note: line.note, options: line.options })),
      });
      if (res.data.guestAccessToken) {
        setGuestToken(res.data.guestAccessToken);
        window.localStorage.setItem(guestTokenStorageKey(), res.data.guestAccessToken);
      }
      setLastOrderCode(res.data.orderCode);
      setTrackedOrder(res.data);
      if (res.data.diningSessionId) await refreshTrackedBill(res.data.diningSessionId, false);
      window.localStorage.setItem(orderStorageKey(), res.data.id);
      setCart([]);
      setNote('');
      setToast({ type: 'success', message: `${text.submitSuccess} ${res.data.orderCode}. ${text.submitSuccessSuffix}` });
      postMiniAppEvent('food_order.submitted', {
        orderId: res.data.id,
        orderCode: res.data.orderCode,
        status: res.data.status,
        diningSessionId: res.data.diningSessionId,
        tableCode: res.data.tableCode ?? (tableCode.trim() || undefined),
        roomNumber: res.data.roomNumber ?? (roomNumber.trim() || undefined),
        total: res.data.total,
        currency: res.data.currency,
      });
    } catch (error: any) {
      const code = error?.response?.data?.message;
      const message = code === 'ITEMS_UNAVAILABLE' || code === 'ITEMS_NOT_IN_ACTIVE_MENU'
        ? text.itemsUnavailableToast
        : code === 'TABLE_NOT_FOUND' ? text.tableNotFoundToast
          : code === 'TABLE_NOT_OPEN' ? text.tableNotOpenToast
            : code === 'TABLE_QR_EXPIRED' || code === 'TABLE_QR_INVALID' ? text.tableQrInvalidToast
              : code === 'OPTION_REQUIRED' ? `${text.optionRequiredToast} ${error?.response?.data?.group ?? ''}`.trim()
                : code === 'OPTION_SINGLE_ONLY' || code === 'OPTION_INVALID' || code === 'INVALID_OPTION_PRICE' ? text.optionInvalidToast
                  : code === 'DINING_SESSION_CLOSED' ? text.billClosedToast
                    : code === 'PROMOTION_UNAVAILABLE' ? text.promotionUnavailableToast
                      : text.submitError;
      postMiniAppEvent('miniapp.error', {
        code: 'FOOD_ORDER_CREATE_FAILED',
        message,
      }, { refreshActivities: false });
      setToast({ type: 'error', message });
    } finally {
      setSubmitting(false);
    }
  }

  const trackedBillOrders = trackedBill?.orders?.length ? trackedBill.orders : trackedOrder ? [trackedOrder] : [];
  const trackedBillItems = trackedBillOrders.flatMap(order =>
    (order.items ?? []).map(item => ({ ...item, orderCode: order.orderCode, orderCurrency: order.currency })),
  );
  const trackedBillDiscount = Number(trackedBill?.discountTotal ?? trackedOrder?.discountTotal ?? 0);
  const trackedBillPromotionCodes = promotionCodesFromOrders(trackedBillOrders);
  const activeTrackedOrder = trackedOrder
    && !['completed', 'cancelled'].includes(trackedOrder.status)
    && !['completed', 'cancelled'].includes(trackedBill?.status ?? '')
    ? trackedOrder
    : null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      {toast && (
        <div className={`fixed right-4 top-4 z-50 max-w-sm rounded-2xl px-4 py-3 text-sm text-white shadow-xl ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'}`}>
          <div className="flex items-start gap-2">
            {toast.type === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{toast.message}</span>
            <button className="ml-2 opacity-70 hover:opacity-100" onClick={() => setToast(null)}>×</button>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-200">
              <Utensils className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold">{text.title}</h1>
              <p className="text-xs text-slate-500">{pickText(menu?.name, lang) || 'Food Order'}{menu?.serviceWindow ? ` · ${menu.serviceWindow}` : ''}{RUNTIME_HOTEL_ID ? ` · ${RUNTIME_HOTEL_ID}` : ''}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={lang}
              onChange={event => setLang(event.target.value as Lang)}
              aria-label={text.language}
              className="h-11 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 outline-none focus:border-indigo-500"
            >
              <option value="vi">VI Tiếng Việt</option>
              <option value="en">EN English</option>
            </select>
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-1">
              <Table2 className="ml-2 h-4 w-4 text-slate-500" />
              <input
                value={tableCode}
                readOnly={locationLocked}
                onChange={event => setTableCode(event.target.value)}
                onBlur={reloadTable}
                placeholder={text.table}
                className="h-9 w-24 bg-transparent text-sm font-medium outline-none"
              />
              <Button onClick={loadData} variant="outline" size="sm" className="px-3">
                <RefreshCw className="inline h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-[1fr_380px]">
        <section className="space-y-5">
          <div className="rounded-3xl bg-gradient-to-br from-indigo-600 to-slate-900 p-5 text-white shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm text-indigo-100">{table ? `${table.label}${table.area ? ` · ${table.area}` : ''}` : tableCode ? `${text.table} ${tableCode}` : text.orderNow}</p>
                <h2 className="mt-1 text-2xl font-bold">{text.title}</h2>
                <p className="mt-2 max-w-2xl text-sm text-indigo-100">{pickText(menu?.description, lang) || text.subtitle}</p>
              </div>
              {lastOrderCode && (
                <div className="rounded-2xl bg-white/10 px-4 py-3 text-sm">
                  {text.lastOrder}: <span className="font-bold">{lastOrderCode}</span>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">{text.chooseMenu}</label>
                <select
                  value={menu?.id ?? ''}
                  onChange={event => selectMenu(event.target.value)}
                  className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm font-medium outline-none focus:border-indigo-500"
                >
                  {!menus.length && <option value="">{text.noMenu}</option>}
                  {menus.map(item => (
                    <option key={item.id} value={item.id}>
                      {pickText(item.name, lang)}{item.isDefault ? ` · ${text.defaultMenu}` : ''}{item.serviceWindow ? ` · ${item.serviceWindow}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
                {menu?.serviceWindow ? `${text.serviceWindow}: ${menu.serviceWindow}` : text.noServiceWindow}
              </div>
            </div>
            {menuWindowWarning && (
              <div className="mt-3 flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{menuWindowWarning}</span>
              </div>
            )}
          </div>

          <div className="flex gap-2 rounded-3xl border border-slate-200 bg-white p-2 shadow-sm">
            <Button onClick={() => setViewMode('menu')} variant={viewMode === 'menu' ? 'default' : 'secondary'} size="sm" className="flex-1">
              <Utensils className="h-4 w-4" /> {text.menuTab}
            </Button>
            <Button onClick={() => setViewMode('promotions')} variant={viewMode === 'promotions' ? 'default' : 'secondary'} size="sm" className="flex-1">
              <Tag className="h-4 w-4" /> {text.promotionsTab}{promotions.length ? ` (${promotions.length})` : ''}
            </Button>
          </div>

          {viewMode === 'menu' && (
          <div className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-3 shadow-sm md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={text.searchPlaceholder}
                className="h-11 w-full pl-10 pr-3"
              />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 md:pb-0">
              <Button onClick={() => setSelectedTag('')} variant={!selectedTag ? 'default' : 'secondary'} size="sm" className="whitespace-nowrap text-xs">{text.all}</Button>
              {allTags.map(tag => (
                <Button key={tag} onClick={() => setSelectedTag(tag)} variant={selectedTag === tag ? 'default' : 'secondary'} size="sm" className="whitespace-nowrap text-xs">
                  {tagLabel(tag, lang)}
                </Button>
              ))}
            </div>
          </div>
          )}

          {loading ? (
            <div className="flex h-64 items-center justify-center rounded-3xl bg-white">
              <RefreshCw className="h-8 w-8 animate-spin text-indigo-600" />
            </div>
          ) : viewMode === 'promotions' ? (
            promotions.length ? (
              <div className="space-y-4">
                <div className="rounded-3xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                  <Clock className="mr-2 inline h-4 w-4" />
                  <span className="font-semibold">{text.currentTime}:</span> {formatCurrentDateTime(lang, nowTick)}
                </div>
                {!!activePromotions.length && (
                  <section className="space-y-3">
                    <h2 className="text-sm font-bold uppercase tracking-wide text-emerald-700">{text.activePromotions}</h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {activePromotions.map(promotion => <PromotionCard key={promotion.id} promotion={promotion} lang={lang} />)}
                    </div>
                  </section>
                )}
                {!!otherPromotions.length && (
                  <section className="space-y-3">
                    <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">{text.otherPromotions}</h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {otherPromotions.map(promotion => <PromotionCard key={promotion.id} promotion={promotion} lang={lang} />)}
                    </div>
                  </section>
                )}
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
                {text.noPromotions}
              </div>
            )
          ) : !menu ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
              {text.noActiveMenu}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredEntries.map(entry => {
                const item = entry.item;
                const tags = [...(item.tags ?? []), ...(entry.tags ?? [])];
                return (
                  <Card key={entry.id} className={cn('overflow-hidden transition', item.available ? 'hover:-translate-y-0.5 hover:shadow-lg' : 'opacity-75')}>
                    <div className="relative h-44 bg-slate-100">
                      <ItemMediaSlider item={item} alt={pickText(item.name, lang)} />
                      {!item.available && (
                        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/45">
                          <span className="rounded-full bg-white px-4 py-2 text-sm font-bold text-red-600 shadow-lg">{text.soldOut}</span>
                        </div>
                      )}
                      <div className="absolute left-3 top-3 flex flex-wrap gap-1">
                        {tags.slice(0, 2).map(tag => (
                          <Badge key={tag} className="border-white/80 bg-white/90 px-2 py-1 text-[11px] text-indigo-700 shadow-sm">
                            {tagLabel(tag, lang)}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-3 p-4">
                      <div>
                        <h3 className="line-clamp-2 font-bold text-slate-900">{pickText(item.name, lang)}</h3>
                        <p className="mt-1 line-clamp-2 min-h-10 text-sm text-slate-500">{pickText(item.description, lang) || text.fallbackDescription}</p>
                        {item.type === 'combo' && comboLineText(item, lang) && (
                          <p className="mt-2 line-clamp-2 text-xs text-indigo-700">{text.includes}: {comboLineText(item, lang)}</p>
                        )}
                        {!!modifierGroups(item).length && (
                          <p className="mt-2 text-xs font-semibold text-emerald-600">{text.hasOptions}</p>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-lg font-bold text-indigo-600">{formatMoney(entry.priceOverride ?? item.price, item.currency)}</p>
                          <p className="text-xs text-slate-400">{item.type === 'combo' ? 'Combo' : item.sku}</p>
                          {item.type === 'combo' && comboSaving(item) > 0 && (
                            <p className="text-xs font-semibold text-emerald-600">{text.saving} {formatMoney(comboSaving(item), item.currency)}</p>
                          )}
                        </div>
                        <Button
                          onClick={() => addToCart(entry)}
                          disabled={!item.available}
                          size="sm"
                          className="shadow-indigo-100 disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none"
                        >
                          <Plus className="inline h-4 w-4" /> {item.available ? text.add : text.unavailable}
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        <aside className="lg:sticky lg:top-20 lg:h-[calc(100vh-6rem)]">
          <div className="flex h-full flex-col rounded-3xl border border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-100 p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold">{text.cartTitle}</h2>
                  <p className="text-sm text-slate-500">{cartCount} {text.selectedItems}</p>
                </div>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <ShoppingCart className="h-5 w-5" />
                </div>
              </div>
            </div>


            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {!cart.length ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                  {text.emptyCart}
                </div>
              ) : cart.map(line => (
                <div key={line.key} className="rounded-2xl border border-slate-200 p-3">
                  <div className="flex gap-3">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                      {firstImage(line.item) ? <img src={firstImage(line.item)} className="h-full w-full object-cover" /> : <ChefHat className="m-4 h-6 w-6 text-slate-400" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900">{pickText(line.item.name, lang)}</p>
                      <p className="text-sm text-indigo-600">{formatMoney(line.priceOverride ?? line.item.price, line.item.currency)}</p>
                      {line.menuName && <p className="mt-0.5 text-[11px] text-slate-400">{text.fromMenu}: {line.menuName}</p>}
                      {optionSummary(line.item, line.options, lang) && (
                        <p className="mt-1 text-xs text-emerald-700">{optionSummary(line.item, line.options, lang)}</p>
                      )}
                      {line.item.type === 'combo' && comboLineText(line.item, lang) && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{text.includes}: {comboLineText(line.item, lang)}</p>
                      )}
                    </div>
                    <Button onClick={() => setCart(prev => prev.filter(item => item.key !== line.key))} variant="ghost" size="icon" className="h-8 w-8 text-slate-400 hover:text-red-500">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center rounded-xl border border-slate-200">
                      <Button onClick={() => updateQuantity(line.key, -1)} variant="ghost" size="icon" className="h-8 w-8"><Minus className="h-4 w-4" /></Button>
                      <span className="w-9 text-center text-sm font-bold">{line.quantity}</span>
                      <Button onClick={() => updateQuantity(line.key, 1)} variant="ghost" size="icon" className="h-8 w-8"><Plus className="h-4 w-4" /></Button>
                    </div>
                    <span className="text-sm font-bold">{formatMoney(lineUnitPrice(line) * line.quantity, line.item.currency)}</span>
                  </div>
                  {!!modifierGroups(line.item).length && (
                    <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
                      {modifierGroups(line.item).map(group => (
                        <div key={group.key} className="space-y-1.5">
                          <p className="text-xs font-semibold text-slate-600">
                            {pickText(group.label, lang) || group.key}
                            {group.required && <span className="ml-1 text-rose-600">* {text.requiredMark}</span>}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {(group.options ?? []).map(option => {
                              const raw = line.options[group.key];
                              const checked = group.type === 'multi'
                                ? Array.isArray(raw) && raw.includes(option.value)
                                : raw === option.value;
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  onClick={() => updateLineOptions(line.key, group, option.value, !checked)}
                                  className={`rounded-full border px-2.5 py-1 text-xs ${checked ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                                >
                                  {pickText(option.label, lang) || option.value}{Number(option.priceDelta ?? 0) ? ` +${formatMoney(option.priceDelta, line.item.currency)}` : ''}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {!!recommendationEntries.length && (
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{text.recommendations}</p>
                  <div className="mt-2 space-y-2">
                    {recommendationEntries.map(entry => (
                      <button
                        key={`${entry.menuId}:${entry.item.id}`}
                        type="button"
                        onClick={() => addToCart(entry)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-left text-xs shadow-sm"
                      >
                        <span>
                          <span className="block font-semibold text-slate-900">{pickText(entry.item.name, lang)}</span>
                          <span className="text-slate-500">{formatMoney(entry.priceOverride ?? entry.item.price, entry.item.currency)}</span>
                        </span>
                        <span className="rounded-full bg-emerald-100 px-2 py-1 font-semibold text-emerald-700">{text.add}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            {activeTrackedOrder && (
              <div className="border-b border-slate-100 p-5">
                <div className="rounded-3xl border border-indigo-100 bg-indigo-50/70 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-500">{text.yourOrder}</p>
                      <h3 className="mt-1 font-bold text-slate-950">{trackedBill?.sessionCode ?? activeTrackedOrder.orderCode}</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {activeTrackedOrder.tableCode ? `${text.table} ${activeTrackedOrder.tableCode}` : activeTrackedOrder.roomNumber ? `${text.roomPlaceholder} ${activeTrackedOrder.roomNumber}` : text.online} · {formatMoney(activeTrackedOrder.total, activeTrackedOrder.currency)}
                      </p>
                      {activeTrackedOrder.metadata?.diningSessionCode && (
                        <p className="mt-1 text-[11px] text-indigo-500">{text.bill}: {activeTrackedOrder.metadata.diningSessionCode}</p>
                      )}
                      {trackedBill && (
                        <p className="mt-1 text-[11px] font-semibold text-emerald-600">
                          {trackedBillDiscount > 0 ? (
                            <>
                              {text.bill} {formatMoney(trackedBill.subtotal ?? trackedBill.total, trackedBill.currency)}
                              {' -'}{formatMoney(trackedBillDiscount, trackedBill.currency)} {text.promotionLower}
                              {trackedBillPromotionCodes.length ? ` "${trackedBillPromotionCodes.join(', ')}"` : ''}
                              {' = '}{formatMoney(trackedBill.total, trackedBill.currency)} · {paymentStatusLabel(trackedBill.paymentStatus, lang)}
                            </>
                          ) : (
                            <>{text.totalBill}: {formatMoney(trackedBill.total, trackedBill.currency)} · {paymentStatusLabel(trackedBill.paymentStatus, lang)}</>
                          )}
                        </p>
                      )}
                      {trackedBill && (Number(trackedBill.serviceChargeTotal ?? 0) > 0 || Number(trackedBill.vatTotal ?? 0) > 0 || Number(trackedBill.roundingTotal ?? 0) !== 0) && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          {[
                            Number(trackedBill.serviceChargeTotal ?? 0) > 0
                              ? `${text.serviceCharge} ${trackedBill.billingSnapshot?.serviceChargePercent ?? ''}%: ${formatMoney(trackedBill.serviceChargeTotal ?? 0, trackedBill.currency)}`
                              : '',
                            Number(trackedBill.vatTotal ?? 0) > 0
                              ? `${text.vat} ${trackedBill.billingSnapshot?.vatPercent ?? ''}%: ${formatMoney(trackedBill.vatTotal ?? 0, trackedBill.currency)}${trackedBill.billingSnapshot?.pricesIncludeVat ? ` (${text.vatIncluded})` : ''}`
                              : '',
                            Number(trackedBill.roundingTotal ?? 0) !== 0 ? `${text.rounding}: ${formatMoney(trackedBill.roundingTotal ?? 0, trackedBill.currency)}` : '',
                          ].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {trackedBill && Number(trackedBill.paidTotal ?? 0) > 0 && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          {text.paidAmount}: {formatMoney(trackedBill.paidTotal ?? 0, trackedBill.currency)}
                          {(trackedBill.balance?.overpaid ?? 0) > 0 && (
                            <span className="font-semibold text-rose-600"> · {text.overpaid}: {formatMoney(trackedBill.balance!.overpaid, trackedBill.currency)}</span>
                          )}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => refreshTrackedOrder(activeTrackedOrder.id)}
                      className="rounded-xl bg-white px-3 py-2 text-xs font-semibold text-indigo-600 shadow-sm"
                    >
                      {trackingLoading ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : text.refresh}
                    </button>
                  </div>
                  {activeTrackedOrder.status === 'draft' && (
                    <p className="mt-3 rounded-2xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">{text.awaitingConfirmationHint}</p>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-2xl bg-white p-3">
                      <p className="text-slate-400">{text.status}</p>
                      <p className="mt-1 font-bold text-slate-900">{orderStatusLabel(activeTrackedOrder.status, lang)}</p>
                    </div>
                    <div className="rounded-2xl bg-white p-3">
                      <p className="text-slate-400">{text.payment}</p>
                      <p className="mt-1 font-bold text-slate-900">{paymentStatusLabel(trackedBill?.paymentStatus ?? activeTrackedOrder.paymentStatus ?? 'unpaid', lang)}</p>
                    </div>
                  </div>
                  {trackedBill && trackedBill.paymentStatus !== 'paid' && vietqrPayment?.enabled && (vietqrDataUrl || vietqrPayment.qrImageUrl) && (
                    <div className="mt-3 rounded-2xl border border-emerald-100 bg-white p-3">
                      <div className="flex gap-3">
                        <img src={vietqrDataUrl || vietqrPayment.qrImageUrl} alt="VietQR" className="h-28 w-28 rounded-xl border border-slate-100 object-contain" />
                        <div className="min-w-0 flex-1 text-xs">
                          <p className="font-bold text-emerald-700">{text.vietqrTitle}</p>
                          <p className="mt-1 text-slate-500">{text.vietqrHint}</p>
                          <p className="mt-2 font-semibold text-slate-900">{formatMoney(vietqrPayment.amount ?? 0, vietqrPayment.currency ?? 'VND')}</p>
                          <p className="mt-1 truncate text-slate-600">{text.account}: {vietqrPayment.accountName || vietqrPayment.accountNo}</p>
                          <p className="mt-1 rounded-lg bg-emerald-50 px-2 py-1 font-mono text-[11px] text-emerald-800">
                            {text.transferContent}: {vietqrPayment.transferContent}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                  {!!trackedBillItems.length && (
                    <div className="mt-3 space-y-2">
                      {trackedBillItems.slice(0, 6).map(item => {
                        const optionsText = orderItemOptions(item, lang);
                        return (
                          <div key={item.id} className="rounded-2xl bg-white px-3 py-2 text-xs">
                            <div className="flex justify-between gap-2">
                              <span className="font-semibold text-slate-800">{orderItemName(item, lang)} x{item.quantity}</span>
                              <span className="text-slate-500">{formatMoney(item.lineTotal ?? item.unitPrice, item.orderCurrency ?? activeTrackedOrder.currency)}</span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-400">{item.orderCode}</p>
                            {optionsText && <p className="mt-1 text-emerald-700">{optionsText}</p>}
                            {item.note?.trim() && <p className="mt-1 text-amber-700">{text.note}: {item.note}</p>}
                          </div>
                        );
                      })}
                      {trackedBillItems.length > 6 && <p className="text-xs text-slate-500">+{trackedBillItems.length - 6} {text.otherItems}</p>}
                    </div>
                  )}
                  {['draft', 'submitted'].includes(activeTrackedOrder.status) && (
                    <button
                      type="button"
                      onClick={cancelTrackedOrder}
                      disabled={cancellingOrder}
                      className="mt-3 flex h-10 w-full items-center justify-center rounded-2xl border border-red-200 bg-white text-sm font-semibold text-red-600 disabled:opacity-60"
                    >
                      {cancellingOrder ? text.cancelling : text.cancelOrder}
                    </button>
                  )}
                  {!['completed', 'cancelled'].includes(activeTrackedOrder.status) && (
                    <p className="mt-3 text-[11px] text-slate-500">{text.autoUpdate}</p>
                  )}
                </div>
              </div>
            )}
            </div>

            <div className="sticky bottom-0 z-20 space-y-3 border-t border-slate-100 bg-white p-5 shadow-[0_-12px_30px_rgba(15,23,42,0.06)]">
              {!tableCode.trim() && (
                <div className="rounded-2xl bg-slate-50 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{text.fulfillment}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFulfillmentType('restaurant')}
                      className={`rounded-xl px-3 py-2 text-sm font-medium ${fulfillmentType === 'restaurant' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
                    >
                      {text.dineIn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFulfillmentType('room')}
                      className={`rounded-xl px-3 py-2 text-sm font-medium ${fulfillmentType === 'room' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
                    >
                      {text.roomDelivery}
                    </button>
                  </div>
                  {fulfillmentType === 'room' && (
                    <Input
                      value={roomNumber}
                      readOnly={locationLocked}
                      onChange={event => setRoomNumber(event.target.value)}
                      placeholder={text.roomPlaceholder}
                      className="mt-2 h-10 w-full rounded-xl px-3 text-sm"
                    />
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Input value={guestName} onChange={event => setGuestName(event.target.value)} placeholder={text.guestName} className="h-10 rounded-xl px-3 text-sm" />
                <Input value={guestPhone} onChange={event => setGuestPhone(event.target.value)} placeholder={text.guestPhone} className="h-10 rounded-xl px-3 text-sm" />
              </div>
              <Textarea value={note} onChange={event => setNote(event.target.value)} placeholder={text.notePlaceholder} rows={2} className="min-h-16 w-full resize-none rounded-xl px-3 py-2 text-sm" />
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-500">{text.estimatedTotal}</span>
                <span className="text-xl font-bold text-slate-950">{formatMoney(cartTotal)}</span>
              </div>
              <Button onClick={submitOrder} disabled={submitting || !cart.length} size="lg" className="h-12 w-full shadow-indigo-100 disabled:opacity-50">
                {submitting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                {text.submitOrder}
              </Button>
              <p className="flex items-start gap-2 text-xs text-slate-500">
                <Tag className="mt-0.5 h-3.5 w-3.5" />
                {text.snapshotNote}
              </p>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

