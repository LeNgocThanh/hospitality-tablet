import { LaundryService } from './laundry.service';
import { DEFAULT_LAUNDRY_SETTINGS, normalizeLaundrySettings } from './laundry-schedule';
import {
  laundryLineAmount,
  normalizeGuestPhone,
  normalizeLaundryWeight,
  signLaundryPublicQr,
  verifyLaundryPublicQr,
} from './laundry-utils';
import { LaundryOrder, LaundryOrderLine, LaundryStatusLog } from './entities/laundry.entity';
import { LaundryInspectionService } from './laundry-inspection.service';

const BAG = '33333333-3333-4333-8333-333333333333';
const SHIRT = '11111111-1111-4111-8111-111111111111';

function setupCreate() {
  process.env.GUEST_TOKEN_SECRET = 'test-secret';
  const items = [
    { id: BAG, sku: 'BAG', name: 'Giặt sấy theo kg', enabled: true, available: true },
    { id: SHIRT, sku: 'SHIRT', name: 'Áo', enabled: true, available: true },
  ];
  const prices = [
    { id: 'p-kg', itemId: BAG, serviceType: 'wash', unit: 'per_kg', minWeightKg: '3.0', price: '30000', currency: 'VND', enabled: true },
    { id: 'p-shirt', itemId: SHIRT, serviceType: 'wash', unit: 'per_item', price: '50000', currency: 'VND', enabled: true },
  ];
  const saved: Record<string, any[]> = { order: [], line: [], log: [] };
  const txRepo = (kind: 'order' | 'line' | 'log') => ({
    create: jest.fn(v => v),
    save: jest.fn(async (value: any) => {
      if (Array.isArray(value)) saved[kind].push(...value);
      else saved[kind].push(value);
      return kind === 'order' ? { id: 'order-1', ...value } : value;
    }),
  });
  const repos = { order: txRepo('order'), line: txRepo('line'), log: txRepo('log') };
  const manager = {
    transaction: jest.fn(async (fn: any) => fn({
      getRepository: (entity: any) => entity === LaundryOrder ? repos.order : entity === LaundryOrderLine ? repos.line : entity === LaundryStatusLog ? repos.log : null,
    })),
  };
  const orderRepo = { manager, findOne: jest.fn(async () => ({ id: 'order-1', ...saved.order[saved.order.length - 1] })) };
  const service = new LaundryService(
    {} as any,
    { findBy: jest.fn(async () => items) } as any,
    { findBy: jest.fn(async () => prices) } as any,
    orderRepo as any,
    { find: jest.fn(async () => saved.line) } as any,
    { find: jest.fn(async () => saved.log) } as any,
    { listForTarget: jest.fn(async () => []) } as any,
  );
  return { service, saved };
}

describe('Giá theo kg (Q31, đợt 2d)', () => {
  it('laundryLineAmount: theo món = số món × giá; theo kg = max(kg, kg tối thiểu) × giá', () => {
    expect(laundryLineAmount({ unit: 'per_item', unitPrice: 50000, quantity: 2 }).amount).toBe(100000);
    expect(laundryLineAmount({ unit: 'per_kg', unitPrice: 30000, quantity: 1, weightKg: 4.5, minWeightKg: 3 }).amount).toBe(135000);
    expect(laundryLineAmount({ unit: 'per_kg', unitPrice: 30000, quantity: 1, weightKg: 1.2, minWeightKg: '3.0' })).toEqual({ amount: 90000, billedWeightKg: 3 });
  });

  it('normalizeLaundryWeight làm tròn 0,1 kg và chặn ngoài 0,1–100', () => {
    expect(normalizeLaundryWeight(2.46)).toBe(2.5);
    expect(normalizeLaundryWeight(0)).toBeNull();
    expect(normalizeLaundryWeight(101)).toBeNull();
    expect(normalizeLaundryWeight(undefined)).toBeNull();
  });

  it('tạo order theo kg: lưu số kg, tính theo kg tối thiểu, chụp đơn vị vào dòng', async () => {
    const { service, saved } = setupCreate();
    const order = await service.createOrder('hotel-a', { lines: [{ itemId: BAG, priceId: 'p-kg', quantity: 1, weightKg: 2 }, { itemId: SHIRT, priceId: 'p-shirt', quantity: 1 }] });
    expect(order.subtotal).toBe('140000.00');
    const kgLine = saved.line.find(line => line.itemId === BAG);
    expect(kgLine).toMatchObject({ weightKg: '2.0', lineTotal: '90000.00' });
    expect(kgLine.itemSnapshot).toMatchObject({ unit: 'per_kg', minWeightKg: 3 });
    expect(saved.line.find(line => line.itemId === SHIRT).weightKg).toBeNull();
    expect(saved.order[0].metadata.weightKg).toBe(2);
  });

  it('giá theo kg thiếu số kg thì từ chối', async () => {
    const { service } = setupCreate();
    await expect(service.createOrder('hotel-a', { lines: [{ itemId: BAG, priceId: 'p-kg', quantity: 1 }] })).rejects.toThrow('LAUNDRY_WEIGHT_REQUIRED');
  });
});

describe('Cân thật lúc kiểm đồ (đợt 2d)', () => {
  function setupInspect(declaredWeight: string) {
    const order: any = {
      id: 'o1', hotelId: 'h1', status: 'accepted', currency: 'VND', express: false, total: '120000.00', subtotal: '120000.00', billingSnapshot: null,
      metadata: { declaredTotal: 120000, priceAdjustConsent: { accepted: true, percent: 10, amount: 0 } },
    };
    const lines: any[] = [{
      id: 'l1', hotelId: 'h1', orderId: 'o1', itemId: BAG, priceId: 'p-kg', serviceType: 'wash', quantity: 1, weightKg: declaredWeight,
      unitPrice: '30000.00', lineTotal: '120000.00', itemSnapshot: { name: 'Theo kg', unit: 'per_kg', minWeightKg: 3 }, metadata: {}, condition: null,
    }];
    const saved: any[] = [];
    const repo = (extra: any = {}) => ({ create: (v: any) => v, save: jest.fn(async (v: any) => { saved.push(v); return v; }), ...extra });
    const repos = new Map<any, any>([[LaundryOrder, repo()], [LaundryOrderLine, repo({ find: async () => lines })], [LaundryStatusLog, repo()]]);
    const manager = { getRepository: (e: any) => repos.get(e) };
    const laundry = {
      withLockedOrder: async (_h: string, _i: string, fn: any) => fn(manager, order),
      applyLedgerState: jest.fn(async () => undefined),
      getOrder: async () => order,
    };
    const service = new LaundryInspectionService(laundry as any, {} as any, { findBy: async () => [] } as any, { findBy: async () => [] } as any, {} as any);
    return { service, order, saved };
  }

  it('cân thật nhẹ hơn: áp dụng ngay, giữ số kg khách khai', async () => {
    const { service, order, saved } = setupInspect('4.0');
    const result = await service.inspectOrder('h1', 'o1', { lines: [{ lineId: 'l1', quantity: 1, weightKg: 3.5 }], settings: DEFAULT_LAUNDRY_SETTINGS });
    expect(result.outcome).toBe('applied');
    expect(order.total).toBe('105000.00');
    expect(saved[0]).toMatchObject({ weightKg: '3.5' });
    expect(saved[0].metadata.declared.weightKg).toBe(4);
  });

  it('cân thật nặng vượt phạm vi: chờ khách xác nhận', async () => {
    const { service, order } = setupInspect('4.0');
    const result = await service.inspectOrder('h1', 'o1', { lines: [{ lineId: 'l1', quantity: 1, weightKg: 6 }], settings: DEFAULT_LAUNDRY_SETTINGS });
    expect(result.outcome).toBe('pending_guest');
    expect(order.pendingRevision.lines[0].weightKg).toBe(6);
    expect(order.pendingRevision.totals.total).toBe(180000);
  });
});

describe('Khách ngoài (Q39, đợt 2d)', () => {
  beforeAll(() => { process.env.LAUNDRY_QR_SECRET = 'qr-test-secret'; });

  it('QR công khai ký theo khách sạn + version, đổi version là hết hiệu lực', () => {
    const sig = signLaundryPublicQr('hotel-a', 1);
    expect(verifyLaundryPublicQr('hotel-a', 1, sig)).toBe(true);
    expect(verifyLaundryPublicQr('hotel-a', 2, sig)).toBe(false);
    expect(verifyLaundryPublicQr('hotel-b', 1, sig)).toBe(false);
    expect(verifyLaundryPublicQr('hotel-a', 1, undefined)).toBe(false);
  });

  it('settings khách ngoài mặc định tắt', () => {
    expect(normalizeLaundrySettings({}).externalGuests).toEqual({ enabled: false, qrVersion: 1, maxOpenOrdersPerPhone: 3 });
    expect(normalizeLaundrySettings({ externalGuests: { enabled: 'yes' } }).externalGuests.enabled).toBe(false);
  });

  it('normalizeGuestPhone: 8–15 chữ số, giữ dấu +', () => {
    expect(normalizeGuestPhone('0901 234 567')).toBe('0901234567');
    expect(normalizeGuestPhone('+84 90-123.4567')).toBe('+84901234567');
    expect(normalizeGuestPhone('12345')).toBeNull();
    expect(normalizeGuestPhone('abc12345678')).toBeNull();
    expect(normalizeGuestPhone(undefined)).toBeNull();
  });
});
