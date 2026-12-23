import { computeBill, resolveServiceBilling } from './billing-calc';
import { normalizeHotelBillingPolicy } from './billing-policy';
import { summarizeLedger } from './service-ledger';
import { summarizeLedgerRows } from './service-ledger.service';

describe('summarizeLedger (đợt 2b)', () => {
  const total = '200000';

  it('chưa thu → unpaid; thu một phần → partial; đủ → paid', () => {
    expect(summarizeLedger({ total, rows: [] })).toMatchObject({ status: 'unpaid', remaining: 200000 });
    expect(summarizeLedger({ total, rows: [{ kind: 'payment', amount: '150000' }] })).toMatchObject({ status: 'partial', paidTotal: 150000, remaining: 50000 });
    expect(summarizeLedger({ total, rows: [{ kind: 'payment', amount: '150000' }, { kind: 'payment', amount: '50000' }] }))
      .toMatchObject({ status: 'paid', remaining: 0, overpaid: 0 });
  });

  it('thừa tiền: paid và hiện tiền thừa', () => {
    expect(summarizeLedger({ total, rows: [{ kind: 'payment', amount: '250000' }] })).toMatchObject({ status: 'paid', overpaid: 50000 });
  });

  it('ghi phòng → room_charged; lễ tân thu lúc checkout → paid (tính là tiền đã thu)', () => {
    const charged = [{ kind: 'room_charge', amount: '200000' }];
    expect(summarizeLedger({ total, rows: charged })).toMatchObject({ status: 'room_charged', roomChargeOpen: 200000, paidTotal: 0 });
    expect(summarizeLedger({ total, rows: [...charged, { kind: 'room_settlement', amount: '200000' }] }))
      .toMatchObject({ status: 'paid', roomChargeOpen: 0, paidTotal: 200000 });
  });

  it('huỷ ghi phòng → về unpaid nhưng ghi nhận đã từng hoàn/huỷ', () => {
    expect(summarizeLedger({ total, rows: [{ kind: 'room_charge', amount: '200000' }, { kind: 'room_charge_void', amount: '-200000' }] }))
      .toMatchObject({ status: 'refunded', roomChargeOpen: 0 });
  });

  it('điều chỉnh phần thiếu được coi như đã phủ', () => {
    expect(summarizeLedger({ total, rows: [{ kind: 'payment', amount: '199000' }, { kind: 'adjustment', amount: '1000' }] }))
      .toMatchObject({ status: 'paid', adjustmentTotal: 1000, paidTotal: 199000 });
  });

  it('hoàn tiền: hoàn một phần → partial; hoàn hết → refunded', () => {
    const paid = { kind: 'payment', amount: '200000' };
    expect(summarizeLedger({ total, rows: [paid, { kind: 'refund', amount: '-80000' }] })).toMatchObject({ status: 'partial', paidTotal: 120000, refundedTotal: 80000 });
    expect(summarizeLedger({ total, rows: [paid, { kind: 'refund', amount: '-200000' }] })).toMatchObject({ status: 'refunded', paidTotal: 0 });
  });

  it('đơn huỷ: còn tiền → refund_due; hoàn xong → refunded; chưa từng thu → voided', () => {
    expect(summarizeLedger({ total, cancelled: true, rows: [{ kind: 'payment', amount: '200000' }] })).toMatchObject({ status: 'refund_due', due: 0, overpaid: 200000 });
    expect(summarizeLedger({ total, cancelled: true, rows: [{ kind: 'payment', amount: '200000' }, { kind: 'refund', amount: '-200000' }] })).toMatchObject({ status: 'refunded' });
    expect(summarizeLedger({ total, cancelled: true, rows: [] })).toMatchObject({ status: 'voided' });
  });
});

describe('summarizeLedgerRows (báo cáo)', () => {
  it('tách thu theo phương thức, hoàn, điều chỉnh, ghi phòng', () => {
    const result = summarizeLedgerRows([
      { kind: 'payment', amount: '100000', method: 'cash' },
      { kind: 'payment', amount: '50000', method: 'qr' },
      { kind: 'refund', amount: '-20000', method: 'cash' },
      { kind: 'adjustment', amount: '1000', method: 'other' },
      { kind: 'room_charge', amount: '300000', method: 'room' },
      { kind: 'room_settlement', amount: '300000', method: 'card' },
    ]);
    expect(result).toEqual({
      collected: 450000,
      refunded: 20000,
      netCollected: 430000,
      adjustments: 1000,
      roomCharged: 300000,
      roomSettled: 300000,
      roomVoided: 0,
      compensationPaid: 0,
      byMethod: { cash: 80000, qr: 50000, card: 300000 },
    });
  });
});

describe('Bộ tính phí/thuế dùng chung (Q36)', () => {
  it('laundry mặc định VAT 8% đã gồm trong giá: tổng không đổi, tách VAT', () => {
    const snapshot = resolveServiceBilling({}, 'laundry');
    expect(snapshot).toMatchObject({ vatPercent: 8, pricesIncludeVat: true, serviceChargePercent: 0 });
    const bill = computeBill({ subtotal: 300000, discountTotal: 0, snapshot, currency: 'VND' });
    expect(bill).toMatchObject({ total: 300000, vatTotal: 22222, vatIncluded: true });
  });

  it('khách sạn cấu hình giá chưa gồm VAT: cộng thêm VAT', () => {
    const snapshot = resolveServiceBilling({ laundry: { billing: { pricesIncludeVat: false } } }, 'laundry');
    expect(computeBill({ subtotal: 300000, discountTotal: 0, snapshot, currency: 'VND' })).toMatchObject({ total: 324000, vatTotal: 24000 });
  });

  it('restaurant chưa cấu hình: không phí, không VAT (như cũ)', () => {
    expect(resolveServiceBilling({}, 'restaurant')).toMatchObject({ vatPercent: 0, serviceChargePercent: 0 });
  });
});

describe('normalizeHotelBillingPolicy', () => {
  it('mặc định: ghi phòng bật, hạn mức 5 triệu, ngưỡng duyệt hoàn 500 nghìn', () => {
    expect(normalizeHotelBillingPolicy({})).toEqual({ roomCharge: { enabled: true, limitPerRoom: 5_000_000 }, refundApprovalThreshold: 500_000 });
  });

  it('đọc cấu hình; giá trị sai thì về mặc định; 0 = không giới hạn', () => {
    expect(normalizeHotelBillingPolicy({ billing: { roomCharge: { enabled: false, limitPerRoom: 0 }, refundApprovalThreshold: -5 } }))
      .toEqual({ roomCharge: { enabled: false, limitPerRoom: 0 }, refundApprovalThreshold: 500_000 });
  });
});
