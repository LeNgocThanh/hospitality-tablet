import { NotFoundException } from '@nestjs/common';
import { canGuestAccessLaundryOrder, LaundryService, normalizeLaundryQuantity } from './laundry.service';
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
  const service = new LaundryService({} as any, itemRepo as any, priceRepo as any, orderRepo as any, lineRepo as any, logRepo as any);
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
