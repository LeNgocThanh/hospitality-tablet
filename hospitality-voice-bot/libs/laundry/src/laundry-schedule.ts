import { LaundryServiceType } from './entities/laundry.entity';

/**
 * Cấu hình giặt nhanh và giờ lấy/trả đồ (`hotel.settings.laundry`), theo Q33/Q34.
 *
 * - Giặt nhanh là tuỳ chọn của cả order: phụ phí % trên giá thường, trả sau `turnaroundHours`.
 * - Giặt thường: đồ lấy trước `cutoffTime` thì trả trong ngày lúc `returnTime`, sau giờ chốt thì trả ngày hôm sau.
 *   Loại giặt cần thêm ngày (ví dụ giặt khô) cấu hình ở `extraDaysByService`.
 * - Khách chọn một khung giờ lấy đồ trong `slotDays` ngày tới; không chọn thì lấy đồ sớm nhất có thể.
 */
export type LaundryExpressSettings = { enabled: boolean; surchargePercent: number; turnaroundHours: number };
export type LaundryScheduleSettings = {
  pickupSlots: string[];
  cutoffTime: string;
  returnTime: string;
  slotDays: number;
  extraDaysByService: Partial<Record<LaundryServiceType, number>>;
  /** Không chọn khung giờ: staff phải lấy đồ trong bao nhiêu phút (dùng cho cảnh báo trễ). */
  pickupDueMinutes: number;
  /** Khách chưa trả lời đề xuất giá mới sau bao nhiêu phút thì báo staff gọi khách (2c). */
  guestConfirmMinutes: number;
};
/** Phạm vi tự điều chỉnh giá sau kiểm đồ (Q32). Có cả % và số tiền thì lấy mức nhỏ hơn; 0 = không dùng. */
export type LaundryPriceAdjustSettings = { percent: number; amount: number };
/** Trần bồi thường = bội số × đơn giá giặt × số món bị ảnh hưởng (Q38). */
export type LaundryCompensationSettings = { maxMultiple: number };
/** Khách không lưu trú (Q39, đợt 2d), mặc định tắt. */
export type LaundryExternalGuestSettings = { enabled: boolean; qrVersion: number; maxOpenOrdersPerPhone: number };
export type LaundryOrderingSettings = {
  express: LaundryExpressSettings;
  schedule: LaundryScheduleSettings;
  priceAdjust: LaundryPriceAdjustSettings;
  compensation: LaundryCompensationSettings;
  externalGuests: LaundryExternalGuestSettings;
};
export type LaundryPickupSlot = { start: string; end: string; label: string };

export const DEFAULT_LAUNDRY_SETTINGS: LaundryOrderingSettings = {
  express: { enabled: true, surchargePercent: 50, turnaroundHours: 4 },
  schedule: {
    pickupSlots: ['07:00-09:00', '09:00-11:00', '13:00-15:00', '17:00-19:00'],
    cutoffTime: '10:00',
    returnTime: '18:00',
    slotDays: 2,
    extraDaysByService: { dry_clean: 1 },
    pickupDueMinutes: 30,
    guestConfirmMinutes: 30,
  },
  priceAdjust: { percent: 10, amount: 0 },
  compensation: { maxMultiple: 10 },
  externalGuests: { enabled: false, qrVersion: 1, maxOpenOrdersPerPhone: 3 },
};

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function parseSlot(slot: unknown): { start: string; end: string } | null {
  const [start, end] = String(slot ?? '').split('-').map(part => part.trim());
  if (!HHMM.test(start ?? '') || !HHMM.test(end ?? '') || start >= end) return null;
  return { start, end };
}

export function normalizeLaundrySettings(raw: Record<string, any> | null | undefined): LaundryOrderingSettings {
  const express = raw?.express ?? {};
  const schedule = raw?.schedule ?? {};
  const priceAdjust = raw?.priceAdjust ?? {};
  const compensation = raw?.compensation ?? {};
  const externalGuests = raw?.externalGuests ?? {};
  const defaults = DEFAULT_LAUNDRY_SETTINGS;
  const slots = Array.isArray(schedule.pickupSlots)
    ? schedule.pickupSlots.filter((slot: unknown) => parseSlot(slot)).map((slot: unknown) => String(slot).replace(/\s/g, ''))
    : defaults.schedule.pickupSlots;
  const extraDays: Partial<Record<LaundryServiceType, number>> = {};
  const rawExtra = schedule.extraDaysByService && typeof schedule.extraDaysByService === 'object'
    ? schedule.extraDaysByService
    : defaults.schedule.extraDaysByService;
  for (const [key, value] of Object.entries(rawExtra)) extraDays[key as LaundryServiceType] = Math.round(clampNumber(value, 0, 14, 0));
  return {
    express: {
      enabled: express.enabled !== undefined ? express.enabled !== false : defaults.express.enabled,
      surchargePercent: clampNumber(express.surchargePercent, 0, 300, defaults.express.surchargePercent),
      turnaroundHours: clampNumber(express.turnaroundHours, 1, 48, defaults.express.turnaroundHours),
    },
    schedule: {
      pickupSlots: slots,
      cutoffTime: HHMM.test(schedule.cutoffTime ?? '') ? schedule.cutoffTime : defaults.schedule.cutoffTime,
      returnTime: HHMM.test(schedule.returnTime ?? '') ? schedule.returnTime : defaults.schedule.returnTime,
      slotDays: Math.round(clampNumber(schedule.slotDays, 1, 7, defaults.schedule.slotDays)),
      extraDaysByService: extraDays,
      pickupDueMinutes: Math.round(clampNumber(schedule.pickupDueMinutes, 5, 24 * 60, defaults.schedule.pickupDueMinutes)),
      guestConfirmMinutes: Math.round(clampNumber(schedule.guestConfirmMinutes, 5, 24 * 60, defaults.schedule.guestConfirmMinutes)),
    },
    priceAdjust: {
      percent: clampNumber(priceAdjust.percent, 0, 100, defaults.priceAdjust.percent),
      amount: clampNumber(priceAdjust.amount, 0, 100_000_000, defaults.priceAdjust.amount),
    },
    compensation: {
      maxMultiple: clampNumber(compensation.maxMultiple, 0, 100, defaults.compensation.maxMultiple),
    },
    externalGuests: {
      enabled: externalGuests.enabled === true,
      qrVersion: Math.round(clampNumber(externalGuests.qrVersion, 1, 1_000_000, defaults.externalGuests.qrVersion)),
      maxOpenOrdersPerPhone: Math.round(clampNumber(externalGuests.maxOpenOrdersPerPhone, 1, 50, defaults.externalGuests.maxOpenOrdersPerPhone)),
    },
  };
}

// ─── Giờ theo múi giờ khách sạn ──────────────────────────────────────────────

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') };
}

function offsetMs(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Ngày `YYYY-MM-DD` theo giờ khách sạn. */
export function zonedDate(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Giờ `HH:MM` theo giờ khách sạn. */
export function zonedTime(date: Date, timeZone: string) {
  const p = zonedParts(date, timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** Thời điểm UTC của `ngày + giờ` theo giờ khách sạn. */
export function zonedDateTime(ymd: string, hhmm: string, timeZone: string): Date {
  const [year, month, day] = ymd.split('-').map(Number);
  const [hour, minute] = hhmm.split(':').map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = offsetMs(new Date(guess), timeZone);
  let result = guess - first;
  const second = offsetMs(new Date(result), timeZone);
  if (second !== first) result = guess - second;
  return new Date(result);
}

export function addDays(ymd: string, days: number) {
  const [year, month, day] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/** Các khung giờ lấy đồ còn chọn được (khung chưa kết thúc), trong `slotDays` ngày tới. */
export function listPickupSlots(settings: LaundryOrderingSettings, now: Date, timeZone: string): LaundryPickupSlot[] {
  const today = zonedDate(now, timeZone);
  const slots: LaundryPickupSlot[] = [];
  for (let offset = 0; offset < settings.schedule.slotDays; offset += 1) {
    const day = addDays(today, offset);
    for (const raw of settings.schedule.pickupSlots) {
      const slot = parseSlot(raw);
      if (!slot) continue;
      const start = zonedDateTime(day, slot.start, timeZone);
      const end = zonedDateTime(day, slot.end, timeZone);
      if (end.getTime() <= now.getTime()) continue;
      slots.push({ start: start.toISOString(), end: end.toISOString(), label: `${day} ${slot.start}-${slot.end}` });
    }
  }
  return slots;
}

/** Tìm khung giờ khách chọn (theo giờ bắt đầu); `null` nếu không còn hợp lệ. */
export function resolvePickupSlot(settings: LaundryOrderingSettings, pickupSlotStart: string, now: Date, timeZone: string) {
  const wanted = new Date(pickupSlotStart).getTime();
  if (!Number.isFinite(wanted)) return null;
  return listPickupSlots(settings, now, timeZone).find(slot => Math.abs(new Date(slot.start).getTime() - wanted) < 60_000) ?? null;
}

/**
 * Hạn trả đồ.
 * - Giặt nhanh: cuối khung lấy đồ (hoặc lúc đặt) + `turnaroundHours`.
 * - Giặt thường: ngày lấy đồ nếu đầu khung lấy đồ ≤ giờ chốt, ngược lại ngày hôm sau; cộng số ngày thêm
 *   lớn nhất của các loại giặt trong order; trả lúc `returnTime`. Không bao giờ sớm hơn lúc lấy đồ + 1 giờ.
 */
export function computePromisedAt(input: {
  settings: LaundryOrderingSettings;
  timeZone: string;
  pickupStart: Date;
  pickupEnd: Date;
  express: boolean;
  serviceTypes: LaundryServiceType[];
}): Date {
  const { settings, timeZone, pickupStart, pickupEnd } = input;
  if (input.express) return new Date(pickupEnd.getTime() + settings.express.turnaroundHours * 3_600_000);
  const pickupDay = zonedDate(pickupStart, timeZone);
  const beforeCutoff = zonedTime(pickupStart, timeZone) <= settings.schedule.cutoffTime;
  const extra = Math.max(0, ...input.serviceTypes.map(type => settings.schedule.extraDaysByService[type] ?? 0));
  let day = addDays(pickupDay, (beforeCutoff ? 0 : 1) + extra);
  let promised = zonedDateTime(day, settings.schedule.returnTime, timeZone);
  while (promised.getTime() < pickupEnd.getTime() + 3_600_000) {
    day = addDays(day, 1);
    promised = zonedDateTime(day, settings.schedule.returnTime, timeZone);
  }
  return promised;
}

/** Phụ phí giặt nhanh, làm tròn theo đơn vị tiền (VND làm tròn số nguyên). */
export function expressSurchargeAmount(subtotal: number, percent: number, currency: string) {
  const raw = (subtotal * percent) / 100;
  return currency === 'VND' ? Math.round(raw) : Math.round(raw * 100) / 100;
}

/**
 * Mức tăng tối đa không cần khách xác nhận (Q32), tính trên tổng lúc đặt.
 * Khách không đồng ý phạm vi lúc đặt → 0. Có cả % và số tiền → lấy mức nhỏ hơn.
 */
export function allowedPriceIncrease(declaredTotal: number, consent: { accepted?: boolean; percent?: number; amount?: number } | null | undefined) {
  if (!consent?.accepted) return 0;
  const byPercent = Number(consent.percent ?? 0) > 0 ? (declaredTotal * Number(consent.percent)) / 100 : null;
  const byAmount = Number(consent.amount ?? 0) > 0 ? Number(consent.amount) : null;
  if (byPercent === null && byAmount === null) return 0;
  if (byPercent === null) return byAmount!;
  if (byAmount === null) return byPercent;
  return Math.min(byPercent, byAmount);
}
