import { NotFoundException } from '@nestjs/common';
import { canGuestAccessLaundryOrder, canTransitionLaundryStatus, LaundryService, normalizeLaundryQuantity } from './laundry.service';
import { DEFAULT_LAUNDRY_SETTINGS } from './laundry-schedule';
import {
  createLaundryGuestToken,
  generateLaundryOrderCode,
  legacyLaundryOrderCode,
  verifyLaundryGuestToken,
} from './laundry-utils';
import { LaundryOrder, LaundryOrderLine, LaundryStatusLog } from './entities/laundry.entity';

const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ITEM_ID = '22222222-2222-4222-8222-222222222222';

function setup(options: { prices?: any[]; failCodesOnce?: boolean } = {}) {
  process.env.GUEST_TOKEN_SECRET = 'test-secret';
  const items = [
    { id: ITEM_ID, sku: 'SHIRT', name: 'Áo', enabled: true, available: true },
    { id: OTHER_ITEM_ID, sku: 'HANKY', name: 'Khăn', enabled: true, available: true },
  ];
  const prices = options.prices ?? [
    { id: 'price-shirt', itemId: ITEM_ID, serviceType: 'wash', price: '50000', currency: 'VND', enabled: true },
    { id: 'price-hanky', itemId: OTHER_ITEM_ID, serviceType: 'wash', price: '5000', currency: 'VND', enabled: true },
  ];
  const saved: Record<string, any[]> = { order: [], line: [], log: [] };
  let codeFailures = options.failCodesOnce ? 1 : 0;
  const txRepo = (kind: 'order' | 'line' | 'log') => ({
    create: jest.fn(v => v),
    save: jest.fn(async (value: any) => {
      if (kind === 'order' && codeFailures > 0) {
        codeFailures -= 1;
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
      saved[kind].push(value);
      return kind === 'order' ? { id: 'order-1', ...value } : value;
    }),
  });
  const repos = { order: txRepo('order'), line: txRepo('line'), log: txRepo('log') };
  const manager = {
    transaction: jest.fn(async (fn: any) => fn({
      getRepository: (entity: any) => entity === LaundryOrder ? repos.order : entity === LaundryOrderLine ? repos.line : entity === LaundryStatusLog ? repos.log : null,
    })),
  };
  const orderRepo = {
    manager,
    findOne: jest.fn(async ({ where }: any) => (where.id === 'order-1' ? { id: 'order-1', ...saved.order[saved.order.length - 1] } : null)),
  };
  const itemRepo = { findBy: jest.fn(async () => items) };
  const priceRepo = { findBy: jest.fn(async () => prices) };
  const lineRepo = { find: jest.fn(async () => saved.line) };
  const logRepo = { find: jest.fn(async () => saved.log) };
  const ledger = { listForTarget: jest.fn(async () => []) };
  const service = new LaundryService({} as any, itemRepo as any, priceRepo as any, orderRepo as any, lineRepo as any, logRepo as any, ledger as any);
  return { service, saved, manager, orderRepo };
}

describe('LaundryService.createOrder', () => {
  it('tạo order trong transaction, mã ngẫu nhiên LD + 8 ký tự, tổng tính từ giá', async () => {
    const { service, saved, manager } = setup();
    const order = await service.createOrder('hotel-a', { roomNumber: '101', lines: [{ itemId: ITEM_ID, priceId: 'price-shirt', quantity: 3 }] });
    expect(manager.transaction).toHaveBeenCalledTimes(1);
    expect(order.orderCode).toMatch(/^LD[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(order.total).toBe('150000.00');
    expect(saved.line).toHaveLength(1);
    expect(saved.log[0]).toMatchObject({ fromStatus: 'none', toStatus: 'submitted' });
  });

  it('A3: chặn priceId của món khác', async () => {
    const { service } = setup();
    await expect(service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, priceId: 'price-hanky', quantity: 1 }] }))
      .rejects.toThrow('LAUNDRY_PRICE_NOT_FOUND');
  });

  it('không cho client đặt sẵn mã, trạng thái hay trạng thái thanh toán', async () => {
    const { service, saved } = setup();
    await service.createOrder('hotel-a', {
      orderCode: 'LD-HACK', status: 'completed', paymentStatus: 'paid', total: '1',
      lines: [{ itemId: ITEM_ID, quantity: 1 }],
    } as any);
    expect(saved.order[0]).toMatchObject({ status: 'submitted', paymentStatus: 'unpaid', total: '50000.00' });
    expect(saved.order[0].orderCode).not.toBe('LD-HACK');
  });

  it('B6: chặn order có nhiều loại tiền', async () => {
    const { service } = setup({
      prices: [
        { id: 'p1', itemId: ITEM_ID, serviceType: 'wash', price: '50000', currency: 'VND', enabled: true },
        { id: 'p2', itemId: OTHER_ITEM_ID, serviceType: 'wash', price: '2', currency: 'USD', enabled: true },
      ],
    });
    await expect(service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, priceId: 'p1' }, { itemId: OTHER_ITEM_ID, priceId: 'p2' }] }))
      .rejects.toThrow('LAUNDRY_ORDER_MIXED_CURRENCY');
  });

  it('A6: mã trùng thì sinh mã khác và chạy lại transaction', async () => {
    const { service, manager } = setup({ failCodesOnce: true });
    const order = await service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, quantity: 1 }] });
    expect(manager.transaction).toHaveBeenCalledTimes(2);
    expect(order.id).toBe('order-1');
  });

  it('A4: số lượng phải là số nguyên 1–99', () => {
    expect(normalizeLaundryQuantity(undefined)).toBe(1);
    expect(normalizeLaundryQuantity(99)).toBe(99);
    for (const bad of ['abc', 1.5, 0, 100, -1, NaN]) {
      expect(() => normalizeLaundryQuantity(bad)).toThrow('LAUNDRY_QUANTITY_INVALID');
    }
  });

  it('A4: tối đa 50 dòng', async () => {
    const { service } = setup();
    const lines = Array.from({ length: 51 }, () => ({ itemId: ITEM_ID, quantity: 1 }));
    await expect(service.createOrder('hotel-a', { lines })).rejects.toThrow('LAUNDRY_ORDER_TOO_MANY_LINES');
  });
});

describe('Quyền khách xem order giặt là (A5)', () => {
  beforeAll(() => { process.env.GUEST_TOKEN_SECRET = 'test-secret'; });
  const order = { id: 'order-1', metadata: { sourceApiKeyId: 'key-room-101', sessionId: 'sess-1' } };

  it('guest token đúng order thì xem được', () => {
    expect(canGuestAccessLaundryOrder(order, { guestToken: createLaundryGuestToken('order-1') })).toBe(true);
    expect(canGuestAccessLaundryOrder(order, { guestToken: createLaundryGuestToken('order-2') })).toBe(false);
    expect(canGuestAccessLaundryOrder(order, { guestToken: 'order-1.forged' })).toBe(false);
  });

  it('key gắn phòng đã tạo order thì xem được; key dùng chung (không gắn phòng) thì không', () => {
    expect(canGuestAccessLaundryOrder(order, { apiKeyId: 'key-room-101', locationBound: true })).toBe(true);
    expect(canGuestAccessLaundryOrder(order, { apiKeyId: 'key-room-101', locationBound: false })).toBe(false);
    expect(canGuestAccessLaundryOrder(order, { apiKeyId: 'key-room-102', locationBound: true })).toBe(false);
  });

  it('sessionId client gửi không còn là bằng chứng', async () => {
    const { service } = setup();
    await service.createOrder('hotel-a', { metadata: { sessionId: 'sess-1' }, lines: [{ itemId: ITEM_ID }] });
    await expect(service.getGuestOrder('hotel-a', 'order-1', { sessionId: 'sess-1' } as any)).rejects.toBeInstanceOf(NotFoundException);
    const viaToken = await service.getGuestOrder('hotel-a', 'order-1', { guestToken: createLaundryGuestToken('order-1') });
    expect(viaToken.id).toBe('order-1');
  });
});

describe('laundry-utils', () => {
  it('guest token ký số, đổi id là hỏng', () => {
    process.env.GUEST_TOKEN_SECRET = 'test-secret';
    const token = createLaundryGuestToken('abc');
    expect(verifyLaundryGuestToken(token)).toBe('abc');
    expect(verifyLaundryGuestToken(token.replace('abc', 'abd'))).toBeNull();
    expect(verifyLaundryGuestToken(undefined)).toBeNull();
  });

  it('mã cũ LD-XXXX được tìm lại từ nội dung chuyển khoản không có dấu -', () => {
    expect(legacyLaundryOrderCode('LDMXSGDG70')).toBe('LD-MXSGDG70');
    expect(legacyLaundryOrderCode('LD-MXSGDG70')).toBeNull();
    expect(generateLaundryOrderCode()).toMatch(/^LD[0-9A-Z]{8}$/);
  });
});

describe('Giặt nhanh và hạn trả khi tạo order (đợt 2a)', () => {
  it('giặt nhanh cộng phụ phí 50% và hạn trả = cuối khung lấy + 4 giờ', async () => {
    const { service, saved } = setup();
    const now = new Date('2026-12-22T03:30:00Z'); // 10:30 giờ VN
    const slot = { start: '2026-12-22T06:00:00.000Z', end: '2026-12-22T08:00:00.000Z', label: '2026-12-22 13:00-15:00' };
    await service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, quantity: 2 }] }, { express: true, pickupSlot: slot, now });
    expect(saved.order[0]).toMatchObject({
      express: true,
      subtotal: '100000.00',
      expressSurcharge: '50000.00',
      total: '150000.00',
      pickupTime: '2026-12-22 13:00-15:00',
    });
    expect(saved.order[0].promisedAt.toISOString()).toBe('2026-12-22T12:00:00.000Z'); // 19:00 giờ VN
  });

  it('không chọn khung giờ: hạn lấy đồ = lúc đặt + 30 phút', async () => {
    const { service, saved } = setup();
    const now = new Date('2026-12-22T01:00:00Z');
    await service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID }] }, { now });
    expect(saved.order[0].pickupWindowEnd.toISOString()).toBe('2026-12-22T01:30:00.000Z');
    expect(saved.order[0].express).toBe(false);
    expect(saved.order[0].total).toBe('50000.00');
  });

  it('khách sạn tắt giặt nhanh thì chặn', async () => {
    const { service } = setup();
    const settings = { ...DEFAULT_LAUNDRY_SETTINGS, express: { ...DEFAULT_LAUNDRY_SETTINGS.express, enabled: false } };
    await expect(service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID }] }, { express: true, settings }))
      .rejects.toThrow('LAUNDRY_EXPRESS_UNAVAILABLE');
  });

  it('giá giặt nhanh kiểu cũ (serviceType = express) không đặt được nữa', async () => {
    const { service } = setup({
      prices: [{ id: 'p-express', itemId: ITEM_ID, serviceType: 'express', price: '90000', currency: 'VND', enabled: true }],
    });
    await expect(service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, priceId: 'p-express' }] }))
      .rejects.toThrow('LAUNDRY_SERVICE_TYPE_INVALID');
  });
});

describe('Luật chuyển trạng thái (B2)', () => {
  it('chỉ đi tiến, được nhảy bước, huỷ khi chưa kết thúc', () => {
    expect(canTransitionLaundryStatus('submitted', 'accepted')).toBe(true);
    expect(canTransitionLaundryStatus('accepted', 'processing')).toBe(true);
    expect(canTransitionLaundryStatus('processing', 'accepted')).toBe(false);
    expect(canTransitionLaundryStatus('ready', 'cancelled')).toBe(true);
    expect(canTransitionLaundryStatus('completed', 'cancelled')).toBe(false);
    expect(canTransitionLaundryStatus('cancelled', 'submitted')).toBe(false);
  });

  function transitionSetup(order: Record<string, any>, ledgerRows: any[] = []) {
    const stored: Record<string, any> = { id: 'order-1', hotelId: 'hotel-a', metadata: {}, ...order };
    const logs: any[] = [];
    const lockedFind = jest.fn(async (_query: any) => stored);
    const manager = {
      transaction: jest.fn(async (fn: any) => fn({
        getRepository: (entity: any) => entity === LaundryOrder
          ? { findOne: lockedFind, save: jest.fn(async (v: any) => Object.assign(stored, v)) }
          : { create: (v: any) => v, save: jest.fn(async (v: any) => logs.push(v)) },
      })),
    };
    const orderRepo = { manager, findOne: jest.fn(async () => stored) };
    const repo = { find: jest.fn(async () => []) };
    const ledger = { listForTarget: jest.fn(async () => ledgerRows) };
    const service = new LaundryService({} as any, {} as any, {} as any, orderRepo as any, repo as any, repo as any, ledger as any);
    return { service, stored, logs, lockedFind };
  }

  it('đổi trạng thái trong transaction có khoá dòng và ghi log', async () => {
    const { service, stored, logs, lockedFind } = transitionSetup({ status: 'accepted' });
    const result = await service.transitionOrderStatus('hotel-a', 'order-1', 'inspected', { note: 'đủ 5 món', actor: 'staff' });
    expect(lockedFind.mock.calls[0][0]).toMatchObject({ lock: { mode: 'pessimistic_write' } });
    expect(result).toMatchObject({ changed: true, previousStatus: 'accepted' });
    expect(stored.status).toBe('inspected');
    expect(logs[0]).toMatchObject({ fromStatus: 'accepted', toStatus: 'inspected' });
  });

  it('chặn lùi bước và huỷ order đã thu tiền', async () => {
    const back = transitionSetup({ status: 'processing' });
    await expect(back.service.transitionOrderStatus('hotel-a', 'order-1', 'accepted')).rejects.toThrow('LAUNDRY_STATUS_TRANSITION_INVALID');
    // Đợt 2b: "đã thu tiền" đọc từ sổ, không đọc cờ.
    const paid = transitionSetup({ status: 'accepted', total: '50000', paymentStatus: 'unpaid' }, [{ kind: 'payment', amount: '20000' }]);
    await expect(paid.service.transitionOrderStatus('hotel-a', 'order-1', 'cancelled')).rejects.toThrow('LAUNDRY_ORDER_HAS_PAYMENT');
    const roomCharged = transitionSetup({ status: 'accepted', total: '50000' }, [{ kind: 'room_charge', amount: '50000' }]);
    await expect(roomCharged.service.transitionOrderStatus('hotel-a', 'order-1', 'cancelled')).rejects.toThrow('LAUNDRY_ORDER_HAS_PAYMENT');
  });

  it('giữ nguyên trạng thái: không đổi nhưng vẫn lưu ghi chú', async () => {
    const { service, logs } = transitionSetup({ status: 'processing' });
    const result = await service.transitionOrderStatus('hotel-a', 'order-1', 'processing', { note: 'thiếu 1 áo' });
    expect(result.changed).toBe(false);
    expect(logs[0]).toMatchObject({ fromStatus: 'processing', toStatus: 'processing', note: 'thiếu 1 áo' });
  });

  it('khách chỉ huỷ được khi order còn mới gửi (kiểm lại trong khoá)', async () => {
    const { service } = transitionSetup({ status: 'accepted' });
    await expect(service.transitionOrderStatus('hotel-a', 'order-1', 'cancelled', { onlyFrom: ['submitted'] }))
      .rejects.toThrow('LAUNDRY_ORDER_CANNOT_CANCEL');
  });
});

describe('Thuế/phí và lựa chọn ghi phòng khi tạo order (đợt 2b)', () => {
  it('mặc định VAT 8% đã gồm trong giá: tổng không đổi, tách VAT, chụp cấu hình', async () => {
    const { service, saved } = setup();
    await service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, quantity: 3 }] });
    expect(saved.order[0]).toMatchObject({ total: '150000.00', vatTotal: '11111.00', serviceChargeTotal: '0.00' });
    expect(saved.order[0].billingSnapshot).toMatchObject({ vatPercent: 8, pricesIncludeVat: true });
  });

  it('giá chưa gồm VAT + phí phục vụ 5%: tính trên tiền món + phụ phí giặt nhanh', async () => {
    const { service, saved } = setup();
    await service.createOrder('hotel-a', { lines: [{ itemId: ITEM_ID, quantity: 2 }] }, {
      express: true,
      billing: { serviceChargePercent: 5, vatPercent: 8, pricesIncludeVat: false, vatOnServiceCharge: true, roundingUnit: 0 },
    });
    // net 150000, phí 7500, VAT 8% × 157500 = 12600 → 170100
    expect(saved.order[0]).toMatchObject({ subtotal: '100000.00', expressSurcharge: '50000.00', serviceChargeTotal: '7500.00', vatTotal: '12600.00', total: '170100.00' });
  });

  it('chọn ghi vào phòng khi phòng chưa xác thực thì chặn', async () => {
    const { service } = setup();
    await expect(service.createOrder('hotel-a', { roomNumber: '101', lines: [{ itemId: ITEM_ID }] }, { paymentPreference: 'room_charge' }))
      .rejects.toThrow('ROOM_NOT_VERIFIED');
    const ok = setup();
    await ok.service.createOrder('hotel-a', { roomNumber: '101', metadata: { roomVerified: true }, lines: [{ itemId: ITEM_ID }] }, { paymentPreference: 'room_charge' });
    expect(ok.saved.order[0].metadata.paymentPreference).toBe('room_charge');
  });
});
