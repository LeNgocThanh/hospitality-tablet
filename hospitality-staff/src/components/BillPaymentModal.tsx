import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Banknote, QrCode, Undo2, X } from 'lucide-react';
import { Button, Input, Select } from '@hospitality/ui';
import { staffApi, type DiningBill, type DiningBillPayment, type DiningBillVietqr } from '../api/client';
import { formatDateTime, formatMoney } from '../lib/utils';

type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'other';

const METHOD_LABEL: Record<string, string> = {
  cash: 'Tiền mặt',
  card: 'Thẻ',
  bank_transfer: 'Chuyển khoản',
  qr: 'VietQR',
  room_charge: 'Ghi nợ phòng',
  other: 'Khác',
};

const KIND_LABEL: Record<string, string> = { payment: 'Thu', refund: 'Huỷ/hoàn', adjustment: 'Điều chỉnh' };

const ERROR_TEXT: Record<string, string> = {
  PAYMENT_EXCEEDS_BALANCE: 'Số tiền lớn hơn số còn phải thu. Nhập đúng số thu vào bill, tiền thối trả khách ngoài hệ thống.',
  INVALID_PAYMENT_AMOUNT: 'Số tiền không hợp lệ.',
  PAYMENT_METHOD_NOT_ALLOWED: 'Hình thức thanh toán này không thu tại bàn được.',
  DINING_SESSION_CLOSED: 'Bill đã đóng, không ghi thêm tiền được.',
  REFUND_REASON_REQUIRED: 'Cần nhập lý do huỷ khoản thu.',
  DINING_PAYMENT_ALREADY_VOIDED: 'Khoản thu này đã được huỷ trước đó.',
  REFUND_EXCEEDS_PAID: 'Số huỷ vượt quá số đã thu.',
  VIETQR_CONFIG_INCOMPLETE: 'Khách sạn chưa cấu hình đủ tài khoản VietQR.',
};

function errorText(err: any, fallback: string) {
  const code = err?.response?.data?.message;
  return (typeof code === 'string' && ERROR_TEXT[code]) || (typeof code === 'string' ? code : '') || err?.message || fallback;
}

function itemName(snapshot: any) {
  const name = snapshot?.name;
  if (!name) return 'Món';
  if (typeof name === 'string') return name;
  return name.vi ?? name.en ?? Object.values(name).find(Boolean) ?? 'Món';
}

interface BillPaymentModalProps {
  sessionId: string;
  hotelSlug: string;
  title: string;
  canCollect: boolean;
  onClose: () => void;
  /** Gọi sau mỗi lần bill thay đổi (thu, huỷ, tiền QR về) để bảng bàn cập nhật. */
  onChanged: () => void;
}

/**
 * Thu tiền tại bàn: xem bill (món, phí phục vụ, VAT, đã thu, còn lại), ghi tiền mặt/thẻ/chuyển khoản,
 * hiện VietQR cho khách quét (tiền về thì webhook tự ghi, màn này tự cập nhật), huỷ khoản thu nhập nhầm.
 */
export function BillPaymentModal({ sessionId, hotelSlug, title, canCollect, onClose, onChanged }: BillPaymentModalProps) {
  const [bill, setBill] = useState<DiningBill | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [vietqr, setVietqr] = useState<DiningBillVietqr | null>(null);
  const [vietqrImage, setVietqrImage] = useState('');
  const [showQr, setShowQr] = useState(false);
  const lastPaidRef = useRef<string | null>(null);

  const remaining = bill?.balance.remaining ?? 0;
  const currency = bill?.currency ?? 'VND';
  const closed = bill ? ['completed', 'cancelled'].includes(bill.status) : false;

  async function loadBill(silent = false) {
    if (!silent) setLoading(true);
    try {
      const { data } = await staffApi.diningBill(sessionId, { hotelSlug });
      if (lastPaidRef.current !== null && lastPaidRef.current !== data.paidTotal) onChanged();
      lastPaidRef.current = data.paidTotal;
      setBill(data);
      return data;
    } catch (err: any) {
      setError(errorText(err, 'Không tải được bill.'));
      return null;
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadBill().then(data => {
      if (data) setAmount(String(Math.max(0, data.balance.remaining)));
    });
  }, [sessionId]);

  // Đang hiện QR: hỏi lại bill mỗi 5 giây để thấy ngay khi tiền chuyển khoản về (webhook ghi vào bill).
  useEffect(() => {
    if (!showQr) return;
    const timer = window.setInterval(async () => {
      const data = await loadBill(true);
      if (data && data.balance.remaining <= 0) {
        setShowQr(false);
        setNotice('Đã nhận đủ tiền chuyển khoản.');
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [showQr, sessionId]);

  const change = useMemo(() => {
    const given = Number(received);
    const due = Number(amount);
    if (method !== 'cash' || !Number.isFinite(given) || !Number.isFinite(due) || given <= 0) return null;
    return given - due;
  }, [received, amount, method]);

  async function submitPayment() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setError(ERROR_TEXT.INVALID_PAYMENT_AMOUNT);
    if (value > remaining) return setError(ERROR_TEXT.PAYMENT_EXCEEDS_BALANCE);
    if (method === 'cash' && change !== null && change < 0) return setError('Tiền khách đưa ít hơn số thu.');
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await staffApi.recordDiningPayment(sessionId, {
        hotelSlug,
        amount: value,
        method,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      });
      lastPaidRef.current = data.session.paidTotal;
      setBill(data.session);
      setAmount(String(Math.max(0, data.session.balance.remaining)));
      setReceived('');
      setReference('');
      setNote('');
      setNotice(data.session.balance.remaining <= 0 ? 'Đã thu đủ. Có thể đóng bàn.' : `Đã ghi ${formatMoney(value, currency)}.`);
      onChanged();
    } catch (err: any) {
      setError(errorText(err, 'Không ghi được khoản thu.'));
    } finally {
      setSaving(false);
    }
  }

  async function voidPayment(payment: DiningBillPayment) {
    const reason = window.prompt(`Huỷ khoản thu ${formatMoney(payment.amount, currency)} (${METHOD_LABEL[payment.method] ?? payment.method}). Lý do:`, '');
    if (reason === null) return;
    if (!reason.trim()) return setError(ERROR_TEXT.REFUND_REASON_REQUIRED);
    setSaving(true);
    setError('');
    try {
      const { data } = await staffApi.voidDiningPayment(sessionId, payment.id, { hotelSlug, reason: reason.trim() });
      lastPaidRef.current = data.session.paidTotal;
      setBill(data.session);
      setAmount(String(Math.max(0, data.session.balance.remaining)));
      setNotice('Đã huỷ khoản thu.');
      onChanged();
    } catch (err: any) {
      setError(errorText(err, 'Không huỷ được khoản thu.'));
    } finally {
      setSaving(false);
    }
  }

  async function openVietqr() {
    setError('');
    setSaving(true);
    try {
      const { data } = await staffApi.diningBillVietqr(sessionId, { hotelSlug });
      if (!data.enabled) {
        setError(data.paid ? 'Bill đã trả đủ.' : 'Khách sạn chưa bật VietQR cho nhà hàng.');
        return;
      }
      setVietqr(data);
      setVietqrImage(data.qrPayload ? await QRCode.toDataURL(data.qrPayload, { width: 280, margin: 1 }) : data.qrImageUrl ?? '');
      setShowQr(true);
    } catch (err: any) {
      setError(errorText(err, 'Không tạo được mã VietQR.'));
    } finally {
      setSaving(false);
    }
  }

  const items = bill?.orders.filter(order => order.status !== 'cancelled' && order.status !== 'draft').flatMap(order => order.items) ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-base font-black text-slate-900">Thu tiền · {title}</p>
            {bill && <p className="text-xs font-semibold text-slate-500">Bill {bill.sessionCode}</p>}
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-xl p-2 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{error}</p>}
          {notice && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">{notice}</p>}

          {loading || !bill ? (
            <p className="py-8 text-center text-sm font-semibold text-slate-500">{loading ? 'Đang tải bill...' : 'Không có dữ liệu bill.'}</p>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-3 text-sm">
                {items.length === 0 ? (
                  <p className="text-slate-500">Chưa có món đã xác nhận.</p>
                ) : (
                  <ul className="space-y-1">
                    {items.map(item => (
                      <li key={item.id} className="flex justify-between gap-3">
                        <span className="text-slate-700">{itemName(item.itemSnapshot)} <span className="text-slate-400">x{item.quantity}</span></span>
                        <span className="font-semibold text-slate-800">{formatMoney(item.lineTotal, currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 space-y-1 border-t border-slate-200 pt-2 text-xs font-semibold text-slate-600">
                  <Row label="Tiền món" value={formatMoney(bill.subtotal, currency)} />
                  {Number(bill.discountTotal) > 0 && <Row label="Giảm giá" value={`-${formatMoney(bill.discountTotal, currency)}`} />}
                  {Number(bill.serviceChargeTotal) > 0 && <Row label={`Phí phục vụ${bill.billingSnapshot?.serviceChargePercent ? ` ${bill.billingSnapshot.serviceChargePercent}%` : ''}`} value={formatMoney(bill.serviceChargeTotal, currency)} />}
                  {Number(bill.vatTotal) > 0 && <Row label={`VAT${bill.billingSnapshot?.vatPercent ? ` ${bill.billingSnapshot.vatPercent}%` : ''}${bill.billingSnapshot?.pricesIncludeVat ? ' (đã gồm trong giá)' : ''}`} value={formatMoney(bill.vatTotal, currency)} />}
                  {Number(bill.roundingTotal) !== 0 && <Row label="Làm tròn" value={formatMoney(bill.roundingTotal, currency)} />}
                  <Row label="Tổng bill" value={formatMoney(bill.total, currency)} strong />
                  <Row label="Đã thu" value={formatMoney(bill.paidTotal, currency)} />
                  {bill.balance.overpaid > 0
                    ? <Row label="Thu thừa (cần tra soát)" value={formatMoney(bill.balance.overpaid, currency)} tone="text-amber-700" strong />
                    : <Row label="Còn phải thu" value={formatMoney(remaining, currency)} tone={remaining > 0 ? 'text-rose-700' : 'text-emerald-700'} strong />}
                </div>
              </div>

              {canCollect && !closed && remaining > 0 && (
                <div className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3">
                  <p className="text-xs font-black uppercase tracking-wide text-emerald-700">Ghi khoản thu</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Select value={method} onChange={event => setMethod(event.target.value as PaymentMethod)} className="rounded-xl text-sm font-bold">
                      <option value="cash">Tiền mặt</option>
                      <option value="card">Thẻ</option>
                      <option value="bank_transfer">Chuyển khoản (đã kiểm tra)</option>
                      <option value="other">Khác</option>
                    </Select>
                    <Input type="number" min={0} value={amount} onChange={event => setAmount(event.target.value)} placeholder="Số tiền thu" className="rounded-xl text-sm font-bold" />
                  </div>
                  {method === 'cash' && (
                    <div className="grid grid-cols-2 items-center gap-2">
                      <Input type="number" min={0} value={received} onChange={event => setReceived(event.target.value)} placeholder="Khách đưa (để tính tiền thối)" className="rounded-xl text-sm" />
                      <p className={`text-sm font-bold ${change !== null && change < 0 ? 'text-rose-700' : 'text-slate-700'}`}>
                        {change === null ? '' : change < 0 ? `Thiếu ${formatMoney(-change, currency)}` : `Thối lại ${formatMoney(change, currency)}`}
                      </p>
                    </div>
                  )}
                  {method !== 'cash' && (
                    <Input value={reference} onChange={event => setReference(event.target.value)} placeholder={method === 'card' ? 'Mã giao dịch máy POS' : 'Mã giao dịch / nội dung chuyển khoản'} className="rounded-xl text-sm" />
                  )}
                  <Input value={note} onChange={event => setNote(event.target.value)} placeholder="Ghi chú (không bắt buộc)" className="rounded-xl text-sm" />
                  <div className="grid grid-cols-2 gap-2">
                    <Button onClick={submitPayment} loading={saving} className="cursor-pointer rounded-xl bg-emerald-600 text-sm font-extrabold text-white hover:bg-emerald-700">
                      <Banknote className="h-4 w-4" /> Ghi thu
                    </Button>
                    <Button onClick={openVietqr} loading={saving} className="cursor-pointer rounded-xl bg-indigo-600 text-sm font-extrabold text-white hover:bg-indigo-700">
                      <QrCode className="h-4 w-4" /> VietQR cho khách
                    </Button>
                  </div>
                </div>
              )}

              {showQr && vietqr && (
                <div className="space-y-2 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-3 text-center">
                  {vietqrImage && <img src={vietqrImage} alt="VietQR" className="mx-auto h-64 w-64 rounded-xl bg-white p-2" />}
                  <p className="text-sm font-black text-slate-900">{formatMoney(vietqr.amount, currency)}</p>
                  <p className="text-xs font-semibold text-slate-600">
                    {[vietqr.bankCode, vietqr.accountNo, vietqr.accountName].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-xs text-slate-500">Nội dung: <span className="font-mono font-bold">{vietqr.transferContent}</span></p>
                  <p className="text-xs text-indigo-700">Đang chờ tiền về, bill tự cập nhật khi ngân hàng báo.</p>
                  <button type="button" onClick={() => setShowQr(false)} className="cursor-pointer text-xs font-bold text-slate-500 underline">Ẩn QR</button>
                </div>
              )}

              {!canCollect && remaining > 0 && (
                <p className="text-xs font-semibold text-slate-500">Bạn không có quyền ghi thanh toán; nhờ thu ngân thu tiền.</p>
              )}

              <div className="space-y-2">
                <p className="text-xs font-black uppercase tracking-wide text-slate-400">Các khoản đã ghi</p>
                {bill.payments.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có khoản nào.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {bill.payments.map(payment => {
                      const voided = Boolean(payment.metadata?.voidedByPaymentId);
                      return (
                        <li key={payment.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800">
                              {KIND_LABEL[payment.kind] ?? payment.kind} · {METHOD_LABEL[payment.method] ?? payment.method} · {formatMoney(payment.amount, currency)}
                              {voided && <span className="ml-1 text-rose-600">(đã huỷ)</span>}
                            </p>
                            <p className="truncate text-slate-500">
                              {[formatDateTime(payment.createdAt), payment.actor, payment.reference, payment.note].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                          {canCollect && !closed && payment.kind === 'payment' && payment.method !== 'qr' && !voided && (
                            <button type="button" disabled={saving} onClick={() => voidPayment(payment)} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 font-bold text-rose-600 hover:bg-rose-50">
                              <Undo2 className="h-3.5 w-3.5" /> Huỷ
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'text-sm font-black' : ''} ${tone ?? ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
