/** Lõi thuần JS của thư viện `qrcode` (không có trong @types/qrcode). Chỉ khai báo phần màn Bàn dùng. */
declare module 'qrcode/lib/core/qrcode' {
  export function create(
    text: string,
    options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
  ): { modules: { size: number; get(row: number, col: number): number | boolean } };
}
