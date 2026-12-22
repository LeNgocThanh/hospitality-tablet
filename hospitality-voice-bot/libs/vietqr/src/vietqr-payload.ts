/**
 * Sinh chuỗi VietQR theo chuẩn EMVCo QR / NAPAS (A10), để app tự vẽ QR mà không gửi
 * số tài khoản, số tiền, nội dung sang dịch vụ ngoài.
 *
 * Cấu trúc (mỗi trường: ID 2 số + độ dài 2 số + giá trị):
 * - 00 = "01" (phiên bản payload), 01 = "12" (QR động, có số tiền);
 * - 38 = thông tin người nhận: 00 GUID NAPAS `A000000727`, 01 = { 00 BIN ngân hàng, 01 số tài khoản }, 02 `QRIBFTTA` (chuyển tới tài khoản);
 * - 53 = "704" (VND), 54 = số tiền, 58 = "VN";
 * - 62 = dữ liệu thêm: 08 nội dung chuyển khoản;
 * - 63 = CRC16-CCITT (khởi tạo 0xFFFF, đa thức 0x1021) tính trên toàn chuỗi kể cả "6304".
 */

/** Mã ngắn → BIN của một số ngân hàng phổ biến. Nên nhập thẳng BIN 6 số trong settings và quét thử trước khi go-live. */
const BANK_BIN_BY_CODE: Record<string, string> = {
  VCB: '970436',
  VIETCOMBANK: '970436',
  BIDV: '970418',
  ICB: '970415',
  VIETINBANK: '970415',
  VBA: '970405',
  AGRIBANK: '970405',
  TCB: '970407',
  TECHCOMBANK: '970407',
  MB: '970422',
  MBBANK: '970422',
  ACB: '970416',
  VPB: '970432',
  VPBANK: '970432',
  TPB: '970423',
  TPBANK: '970423',
  STB: '970403',
  SACOMBANK: '970403',
  HDB: '970437',
  HDBANK: '970437',
  VIB: '970441',
  SHB: '970443',
  EIB: '970431',
  EXIMBANK: '970431',
  MSB: '970426',
  OCB: '970448',
  SEAB: '970440',
  SEABANK: '970440',
};

export function resolveBankBin(bankCode?: string) {
  const value = String(bankCode ?? '').trim().toUpperCase();
  if (/^\d{6}$/.test(value)) return value;
  return BANK_BIN_BY_CODE[value.replace(/[^A-Z]/g, '')];
}

function field(id: string, value: string) {
  if (value.length > 99) throw new Error(`VIETQR_FIELD_TOO_LONG:${id}`);
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

export function crc16Ccitt(input: string) {
  let crc = 0xffff;
  for (let index = 0; index < input.length; index += 1) {
    crc ^= input.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Trả chuỗi payload, hoặc `undefined` nếu không xác định được BIN / dữ liệu không hợp lệ
 * (khi đó app dùng ảnh `qrImageUrl` như trước).
 */
export function buildVietqrPayload(input: { bankBin?: string; accountNo?: string; amount?: number; addInfo?: string }) {
  const bin = resolveBankBin(input.bankBin);
  const accountNo = String(input.accountNo ?? '').replace(/\s+/g, '');
  if (!bin || !/^[0-9A-Za-z]{1,19}$/.test(accountNo)) return undefined;
  const amount = Math.round(Number(input.amount ?? 0));
  // Nội dung chỉ giữ ASCII chữ/số/khoảng trắng để mọi app ngân hàng đọc được.
  const addInfo = String(input.addInfo ?? '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, 50);
  const beneficiary = field('00', bin) + field('01', accountNo);
  const merchantInfo = field('00', 'A000000727') + field('01', beneficiary) + field('02', 'QRIBFTTA');
  let payload = field('00', '01')
    + field('01', amount > 0 ? '12' : '11')
    + field('38', merchantInfo)
    + field('53', '704')
    + (amount > 0 ? field('54', String(amount)) : '')
    + field('58', 'VN')
    + (addInfo ? field('62', field('08', addInfo)) : '');
  payload += '6304';
  return payload + crc16Ccitt(payload);
}
