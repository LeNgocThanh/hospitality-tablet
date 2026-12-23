/**
 * Bộ tính phí phục vụ + VAT dùng chung cho mọi dịch vụ có tiền (Q29, Q36).
 * Chuyển từ restaurant sang ở đợt 2b laundry; restaurant re-export nên tính y như cũ.
 */
export const DEFAULT_BILLING_TIMEZONE = 'Asia/Ho_Chi_Minh';

/** Cấu hình phí/thuế đã chuẩn hoá, chụp vào bill/order lúc tạo. */
export type BillingSnapshot = {
  serviceChargePercent: number;
  vatPercent: number;
  pricesIncludeVat: boolean;
  vatOnServiceCharge: boolean;
  roundingUnit: number;
};

/** Cấu hình `hotel.settings.<dịch vụ>.billing`. */
export type BillingSettings = Partial<BillingSnapshot>;

export type BillBreakdown = {
  subtotal: number;
  discountTotal: number;
  /** subtotal − discount. */
  netTotal: number;
  serviceChargeTotal: number;
  vatTotal: number;
  /** VAT đã nằm trong giá (true) hay cộng thêm (false). */
  vatIncluded: boolean;
  roundingTotal: number;
  total: number;
};

const clampPercent = (value: unknown) => {
  const numberValue = Number(value ?? 0);
  if (!Number.isFinite(numberValue) || numberValue <= 0) return 0;
  return Math.min(100, numberValue);
};

/** Chuẩn hoá settings thành snapshot lưu vào bill. Giá trị sai thì về 0/mặc định. */
export function normalizeBillingSettings(raw?: BillingSettings | null): BillingSnapshot {
  const roundingUnit = Number(raw?.roundingUnit ?? 0);
  return {
    serviceChargePercent: clampPercent(raw?.serviceChargePercent),
    vatPercent: clampPercent(raw?.vatPercent),
    pricesIncludeVat: raw?.pricesIncludeVat === true,
    vatOnServiceCharge: raw?.vatOnServiceCharge !== false,
    roundingUnit: Number.isFinite(roundingUnit) && roundingUnit > 0 ? roundingUnit : 0,
  };
}

/** Số chữ số thập phân khi làm tròn tiền: VND không có xu. */
export function currencyDecimals(currency?: string) {
  return (currency ?? 'VND').toUpperCase() === 'VND' ? 0 : 2;
}

export function roundMoney(value: number, currency?: string) {
  const factor = 10 ** currencyDecimals(currency);
  return Math.round(value * factor) / factor;
}

/**
 * Tính bill ở cấp bill (không ở từng order):
 * 1. net = subtotal − discount;
 * 2. phí phục vụ = net × %;
 * 3. VAT:
 *    - giá chưa gồm VAT: VAT = (net + phí phục vụ nếu `vatOnServiceCharge`) × %, cộng thêm vào tổng;
 *    - giá đã gồm VAT: VAT = phần VAT nằm trong (net + phí phục vụ nếu `vatOnServiceCharge`), không cộng thêm;
 * 4. làm tròn tổng theo `roundingUnit` (nếu có).
 * Bill cũ không có snapshot thì không có phí phục vụ/VAT.
 */
export function computeBill(input: { subtotal: number; discountTotal: number; snapshot?: BillingSnapshot | null; currency?: string }): BillBreakdown {
  const { currency } = input;
  const subtotal = roundMoney(Math.max(0, input.subtotal), currency);
  const discountTotal = roundMoney(Math.min(subtotal, Math.max(0, input.discountTotal)), currency);
  const netTotal = roundMoney(subtotal - discountTotal, currency);
  const snapshot = input.snapshot ?? null;
  if (!snapshot) {
    return { subtotal, discountTotal, netTotal, serviceChargeTotal: 0, vatTotal: 0, vatIncluded: false, roundingTotal: 0, total: netTotal };
  }
  const serviceChargeTotal = roundMoney(netTotal * snapshot.serviceChargePercent / 100, currency);
  const vatBase = snapshot.vatOnServiceCharge ? netTotal + serviceChargeTotal : netTotal;
  const vatPercent = snapshot.vatPercent;
  const vatTotal = vatPercent > 0
    ? roundMoney(snapshot.pricesIncludeVat ? vatBase * vatPercent / (100 + vatPercent) : vatBase * vatPercent / 100, currency)
    : 0;
  const beforeRounding = netTotal + serviceChargeTotal + (snapshot.pricesIncludeVat ? 0 : vatTotal);
  const unit = snapshot.roundingUnit;
  const rounded = unit > 0 ? Math.round(beforeRounding / unit) * unit : beforeRounding;
  const total = roundMoney(rounded, currency);
  return {
    subtotal,
    discountTotal,
    netTotal,
    serviceChargeTotal,
    vatTotal,
    vatIncluded: snapshot.pricesIncludeVat,
    roundingTotal: roundMoney(total - beforeRounding, currency),
    total,
  };
}

/** Độ lệch múi giờ (ms) của `timeZone` tại thời điểm `date`. */
function timeZoneOffsetMs(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** 00:00 của ngày `YYYY-MM-DD` theo giờ khách sạn, đổi ra UTC. */
export function zonedDayStart(day: string, timeZone?: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!match) return null;
  let tz = timeZone || DEFAULT_BILLING_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    tz = DEFAULT_BILLING_TIMEZONE;
  }
  const guess = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  let result = guess - timeZoneOffsetMs(new Date(guess), tz);
  // Chạy lại một lần cho ngày đổi giờ mùa hè.
  result = guess - timeZoneOffsetMs(new Date(result), tz);
  return new Date(result);
}

/**
 * Khoảng thời gian cho báo cáo. `from`/`to` dạng `YYYY-MM-DD` hiểu theo ngày của khách sạn,
 * `to` tính hết ngày đó. Dạng ISO đầy đủ thì dùng nguyên giá trị.
 */
export function zonedRange(from?: string, to?: string, timeZone?: string) {
  const parse = (value: string | undefined, endOfDay: boolean) => {
    if (!value) return undefined;
    const dayStart = zonedDayStart(value, timeZone);
    if (dayStart) return endOfDay ? new Date(zonedDayStart(nextDay(value), timeZone)!.getTime() - 1) : dayStart;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  };
  return { from: parse(from, false), to: parse(to, true) };
}

function nextDay(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  return next.toISOString().slice(0, 10);
}

export type BillingServiceKey = 'restaurant' | 'laundry' | 'transport';

/**
 * Mặc định theo dịch vụ khi khách sạn chưa cấu hình (đã chốt 2b):
 * - restaurant: không phí, không VAT (giữ như Q29 – bill cũ không đổi);
 * - laundry: VAT 8% đã gồm trong giá, không phí phục vụ (tổng tiền khách trả không đổi, chỉ tách VAT).
 */
export const DEFAULT_SERVICE_BILLING: Record<BillingServiceKey, BillingSettings> = {
  restaurant: {},
  laundry: { serviceChargePercent: 0, vatPercent: 8, pricesIncludeVat: true, vatOnServiceCharge: true, roundingUnit: 0 },
  transport: {},
};

/** Đọc `settings.<service>.billing`, trường nào thiếu thì lấy mặc định của dịch vụ đó. */
export function resolveServiceBilling(settings: Record<string, any> | null | undefined, service: BillingServiceKey): BillingSnapshot {
  const raw = settings?.[service]?.billing;
  return normalizeBillingSettings({ ...DEFAULT_SERVICE_BILLING[service], ...(raw && typeof raw === 'object' ? raw : {}) });
}
