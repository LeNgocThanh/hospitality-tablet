import { canTransitionOrderStatus, RestaurantService } from './restaurant.service';
import { computeBill, normalizeBillingSettings, zonedRange } from './restaurant-billing';
import { DiningPayment, DiningSession, DiningSessionEvent } from './entities/dining-session.entity';
import { FoodOrder, FoodOrderItem, FoodOrderStatusLog } from './entities/food-order.entity';
import { createDiningGuestToken, generateRestaurantCode, maskPhone, signTableQr, verifyDiningGuestToken, verifyTableQr, zonedClock } from './restaurant-utils';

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
    update: jest.fn().mockResolvedValue({ affected: 1 }),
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
    repos.diningSession as any, repos.diningPayment as any, repos.diningEvent as any, dataSourceFor(repos) as any,
  );
  return { service, repos };
}

/** DataSource giả: transaction chạy callback với manager trả đúng repo giả theo entity. */
function dataSourceFor(repos: Record<string, any>) {
  const byEntity = new Map<any, any>([
    [DiningSession, repos.diningSession],
    [DiningPayment, repos.diningPayment],
    [DiningSessionEvent, repos.diningEvent],
    [FoodOrder, repos.order],
    [FoodOrderStatusLog, repos.statusLog],
    [FoodOrderItem, repos.orderItem],
  ]);
  const manager = { getRepository: (entity: any) => byEntity.get(entity) };
  return { transaction: jest.fn(async (work: any) => work(manager)) };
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

describe('Bill: phí phục vụ, VAT, làm tròn (Q29)', () => {
  it('giá chưa gồm VAT: VAT cộng thêm, tính trên cả phí phục vụ, làm tròn 1.000đ', () => {
    const snapshot = normalizeBillingSettings({ serviceChargePercent: 5, vatPercent: 8, pricesIncludeVat: false, roundingUnit: 1000 });
    const bill = computeBill({ subtotal: 100000, discountTotal: 0, snapshot, currency: 'VND' });
    // net 100.000, phí 5.000, VAT 8% × 105.000 = 8.400, cộng 113.400 → làm tròn 113.000.
    expect(bill).toEqual(expect.objectContaining({ netTotal: 100000, serviceChargeTotal: 5000, vatTotal: 8400, roundingTotal: -400, total: 113000, vatIncluded: false }));
  });

  it('giá đã gồm VAT: VAT là phần nằm trong giá, không cộng thêm', () => {
    const snapshot = normalizeBillingSettings({ serviceChargePercent: 0, vatPercent: 10, pricesIncludeVat: true });
    const bill = computeBill({ subtotal: 110000, discountTotal: 0, snapshot, currency: 'VND' });
    expect(bill).toEqual(expect.objectContaining({ vatTotal: 10000, total: 110000, vatIncluded: true }));
  });

  it('VAT không tính trên phí phục vụ khi tắt vatOnServiceCharge; giảm giá trừ trước', () => {
    const snapshot = normalizeBillingSettings({ serviceChargePercent: 10, vatPercent: 10, vatOnServiceCharge: false });
    const bill = computeBill({ subtotal: 120000, discountTotal: 20000, snapshot, currency: 'VND' });
    expect(bill).toEqual(expect.objectContaining({ netTotal: 100000, serviceChargeTotal: 10000, vatTotal: 10000, total: 120000 }));
  });

  it('bill cũ không có snapshot: không có phí; settings sai thì về 0', () => {
    expect(computeBill({ subtotal: 50000, discountTotal: 0, snapshot: null }).total).toBe(50000);
    expect(normalizeBillingSettings({ serviceChargePercent: -5 as any, vatPercent: 'abc' as any })).toEqual(expect.objectContaining({ serviceChargePercent: 0, vatPercent: 0, vatOnServiceCharge: true }));
  });
});

describe('Khoảng ngày báo cáo theo giờ khách sạn (C9)', () => {
  it('YYYY-MM-DD hiểu theo ngày ở Việt Nam', () => {
    const range = zonedRange('2026-12-18', '2026-12-18', 'Asia/Ho_Chi_Minh');
    expect(range.from?.toISOString()).toBe('2026-12-17T17:00:00.000Z');
    expect(range.to?.toISOString()).toBe('2026-12-18T16:59:59.999Z');
  });
});

describe('Trạng thái order (C7)', () => {
  it('chỉ đi tới, huỷ được khi chưa kết thúc, không đổi từ trạng thái cuối', () => {
    expect(canTransitionOrderStatus('submitted', 'preparing')).toBe(true);
    expect(canTransitionOrderStatus('ready', 'submitted')).toBe(false);
    expect(canTransitionOrderStatus('served', 'cancelled')).toBe(true);
    expect(canTransitionOrderStatus('completed', 'cancelled')).toBe(false);
    expect(canTransitionOrderStatus('cancelled', 'submitted')).toBe(false);
  });

  it('chuyển lùi bị từ chối', async () => {
    const { service, repos } = createService();
    repos.order.findOne.mockResolvedValue({ id: 'o1', hotelId: 'h', status: 'ready', paymentStatus: 'unpaid' });
    await expect(service.updateOrderStatus('h', 'o1', 'submitted')).rejects.toThrow('INVALID_ORDER_STATUS_TRANSITION');
  });

  it('hai người đổi cùng lúc: cập nhật có điều kiện không còn dòng nào thì báo xung đột', async () => {
    const { service, repos } = createService();
    repos.order.findOne.mockResolvedValue({ id: 'o1', hotelId: 'h', status: 'submitted', paymentStatus: 'unpaid' });
    repos.order.update.mockResolvedValue({ affected: 0 });
    await expect(service.updateOrderStatus('h', 'o1', 'accepted')).rejects.toThrow('ORDER_STATUS_CONFLICT');
  });

  it('order thuộc bill: không sửa tay trạng thái thanh toán từng order (C8)', async () => {
    const { service, repos } = createService();
    repos.order.findOne.mockResolvedValue({ id: 'o1', hotelId: 'h', status: 'served', diningSessionId: 'ds-1' });
    await expect(service.updateOrderPaymentStatus('h', 'o1', 'paid')).rejects.toThrow('ORDER_PAYMENT_MANAGED_BY_BILL');
  });
});

describe('Hoàn tiền / huỷ khoản thu (C8)', () => {
  const paidSession = { id: 'ds-1', hotelId: 'h', status: 'paid', total: '100000.00', paidTotal: '100000.00', currency: 'VND' };

  it('bắt buộc lý do', async () => {
    const { service } = createService({ session: paidSession });
    await expect(service.refundDiningPayment('h', 'ds-1', { amount: 10000, reason: ' ' })).rejects.toThrow('REFUND_REASON_REQUIRED');
  });

  it('không hoàn quá số đã thu', async () => {
    const { service } = createService({ session: paidSession });
    await expect(service.refundDiningPayment('h', 'ds-1', { amount: 200000, reason: 'khách trả món' })).rejects.toThrow('REFUND_EXCEEDS_PAID');
  });

  it('hoàn tiền ghi dòng âm kind=refund, không sửa dòng cũ', async () => {
    const { service, repos } = createService({ session: paidSession });
    await service.refundDiningPayment('h', 'ds-1', { amount: 20000, reason: 'món lỗi', actor: 'cashier' });
    expect(repos.diningPayment.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'refund', amount: '-20000.00', note: 'món lỗi' }));
  });

  it('mỗi khoản chỉ huỷ được một lần', async () => {
    const { service, repos } = createService({ session: paidSession });
    repos.diningPayment.findOne.mockResolvedValue({ id: 'p1', kind: 'payment', amount: '50000.00', method: 'cash', metadata: { voidedByPaymentId: 'r1' } });
    await expect(service.refundDiningPayment('h', 'ds-1', { voidPaymentId: 'p1', reason: 'nhập nhầm' })).rejects.toThrow('DINING_PAYMENT_ALREADY_VOIDED');
  });
});

describe('Ghi tiền vào bill (Q28)', () => {
  it('thiếu trong ngưỡng: ghi khoản thu đúng số nhận và một dòng điều chỉnh cho phần thiếu', async () => {
    const session = { id: 'ds-1', hotelId: 'h', status: 'open', total: '100000.00', paidTotal: '0.00', currency: 'VND' };
    const { service, repos } = createService({ session });
    const result = await service.recordDiningPayment('h', 'ds-1', { amount: 99500, method: 'qr', reference: 'sepay:1', writeOffShortfallUpTo: 1000 });
    expect(result).toEqual(expect.objectContaining({ status: 'recorded', remainingBefore: 100000, writtenOff: 500 }));
    expect(repos.diningPayment.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'payment', amount: '99500.00' }));
    expect(repos.diningPayment.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'adjustment', amount: '500.00' }));
  });
});

describe('Option món (C4)', () => {
  const itemWithOptions = {
    ...sellableItem,
    options: { groups: [{ key: 'size', type: 'single', required: true, options: [{ value: 'M', priceDelta: 0 }, { value: 'L', priceDelta: 10000 }] }] },
  };

  it('nhóm bắt buộc để trống → OPTION_REQUIRED', async () => {
    const { service } = createService({ items: [itemWithOptions] });
    await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, quantity: 1 }] })).rejects.toThrow('OPTION_REQUIRED');
  });

  it('nhóm single chọn hai giá trị → OPTION_SINGLE_ONLY', async () => {
    const { service } = createService({ items: [itemWithOptions] });
    await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, quantity: 1, options: { size: ['M', 'L'] } }] })).rejects.toThrow('OPTION_SINGLE_ONLY');
  });

  it('giá trị không có trong nhóm → OPTION_INVALID', async () => {
    const { service } = createService({ items: [itemWithOptions] });
    await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, quantity: 1, options: { size: 'XXL' } }] })).rejects.toThrow('OPTION_INVALID');
  });

  it('admin không lưu được priceDelta âm', () => {
    const { service } = createService();
    expect(() => service.saveItem('h', { options: { toppings: [{ value: 'x', priceDelta: -5000 }] } } as any)).toThrow('INVALID_OPTION_PRICE');
  });

  it('combo có món con hết hàng → ITEMS_UNAVAILABLE', async () => {
    const childId = '33333333-3333-4333-8333-333333333333';
    const combo = { ...sellableItem, type: 'combo', comboItems: [{ itemId: childId, quantity: 1 }] };
    const { service, repos } = createService({ items: [combo] });
    repos.item.findBy.mockResolvedValueOnce([combo]).mockResolvedValueOnce([{ id: childId, hotelId: 'h', enabled: true, available: false }]);
    await expect(service.createOrder('h', { items: [{ itemId: ITEM_ID, quantity: 1 }] })).rejects.toThrow('ITEMS_UNAVAILABLE');
  });
});

describe('QR bàn ký số (Q25/T2)', () => {
  it('chữ ký đúng thì hợp lệ; sai bàn, sai version hoặc sửa chữ ký thì không', () => {
    const sig = signTableQr('h', 'T05', 1);
    expect(verifyTableQr('h', 'T05', 1, sig)).toBe(true);
    expect(verifyTableQr('h', 'T06', 1, sig)).toBe(false);
    expect(verifyTableQr('h', 'T05', 2, sig)).toBe(false);
    expect(verifyTableQr('h', 'T05', 1, `${sig.slice(0, -1)}x`)).toBe(false);
    expect(verifyTableQr('h', 'T05', 1, undefined)).toBe(false);
  });

  it('QR của version cũ (đã đổi QR) bị từ chối', async () => {
    const { service, repos } = createService();
    repos.table.findOne.mockResolvedValue({ id: 't1', hotelId: 'h', tableCode: 'T05', status: 'active', qrVersion: 2 });
    await expect(service.resolveTableQr('h', 'T05', 1, signTableQr('h', 'T05', 1))).rejects.toThrow('TABLE_QR_INVALID');
    await expect(service.resolveTableQr('h', 'T05', 2, signTableQr('h', 'T05', 2))).resolves.toEqual(expect.objectContaining({ id: 't1' }));
  });
});

describe('Gọi món tại bàn (Q25/T2)', () => {
  function tableOrderService(existingSession: any = null) {
    const { service, repos } = createService({ items: [sellableItem] });
    const qb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(existingSession),
    };
    (repos.diningSession as any).createQueryBuilder = jest.fn(() => qb);
    repos.diningSession.save = jest.fn(async (v: any) => ({ id: v.id ?? 'ds-new', ...v }));
    repos.diningSession.findOne = jest.fn().mockResolvedValue(existingSession);
    repos.order.save = jest.fn(async (v: any) => ({ id: 'o-new', ...v }));
    repos.order.findOne = jest.fn().mockResolvedValue({ id: 'o-new' });
    return { service, repos };
  }

  it('bill bàn chưa xác nhận: order đầu tiên chờ staff xác nhận (draft)', async () => {
    const { service, repos } = tableOrderService();
    await service.createOrder('h', { tableCode: 'T05', items: [{ itemId: ITEM_ID, quantity: 1 }] }, { tableOrderingMode: 'confirm_first_order' });
    expect(repos.order.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }));
  });

  it('bill bàn đã xác nhận: order sau vào thẳng bếp (submitted)', async () => {
    const confirmed = { id: 'ds-1', hotelId: 'h', status: 'open', tableCode: 'T05', currency: 'VND', metadata: { tableConfirmedAt: '2026-12-22T00:00:00Z' } };
    const { service, repos } = tableOrderService(confirmed);
    await service.createOrder('h', { tableCode: 'T05', items: [{ itemId: ITEM_ID, quantity: 1 }] }, { tableOrderingMode: 'confirm_first_order' });
    expect(repos.order.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'submitted', diningSessionId: 'ds-1' }));
  });

  it('chế độ staff_open: bàn chưa được mở thì không gọi món được', async () => {
    const { service, repos } = tableOrderService();
    await expect(service.createOrder('h', { tableCode: 'T05', items: [{ itemId: ITEM_ID, quantity: 1 }] }, { tableOrderingMode: 'staff_open' }))
      .rejects.toThrow('TABLE_NOT_OPEN');
    expect(repos.order.save).not.toHaveBeenCalled();
  });

  it('staff xác nhận order draft: bill bàn được đánh dấu đã xác nhận', async () => {
    const { service, repos } = createService({ session: { id: 'ds-1', hotelId: 'h', status: 'open', currency: 'VND', metadata: {} } });
    repos.order.findOne.mockResolvedValue({ id: 'o1', hotelId: 'h', status: 'draft', diningSessionId: 'ds-1', tableCode: 'T05', metadata: {} });
    await service.updateOrderStatus('h', 'o1', 'submitted', undefined, 'staff');
    expect(repos.diningSession.save).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ tableConfirmedAt: expect.any(String), tableConfirmedBy: 'staff' }) }));
  });
});

describe('Bảng bàn và cảnh báo bàn mở lâu', () => {
  it('bảng bàn gắn bill đang mở, trạng thái xác nhận và số order chờ xác nhận', async () => {
    const { service, repos } = createService();
    repos.table.find = jest.fn().mockResolvedValue([
      { id: 't1', tableCode: 'T01', label: 'Bàn 1', status: 'active' },
      { id: 't2', tableCode: 'T02', label: 'Bàn 2', status: 'active' },
    ]);
    repos.diningSession.find = jest.fn().mockResolvedValue([
      { id: 'ds1', tableCode: 'T01', sessionCode: 'B1', status: 'open', total: '300000', paidTotal: '100000', currency: 'VND', metadata: {}, updatedAt: new Date() },
    ]);
    repos.order.find = jest.fn().mockResolvedValue([
      { id: 'o1', diningSessionId: 'ds1', status: 'draft' },
      { id: 'o2', diningSessionId: 'ds1', status: 'draft' },
    ]);
    const board = await service.listTableBoard('h');
    expect(board[0].session).toEqual(expect.objectContaining({ id: 'ds1', confirmed: false, draftOrders: 2, balance: expect.objectContaining({ remaining: 200000 }) }));
    expect(board[1].session).toBeNull();
  });

  it('đánh dấu đã cảnh báo giữ nguyên updatedAt; bill đã cảnh báo cho cùng mốc hoạt động thì bị bỏ qua', async () => {
    const { service, repos } = createService();
    const activity = new Date('2026-12-22T08:00:00Z');
    const warned = { id: 'ds1', hotelId: 'h', tableCode: 'T01', updatedAt: activity, metadata: { idleWarnedActivityAt: activity.toISOString() } };
    const fresh = { id: 'ds2', hotelId: 'h', tableCode: 'T02', updatedAt: activity, metadata: {} };
    const qb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([warned, fresh]),
    };
    (repos.diningSession as any).createQueryBuilder = jest.fn(() => qb);
    const idle = await service.listIdleTableSessions(new Date('2026-12-22T11:00:00Z'));
    expect(idle.map(session => session.id)).toEqual(['ds2']);

    await service.markTableSessionIdleWarned(fresh as any);
    expect(repos.diningSession.update).toHaveBeenCalledWith(
      { id: 'ds2', hotelId: 'h' },
      expect.objectContaining({ updatedAt: activity, metadata: expect.objectContaining({ idleWarnedActivityAt: activity.toISOString() }) }),
    );
  });
});

describe('Đóng / huỷ bill', () => {
  it('không huỷ được bill đã thu tiền', async () => {
    const { service } = createService({ session: { id: 'ds1', hotelId: 'h', status: 'open', paymentStatus: 'partially_paid', paidTotal: '100000' } });
    await expect(service.updateDiningSessionStatus('h', 'ds1', 'cancelled')).rejects.toThrow('DINING_SESSION_HAS_PAYMENTS');
  });

  it('đóng bill đã trả đủ thì huỷ order chờ xác nhận còn lại', async () => {
    const { service, repos } = createService({ session: { id: 'ds1', hotelId: 'h', status: 'paid', paymentStatus: 'paid', paidTotal: '200000', metadata: {} } });
    repos.order.find = jest.fn().mockResolvedValue([{ id: 'o-draft', status: 'draft' }]);
    const spy = jest.spyOn(service, 'updateOrderStatus').mockResolvedValue({} as any);
    await service.updateDiningSessionStatus('h', 'ds1', 'completed', 'staff');
    expect(spy).toHaveBeenCalledWith('h', 'o-draft', 'cancelled', expect.any(String), 'staff');
    expect(repos.diningSession.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
  });
});

describe('Thu tiền tại bàn (staff app)', () => {
  it('thu tay vượt số còn phải trả thì bị từ chối, không ghi dòng thu', async () => {
    const session = { id: 'ds-1', hotelId: 'h', status: 'open', total: '300000.00', paidTotal: '100000.00', currency: 'VND' };
    const { service, repos } = createService({ session });
    await expect(service.recordDiningPayment('h', 'ds-1', { amount: 250000, method: 'cash', rejectOverBalance: true })).rejects.toThrow('PAYMENT_EXCEEDS_BALANCE');
    expect(repos.diningPayment.save).not.toHaveBeenCalled();
  });

  it('thu tay đúng số còn lại được ghi', async () => {
    const session = { id: 'ds-1', hotelId: 'h', status: 'open', total: '300000.00', paidTotal: '100000.00', currency: 'VND' };
    const { service, repos } = createService({ session });
    const result = await service.recordDiningPayment('h', 'ds-1', { amount: 200000, method: 'cash', rejectOverBalance: true });
    expect(result).toEqual(expect.objectContaining({ status: 'recorded', remainingBefore: 200000 }));
    expect(repos.diningPayment.save).toHaveBeenCalledWith(expect.objectContaining({ kind: 'payment', method: 'cash', amount: '200000.00' }));
  });
});
