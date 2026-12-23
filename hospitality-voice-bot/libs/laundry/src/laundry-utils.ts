import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Crockford base32 (giống mã bill nhà hàng): không có I, L, O, U để khách đọc/gõ không nhầm.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const LAUNDRY_CODE_PREFIX = 'LD';
export const LAUNDRY_CODE_BODY_LENGTH = 8;

/** Giới hạn đầu vào khi khách tạo order. */
export const LAUNDRY_MAX_LINE_QUANTITY = 99;
export const LAUNDRY_MAX_ORDER_LINES = 50;

/**
 * Mã order ngẫu nhiên, chỉ chữ in hoa và số, không dấu `-` (nhiều app ngân hàng bỏ ký tự đặc biệt
 * trong nội dung chuyển khoản). Ví dụ `LD7K3QX9AB`.
 */
export function generateLaundryOrderCode() {
  const bytes = randomBytes(LAUNDRY_CODE_BODY_LENGTH);
  let body = '';
  for (const byte of bytes) body += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return `${LAUNDRY_CODE_PREFIX}${body}`;
}

/**
 * Mã order cũ dạng `LD-XXXXXXXX` (sinh theo thời gian, trước đợt 1). Nội dung chuyển khoản không có `-`,
 * nên khi tìm theo mã `LDXXXXXXXX` không thấy thì thử thêm dạng có `-`.
 */
export function legacyLaundryOrderCode(code: string) {
  if (!code.startsWith(LAUNDRY_CODE_PREFIX) || code.startsWith(`${LAUNDRY_CODE_PREFIX}-`)) return null;
  return `${LAUNDRY_CODE_PREFIX}-${code.slice(LAUNDRY_CODE_PREFIX.length)}`;
}

export const LAUNDRY_MIN_WEIGHT_KG = 0.1;
export const LAUNDRY_MAX_WEIGHT_KG = 100;

/** Số kg hợp lệ, làm tròn 0,1 kg; sai thì `null`. */
export function normalizeLaundryWeight(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const num = Math.round(Number(value) * 10) / 10;
  if (!Number.isFinite(num) || num < LAUNDRY_MIN_WEIGHT_KG || num > LAUNDRY_MAX_WEIGHT_KG) return null;
  return num;
}

/**
 * Tiền một dòng (Q31): theo món = số món × giá; theo kg = max(số kg, kg tối thiểu) × giá.
 * Chưa làm tròn theo tiền tệ (bên gọi làm tròn).
 */
export function laundryLineAmount(input: { unit?: string | null; unitPrice: number; quantity: number; weightKg?: number | null; minWeightKg?: number | string | null }) {
  if (input.unit === 'per_kg') {
    const weight = Number(input.weightKg ?? 0);
    const billed = Math.max(weight, Number(input.minWeightKg ?? 0) || 0);
    return { amount: billed * input.unitPrice, billedWeightKg: Math.round(billed * 10) / 10 };
  }
  return { amount: input.quantity * input.unitPrice, billedWeightKg: null };
}

function publicQrSecret() {
  const secret = process.env.LAUNDRY_QR_SECRET || process.env.TABLE_QR_SECRET || process.env.GUEST_TOKEN_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('LAUNDRY_QR_SECRET_MISSING');
  return secret;
}

/**
 * Chữ ký QR công khai cho khách ngoài (Q39, đợt 2d): chỉ `hotel + version`, không chứa API key.
 * Tăng `externalGuests.qrVersion` thì mọi QR đã in hết hiệu lực.
 */
export function signLaundryPublicQr(hotelId: string, version: number) {
  return createHmac('sha256', publicQrSecret()).update(`laundry-public-qr:${hotelId}:${version}`).digest('base64url').slice(0, 32);
}

export function verifyLaundryPublicQr(hotelId: string, version: number, signature?: string | null) {
  if (!signature || typeof signature !== 'string') return false;
  const expected = Buffer.from(signLaundryPublicQr(hotelId, version));
  const provided = Buffer.from(signature);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/** Số điện thoại khách ngoài: 8–15 chữ số, cho phép `+`, khoảng trắng, `.`, `-`. Trả về dạng chỉ số. */
export function normalizeGuestPhone(value?: string | null) {
  const raw = String(value ?? '').trim();
  if (!/^\+?[\d\s.\-]{8,24}$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return raw.startsWith('+') ? `+${digits}` : digits;
}

function guestTokenSecret() {
  const secret = process.env.GUEST_TOKEN_SECRET || process.env.JWT_SECRET;
  if (!secret) throw new Error('GUEST_TOKEN_SECRET_MISSING');
  return secret;
}

function sign(orderId: string) {
  return createHmac('sha256', guestTokenSecret()).update(`laundry-order:${orderId}`).digest('base64url');
}

/**
 * Token cho khách xem/huỷ/thanh toán đúng order của mình (header `X-Guest-Token`).
 * Dạng `<orderId>.<hmac>`, không cần lưu DB. Thay cho `sessionId` do client tự đặt.
 */
export function createLaundryGuestToken(orderId: string) {
  return `${orderId}.${sign(orderId)}`;
}

/** Trả `orderId` nếu token hợp lệ, ngược lại `null`. */
export function verifyLaundryGuestToken(token?: string | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const orderId = token.slice(0, dot);
  const provided = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(orderId));
  if (provided.length !== expected.length) return null;
  return timingSafeEqual(provided, expected) ? orderId : null;
}
