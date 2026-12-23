import { roundMoney } from './billing-calc';
import type { ServicePaymentKind } from './entities/service-payment.entity';

/**
 * Trạng thái thanh toán tính từ sổ (đợt 2b), không còn đặt tay:
 * - `unpaid`: chưa thu gì; `partial`: thu một phần; `paid`: đủ;
 * - `room_charged`: đủ nhờ khoản ghi vào phòng còn chờ thu lúc checkout;
 * - `refund_due`: đơn đã huỷ nhưng còn tiền của khách (cần hoàn);
 * - `refunded`: đã hoàn hết; `voided`: đơn huỷ chưa từng thu.
 */
export type LedgerPaymentStatus = 'unpaid' | 'partial' | 'paid' | 'room_charged' | 'refund_due' | 'refunded' | 'voided';

export type LedgerRow = { kind: ServicePaymentKind | string; amount: string | number };

export type LedgerSummary = {
  /** Tiền thật đã thu, trừ phần đã hoàn. */
  paidTotal: number;
  refundedTotal: number;
  /** Khoản ghi phòng còn chờ thu. */
  roomChargeOpen: number;
  adjustmentTotal: number;
  /** Tiền khách sạn bồi thường cho khách (đợt 2c), không tính vào trạng thái thanh toán. */
  compensationTotal: number;
  /** Số khách phải trả (đơn huỷ: 0). */
  due: number;
  remaining: number;
  overpaid: number;
  status: LedgerPaymentStatus;
};

const EPS = 0.005;

export function summarizeLedger(input: { total: string | number; cancelled?: boolean; currency?: string; rows: LedgerRow[] }): LedgerSummary {
  const sum = (...kinds: string[]) => input.rows.filter(row => kinds.includes(row.kind)).reduce((acc, row) => acc + Number(row.amount ?? 0), 0);
  const currency = input.currency;
  const payments = sum('payment', 'room_settlement');
  const refunds = sum('refund');
  const paidTotal = roundMoney(payments + refunds, currency);
  const roomChargeOpen = roundMoney(sum('room_charge') - sum('room_settlement') + sum('room_charge_void'), currency);
  const adjustmentTotal = roundMoney(sum('adjustment'), currency);
  const covered = roundMoney(paidTotal + roomChargeOpen + adjustmentTotal, currency);
  const due = input.cancelled ? 0 : Math.max(0, roundMoney(Number(input.total ?? 0), currency));
  const diff = roundMoney(due - covered, currency);
  const remaining = Math.max(0, diff);
  const overpaid = Math.max(0, -diff);
  const everRefunded = input.rows.some(row => row.kind === 'refund' || row.kind === 'room_charge_void');

  let status: LedgerPaymentStatus;
  if (input.cancelled) {
    if (paidTotal > EPS || roomChargeOpen > EPS) status = 'refund_due';
    else status = everRefunded ? 'refunded' : 'voided';
  } else if (covered <= EPS && due > EPS) {
    status = everRefunded ? 'refunded' : 'unpaid';
  } else if (remaining > EPS) {
    status = 'partial';
  } else {
    status = roomChargeOpen > EPS ? 'room_charged' : 'paid';
  }
  return { paidTotal, refundedTotal: roundMoney(-refunds, currency), roomChargeOpen, adjustmentTotal, compensationTotal: roundMoney(-sum('compensation'), currency), due, remaining, overpaid, status };
}

/** Còn tiền/khoản ghi phòng của khách trên đơn (huỷ đơn phải xử lý trước). */
export function ledgerHasMoney(summary: Pick<LedgerSummary, 'paidTotal' | 'roomChargeOpen'>) {
  return summary.paidTotal > EPS || summary.roomChargeOpen > EPS;
}
