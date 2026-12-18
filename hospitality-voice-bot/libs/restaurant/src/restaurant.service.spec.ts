import { RestaurantService } from './restaurant.service';
import { createDiningGuestToken, generateRestaurantCode, maskPhone, verifyDiningGuestToken, zonedClock } from './restaurant-utils';

process.env.GUEST_TOKEN_SECRET = 'test-guest-secret';

const ITEM_ID = '11111111-1111-4111-8111-111111111111';
const MENU_ID = '22222222-2222-4222-8222-222222222222';

function repo(overrides: Record<string, jest.Mock> = {}) {
  return {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    findBy: jest.fn().mockResolvedValue([]),
    save: jest.fn(async v => v),
    create: jest.fn(v => v),
    count: jest.fn().mockResolvedValue(0),
    ...overrides,
  };
}

function createService(opts: { items?: any[]; menus?: any[]; entries?: any[]; session?: any } = {}) {
  const repos = {
    category: repo(),
    item: repo({ findBy: jest.fn().mockResolvedValue(opts.items ?? []) }),
    menu: repo({ find: jest.fn().mockResolvedValue(opts.menus ?? []), findBy: jest.fn().mockResolvedValue(opts.menus ?? []) }),
    menuEntry: repo({ find: jest.fn().mockResolvedValue(opts.entries ?? []) }),
    table: repo(),
    order: repo(),
    orderItem: repo(),
    statusLog: repo(),
    promotion: repo(),
    diningSession: repo({ findOne: jest.fn().mockResolvedValue(opts.session ?? null) }),
    diningPayment: repo(),
    diningEvent: repo(),
  };
  const service = new RestaurantService(
    repos.category as any, repos.item as any, repos.menu as any, repos.menuEntry as any, repos.table as any,
    repos.order as any, repos.orderItem as any, repos.statusLog as any, repos.promotion as any,
    repos.diningSession as any, repos.diningPayment as any, repos.diningEvent as any, {} as any,
  );
  return { service, repos };
}

const sellableItem = { id: ITEM_ID, hotelId: 'h', enabled: true, available: true, price: '50000', type: 'item', options: {} };

describe('restaurant-utils', () => {
  it('zonedClock tính theo múi giờ khách sạn, không theo máy chủ', () => {
    // 23:30 UTC ngày 17 = 06:30 sáng ngày 18 ở Việt Nam.
    const clock = zonedClock(new Date('2026-12-17T23:30:00Z'), 'Asia/Ho_Chi_Minh');
    expect(clock).toEqual({ dayIndex: 5, hours: 6, minutes: 30 });
  });

  it('mã bill ngẫu nhiên, chỉ chữ in hoa và số, không có dấu -', () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateRestaurantCode('DS')));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^DS[0-9A-HJKMNP-TV-Z]{8}$/);
  });

  it('guest token: hợp lệ thì trả id bill, sửa id hoặc chữ ký thì không', () => {
    const token = createDiningGuestToken('ds-1');
    expect(verifyDiningGuestToken(token)).toBe('ds-1');
    expect(verifyDiningGuestToken(token.replace('ds-1', 'ds-2'))).toBeNull();
    expect(verifyDiningGuestToken(`${token}x`)).toBeNull();
    expect(verifyDiningGuestToken(undefined)).toBeNull();
  });

  it('che số điện thoại', () => {
    expect(maskPhone('0901234567')).toBe('090****567');
  });
});

describe('RestaurantService.createOrder – kiểm tra đầu vào', () => {
  it('từ chối số lượng không hợp lệ (NaN, thập phân, quá lớn)', async () => {
    const { service } = createService({ items: [sellableItem] });
    for (const quantity of [Number('abc'), 1.5, 0, 1000]) {
      await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, quantity }] })).rejects.toThrow('INVALID_QUANTITY');
    }
  });

  it('từ chối order rỗng', async () => {
    const { service } = createService();
    await expect(service.createOrder('h', { items: [] })).rejects.toThrow('ORDER_EMPTY');
  });

  it('món hết hàng hoặc không tồn tại: từ chối cả order, không tạo order 0đ', async () => {
    const { service, repos } = createService({ items: [{ ...sellableItem, available: false }] });
    await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, quantity: 1 }] })).rejects.toThrow('ITEMS_UNAVAILABLE');
    expect(repos.order.save).not.toHaveBeenCalled();
    expect(repos.diningSession.save).not.toHaveBeenCalled();
  });

  it('menu ngoài giờ: không dùng được giá override của menu đó', async () => {
    const closedMenu = { id: MENU_ID, hotelId: 'h', enabled: true, schedule: { timeWindows: [{ from: '00:00', to: '00:01' }] } };
    const { service, repos } = createService({
      items: [sellableItem],
      menus: [closedMenu],
      entries: [{ hotelId: 'h', menuId: MENU_ID, itemId: ITEM_ID, enabled: true, priceOverride: '1000' }],
    });
    await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, menuId: MENU_ID, quantity: 1 }] }, { timezone: 'Asia/Ho_Chi_Minh' }))
      .rejects.toThrow('ITEMS_NOT_IN_ACTIVE_MENU');
    expect(repos.order.save).not.toHaveBeenCalled();
  });
});

describe('RestaurantService – quyền xem bill phía khách', () => {
  const session = { id: 'ds-1', hotelId: 'h', sourceApiKeyId: 'key-room-101', guestPhone: '0901234567' };

  it('key dùng chung không có token: không xem được bill (kể cả khi biết mã bàn)', async () => {
    const { service } = createService({ session });
    await expect(service.getGuestDiningSession('h', 'ds-1', { apiKeyId: 'shared-qr-key', locationBound: false }))
      .rejects.toThrow('DINING_SESSION_NOT_FOUND');
  });

  it('cùng key nhưng key không gắn vị trí và không có token: từ chối', async () => {
    const { service } = createService({ session: { ...session, sourceApiKeyId: 'shared-qr-key' } });
    await expect(service.getGuestDiningSession('h', 'ds-1', { apiKeyId: 'shared-qr-key', locationBound: false }))
      .rejects.toThrow('DINING_SESSION_NOT_FOUND');
  });

  it('có guest token đúng bill: xem được, SĐT bị che, không trả sự kiện nội bộ', async () => {
    const { service } = createService({ session });
    const result = await service.getGuestDiningSession('h', 'ds-1', { guestToken: createDiningGuestToken('ds-1') });
    expect(result.guestPhone).toBe('090****567');
    expect(result.events).toEqual([]);
  });

  it('token của bill khác: từ chối', async () => {
    const { service } = createService({ session });
    await expect(service.getGuestDiningSession('h', 'ds-1', { guestToken: createDiningGuestToken('ds-2') }))
      .rejects.toThrow('DINING_SESSION_NOT_FOUND');
  });

  it('key gắn phòng và bill do chính key đó tạo: xem được', async () => {
    const { service } = createService({ session });
    await expect(service.getGuestDiningSession('h', 'ds-1', { apiKeyId: 'key-room-101', locationBound: true })).resolves.toBeTruthy();
  });
});
