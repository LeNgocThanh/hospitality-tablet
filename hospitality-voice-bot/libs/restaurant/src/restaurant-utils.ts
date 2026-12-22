import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export const DEFAULT_HOTEL_TIMEZONE = 'Asia/Ho_Chi_Minh';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Thứ trong tuần và giờ:phút theo múi giờ của khách sạn.
 * Không dùng `Date#getHours()` vì nó theo múi giờ của máy chủ (container thường là UTC).
 */
export function zonedClock(date: Date, timeZone?: string): { dayIndex: number; hours: number; minutes: number } {
  const format = (tz: string) => new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timeZone || DEFAULT_HOTEL_TIMEZONE);
  } catch {
    parts = format(DEFAULT_HOTEL_TIMEZONE);
  }
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  const hours = Number(get('hour')) % 24;
  return { dayIndex: WEEKDAYS.indexOf(get('weekday')), hours, minutes: Number(get('minute')) };
}

// Crockford base32: không có I, L, O, U để khách đọc/gõ không nhầm.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RESTAURANT_CODE_BODY_LENGTH = 8;

/**
 * Mã bill/order ngẫu nhiên, chỉ chữ in hoa và số, không dấu `-` (nhiều app ngân hàng bỏ ký tự đặc biệt
 * trong nội dung chuyển khoản). Ví dụ `DS7K3QX9AB`.
 */
export function generateRestaurantCode(prefix: 'DS' | 'FO') {
  const bytes = randomBytes(RESTAURANT_CODE_BODY_LENGTH);
  let body = '';
  for (const byte of bytes) body += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return `${prefix}${body}`;
}

function guestTokenSecret() {
  const secret = process.env.GUEST_TOKEN_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('GUEST_TOKEN_SECRET_MISSING');
  return secret;
}

function sign(diningSessionId: string) {
  return createHmac('sha256', guestTokenSecret()).update(`dining-session:${diningSessionId}`).digest('base64url');
}

/**
 * Token cho khách xem/huỷ/thanh toán đúng bill của mình khi dùng key không gắn vị trí
 * (QR bàn dùng chung, đặt online). Dạng `<diningSessionId>.<hmac>`, không cần lưu DB.
 * Tạm thời cho tới khi có phiên bàn (Q25/T2) và lượt lưu trú (`stayId`).
 */
export function createDiningGuestToken(diningSessionId: string) {
  return `${diningSessionId}.${sign(diningSessionId)}`;
}

/** Trả `diningSessionId` nếu token hợp lệ, ngược lại `null`. */
export function verifyDiningGuestToken(token?: string | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const diningSessionId = token.slice(0, dot);
  const provided = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(diningSessionId));
  if (provided.length !== expected.length) return null;
  return timingSafeEqual(provided, expected) ? diningSessionId : null;
}

function tableQrSecret() {
  const secret = process.env.TABLE_QR_SECRET || process.env.GUEST_TOKEN_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('TABLE_QR_SECRET_MISSING');
  return secret;
}

/**
 * Chữ ký của QR bàn (Q25/T2). QR chỉ chứa `hotel + tableCode + version + sig`, không chứa API key.
 * Đổi `qrVersion` của bàn thì mọi QR in trước đó hết hiệu lực.
 */
export function signTableQr(hotelId: string, tableCode: string, version: number) {
  return createHmac('sha256', tableQrSecret()).update(`table-qr:${hotelId}:${tableCode}:${version}`).digest('base64url').slice(0, 32);
}

export function verifyTableQr(hotelId: string, tableCode: string, version: number, signature?: string | null) {
  if (!signature || typeof signature !== 'string') return false;
  const expected = Buffer.from(signTableQr(hotelId, tableCode, version));
  const provided = Buffer.from(signature);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/** Che số điện thoại khi trả về phía khách: `0901234567` → `090****567`. */
export function maskPhone(phone?: string | null) {
  if (!phone) return phone ?? undefined;
  const digits = String(phone);
  if (digits.length <= 6) return '*'.repeat(digits.length);
  return `${digits.slice(0, 3)}${'*'.repeat(digits.length - 6)}${digits.slice(-3)}`;
}
