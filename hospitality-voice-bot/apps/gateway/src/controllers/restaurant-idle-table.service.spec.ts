import { RestaurantIdleTableService, resolveTableIdleWarnHours } from './restaurant-idle-table.service';

describe('resolveTableIdleWarnHours', () => {
  it('mặc định 3 giờ, 0 là tắt, kẹp trong 1–48', () => {
    expect(resolveTableIdleWarnHours({})).toBe(3);
    expect(resolveTableIdleWarnHours({ restaurant: { tableIdleWarnHours: 0 } })).toBe(0);
    expect(resolveTableIdleWarnHours({ restaurant: { tableIdleWarnHours: 0.2 } })).toBe(1);
    expect(resolveTableIdleWarnHours({ restaurant: { tableIdleWarnHours: 100 } })).toBe(48);
    expect(resolveTableIdleWarnHours({ restaurant: { tableIdleWarnHours: '5' } })).toBe(5);
    expect(resolveTableIdleWarnHours({ restaurant: { tableIdleWarnHours: 'abc' } })).toBe(3);
  });
});

describe('RestaurantIdleTableService', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3600_000);

  function build(sessions: any[], settingsByHotel: Record<string, any>) {
    const hotels = { findBySlug: jest.fn(async (slug: string) => ({ slug, settings: settingsByHotel[slug] ?? {} })) };
    const restaurant = {
      listIdleTableSessions: jest.fn(async () => sessions),
      sessionBalance: jest.fn((session: any) => ({ remaining: Number(session.total) - Number(session.paidTotal), overpaid: 0 })),
      markTableSessionIdleWarned: jest.fn(async () => undefined),
    };
    const notifications = { notifyDiningTableIdle: jest.fn(async () => []) };
    const service = new RestaurantIdleTableService(hotels as any, restaurant as any, notifications as any);
    return { service, restaurant, notifications };
  }

  it('chỉ cảnh báo bill đã quá ngưỡng của khách sạn đó, bỏ qua khách sạn tắt cảnh báo', async () => {
    const sessions = [
      { id: 's1', hotelId: 'a', tableCode: 'T1', total: '500000', paidTotal: '0', updatedAt: hoursAgo(4) },
      { id: 's2', hotelId: 'a', tableCode: 'T2', total: '200000', paidTotal: '200000', updatedAt: hoursAgo(2) },
      { id: 's3', hotelId: 'b', tableCode: 'T1', total: '100000', paidTotal: '0', updatedAt: hoursAgo(10) },
    ];
    const { service, restaurant, notifications } = build(sessions, { a: {}, b: { restaurant: { tableIdleWarnHours: 0 } } });

    const result = await service.scanIdleTableSessions(now);

    expect(result.warned).toBe(1);
    expect(notifications.notifyDiningTableIdle).toHaveBeenCalledTimes(1);
    expect(notifications.notifyDiningTableIdle).toHaveBeenCalledWith(expect.objectContaining({
      session: sessions[0],
      idleHours: 3,
      remaining: 500000,
    }));
    expect(restaurant.markTableSessionIdleWarned).toHaveBeenCalledWith(sessions[0]);
  });

  it('gửi lỗi thì không đánh dấu đã cảnh báo, để lần quét sau thử lại', async () => {
    const sessions = [{ id: 's1', hotelId: 'a', tableCode: 'T1', total: '1', paidTotal: '0', updatedAt: hoursAgo(5) }];
    const { service, restaurant, notifications } = build(sessions, { a: {} });
    notifications.notifyDiningTableIdle.mockRejectedValueOnce(new Error('down'));

    const result = await service.scanIdleTableSessions(now);

    expect(result.warned).toBe(0);
    expect(restaurant.markTableSessionIdleWarned).not.toHaveBeenCalled();
  });
});
