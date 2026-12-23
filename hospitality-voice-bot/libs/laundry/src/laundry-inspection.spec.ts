import { LaundryIncident, LaundryOrder, LaundryOrderLine, LaundryStatusLog } from './entities/laundry.entity';
import {
  compensationCap,
  computeInspectionTotals,
  inspectionNeedsGuest,
  LaundryInspectionService,
  normalizeCondition,
  normalizePhotos,
} from './laundry-inspection.service';
import { allowedPriceIncrease, normalizeLaundrySettings } from './laundry-schedule';
import { canTransitionLaundryStatus } from './laundry.service';

const settings = normalizeLaundrySettings({});

function makeOrder(patch: Partial<LaundryOrder> = {}): LaundryOrder {
  return {
    id: 'o1', hotelId: 'h1', orderCode: 'LD-1', status: 'accepted', currency: 'VND', express: false,
    subtotal: '100000.00', expressSurcharge: '0.00', serviceChargeTotal: '0.00', vatTotal: '0.00', roundingTotal: '0.00', total: '100000.00',
    billingSnapshot: null, pendingRevision: null,
    metadata: { declaredTotal: 100000, priceAdjustConsent: { accepted: true, percent: 10, amount: 0 } },
    ...patch,
  } as any;
}

function makeLine(patch: Partial<LaundryOrderLine> = {}): LaundryOrderLine {
  return { id: 'l1', hotelId: 'h1', orderId: 'o1', itemId: 'shirt', priceId: 'p-wash', serviceType: 'wash', quantity: 2, unitPrice: '50000.00', lineTotal: '100000.00', itemSnapshot: { name: 'Áo' }, metadata: {}, condition: null, createdAt: new Date(), ...patch } as any;
}

function setup(order: LaundryOrder, lines: LaundryOrderLine[], incident?: Partial<LaundryIncident>) {
  const saved: Record<string, any[]> = { order: [], line: [], log: [], incident: [] };
  const repo = (key: string, extra: Record<string, any> = {}) => ({
    create: (value: any) => value,
    save: jest.fn(async (value: any) => { saved[key].push(value); return value; }),
    ...extra,
  });
  const repos = new Map<any, any>([
    [LaundryOrder, repo('order')],
    [LaundryOrderLine, repo('line', { find: async () => lines, findOne: async ({ where }: any) => lines.find(line => line.id === where.id) ?? null })],
    [LaundryStatusLog, repo('log')],
    [LaundryIncident, repo('incident', { findOne: async () => (incident ? { ...incident } : null) })],
  ]);
  const manager = { getRepository: (entity: any) => repos.get(entity) };
  const laundry = {
    withLockedOrder: jest.fn(async (_h: string, _id: string, fn: any) => fn(manager, order)),
    applyLedgerState: jest.fn(async () => undefined),
    getOrder: jest.fn(async () => ({ ...order, lines })),
    rowBase: () => ({ hotelId: 'h1', targetType: 'laundry_order', targetId: 'o1', currency: 'VND' }),
  };
  const ledger = { record: jest.fn(async (_m: any, row: any) => ({ id: 'pay1', ...row })) };
  const prices = [
    { id: 'p-wash', itemId: 'shirt', serviceType: 'wash', price: '50000', currency: 'VND', enabled: true },
    { id: 'p-dry', itemId: 'shirt', serviceType: 'dry_clean', price: '80000', currency: 'VND', enabled: true },
    { id: 'p-sock', itemId: 'sock', serviceType: 'wash', price: '5000', currency: 'VND', enabled: true },
  ];
  const itemRepo = { findBy: async () => [{ id: 'shirt', name: 'Áo' }, { id: 'sock', name: 'Tất' }] };
  const priceRepo = { findBy: async () => prices };
  const incidentRepo = { findOne: async () => (incident ? { ...incident } : null) };
  const service = new LaundryInspectionService(laundry as any, ledger as any, itemRepo as any, priceRepo as any, incidentRepo as any);
  return { service, laundry, ledger, saved };
}

describe('laundry inspection helpers (2c)', () => {
  it('allowedPriceIncrease: chỉ khi khách đồng ý, lấy mức nhỏ hơn khi đặt cả % và số tiền', () => {
    expect(allowedPriceIncrease(100000, { accepted: false, percent: 10 })).toBe(0);
    expect(allowedPriceIncrease(100000, { accepted: true, percent: 10, amount: 0 })).toBe(10000);
    expect(allowedPriceIncrease(100000, { accepted: true, percent: 0, amount: 20000 })).toBe(20000);
    expect(allowedPriceIncrease(100000, { accepted: true, percent: 10, amount: 5000 })).toBe(5000);
    expect(allowedPriceIncrease(100000, null)).toBe(0);
  });

  it('inspectionNeedsGuest so với tổng lúc đặt', () => {
    const order = makeOrder();
    expect(inspectionNeedsGuest(order, 110000).needsGuest).toBe(false);
    expect(inspectionNeedsGuest(order, 110001).needsGuest).toBe(true);
    expect(inspectionNeedsGuest(order, 50000).needsGuest).toBe(false);
    expect(inspectionNeedsGuest(makeOrder({ metadata: { declaredTotal: 100000 } }), 100001).needsGuest).toBe(true);
  });

  it('computeInspectionTotals cộng phụ phí giặt nhanh theo % đã chụp', () => {
    const totals = computeInspectionTotals(makeOrder({ express: true, metadata: { expressSurchargePercent: 50 } }), [{ lineTotal: 100000 }]);
    expect(totals.subtotal).toBe(100000);
    expect(totals.expressSurcharge).toBe(50000);
    expect(totals.total).toBe(150000);
  });

  it('normalizeCondition/normalizePhotos lọc tag lạ và ảnh không https', () => {
    const condition = normalizeCondition({ tags: ['stain', 'stain', 'bogus'], note: '  ố cổ ', photos: [{ url: 'http://x' } as any, { url: 'https://img/1.jpg', type: 'image' }] }, 'staff');
    expect(condition?.tags).toEqual(['stain']);
    expect(condition?.note).toBe('ố cổ');
    expect(condition?.photos).toHaveLength(1);
    expect(normalizePhotos(Array.from({ length: 20 }, (_, i) => ({ url: `https://img/${i}` })))).toHaveLength(10);
  });

  it('compensationCap: bội số × đơn giá × số món, không gắn món thì × tiền món', () => {
    expect(compensationCap(10, { subtotal: '100000' }, { unitPrice: '50000' }, 2)).toBe(1000000);
    expect(compensationCap(10, { subtotal: '100000' }, null)).toBe(1000000);
    expect(compensationCap(0, { subtotal: '100000' }, null)).toBeNull();
  });

  it('awaiting_guest chỉ do hệ thống đặt; vẫn huỷ được', () => {
    expect(canTransitionLaundryStatus('accepted', 'awaiting_guest')).toBe(false);
    expect(canTransitionLaundryStatus('awaiting_guest', 'washing' as any)).toBe(false);
    expect(canTransitionLaundryStatus('awaiting_guest', 'cancelled')).toBe(true);
  });
});

describe('LaundryInspectionService (2c)', () => {
  it('tăng trong phạm vi khách đồng ý → áp dụng ngay, sang inspected', async () => {
    const order = makeOrder();
    const { service, laundry, saved } = setup(order, [makeLine()]);
    // 2 áo + 2 tất = 110.000 = đúng +10%
    const result = await service.inspectOrder('h1', 'o1', { lines: [{ itemId: 'sock', priceId: 'p-sock', quantity: 2 }], settings, actor: 'staff' });
    expect(result.outcome).toBe('applied');
    expect(order.status).toBe('inspected');
    expect(order.total).toBe('110000.00');
    expect(saved.line.find(line => line.itemId === 'sock')?.metadata).toEqual({ declared: { quantity: 0 }, addedAtInspection: true });
    expect(laundry.applyLedgerState).toHaveBeenCalled();
  });

  it('vượt phạm vi → lưu đề xuất, giữ giá cũ, sang awaiting_guest', async () => {
    const order = makeOrder();
    const { service, laundry, saved } = setup(order, [makeLine()]);
    const result = await service.inspectOrder('h1', 'o1', {
      lines: [{ lineId: 'l1', priceId: 'p-dry', quantity: 2, condition: { tags: ['stain'] } }],
      settings,
      now: new Date('2026-12-23T03:00:00Z'),
    });
    expect(result.outcome).toBe('pending_guest');
    expect(order.status).toBe('awaiting_guest');
    expect(order.total).toBe('100000.00');
    expect(order.pendingRevision?.totals.total).toBe(160000);
    expect(order.pendingRevision?.expiresAt).toBe('2026-12-23T03:30:00.000Z');
    // Tình trạng (bằng chứng) vẫn được lưu ngay
    expect(saved.line[0].condition.tags).toEqual(['stain']);
    expect(saved.line[0].quantity).toBe(2);
    expect(laundry.applyLedgerState).not.toHaveBeenCalled();
  });

  it('giảm số lượng luôn áp dụng ngay và giữ số khách khai', async () => {
    const order = makeOrder({ metadata: { declaredTotal: 100000 } });
    const { service, saved } = setup(order, [makeLine()]);
    const result = await service.inspectOrder('h1', 'o1', { lines: [{ lineId: 'l1', quantity: 1 }], settings });
    expect(result.outcome).toBe('applied');
    expect(order.total).toBe('50000.00');
    expect(saved.line[0].metadata.declared.quantity).toBe(2);
  });

  it('không cho kiểm khi order đã qua bước giặt', async () => {
    const { service } = setup(makeOrder({ status: 'washing' as any }), [makeLine()]);
    await expect(service.inspectOrder('h1', 'o1', { lines: [{ lineId: 'l1', quantity: 1 }], settings })).rejects.toThrow('LAUNDRY_INSPECTION_CLOSED');
  });

  it('không cho bỏ hết món', async () => {
    const { service } = setup(makeOrder(), [makeLine()]);
    await expect(service.inspectOrder('h1', 'o1', { lines: [{ lineId: 'l1', quantity: 0 }], settings })).rejects.toThrow('LAUNDRY_ORDER_EMPTY');
  });

  it('khách đồng ý → áp dụng đề xuất; khách từ chối → giữ awaiting_guest', async () => {
    const order = makeOrder();
    const { service, laundry } = setup(order, [makeLine()]);
    await service.inspectOrder('h1', 'o1', { lines: [{ lineId: 'l1', priceId: 'p-dry', quantity: 2 }], settings });
    await service.rejectRevision('h1', 'o1', { reason: 'đắt quá' });
    expect(order.status).toBe('awaiting_guest');
    expect(order.pendingRevision?.rejectReason).toBe('đắt quá');
    await service.acceptRevision('h1', 'o1');
    expect(order.status).toBe('inspected');
    expect(order.total).toBe('160000.00');
    expect(order.pendingRevision).toBeNull();
    expect(laundry.applyLedgerState).toHaveBeenCalledTimes(1);
    await expect(service.acceptRevision('h1', 'o1')).rejects.toThrow('LAUNDRY_NO_PENDING_REVISION');
  });

  it('bồi thường trả tiền: dòng compensation âm; vượt trần cần quản lý', async () => {
    const incident = { id: 'i1', hotelId: 'h1', orderId: 'o1', lineId: 'l1', status: 'open', affectedQuantity: 1 } as any;
    const order = makeOrder({ status: 'delivered' as any });
    const { service, ledger } = setup(order, [makeLine()], incident);
    await expect(service.resolveIncident('h1', 'i1', { note: 'rách', compensation: { mode: 'payout', amount: 600000, method: 'cash' }, approvalLimit: 1_000_000, maxMultiple: 10 }))
      .rejects.toThrow('COMPENSATION_EXCEEDS_CAP');
    await expect(service.resolveIncident('h1', 'i1', { note: 'rách', compensation: { mode: 'payout', amount: 300000, method: 'cash' }, approvalLimit: 200000, maxMultiple: 10 }))
      .rejects.toThrow('REFUND_NEEDS_MANAGER_APPROVAL');
    await service.resolveIncident('h1', 'i1', { note: 'rách', compensation: { mode: 'payout', amount: 600000, method: 'cash' }, approvalLimit: null, maxMultiple: 10 });
    expect(ledger.record).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ kind: 'compensation', amount: -600000, method: 'cash' }));
  });

  it('bồi thường giảm tiền: dòng adjustment; thiếu lý do thì từ chối', async () => {
    const incident = { id: 'i1', hotelId: 'h1', orderId: 'o1', status: 'open', affectedQuantity: 1 } as any;
    const { service, ledger } = setup(makeOrder(), [makeLine()], incident);
    await expect(service.resolveIncident('h1', 'i1', { note: ' ', maxMultiple: 10 })).rejects.toThrow('REFUND_REASON_REQUIRED');
    await service.resolveIncident('h1', 'i1', { note: 'còn vết ố', compensation: { mode: 'waive', amount: 20000 }, approvalLimit: null, maxMultiple: 10 });
    expect(ledger.record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: 'adjustment', amount: 20000 }));
  });
});
