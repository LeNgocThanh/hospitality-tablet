import { LaundrySlaService } from './laundry-sla.service';

describe('LaundrySlaService', () => {
  function setup(settings: Record<string, any> = {}, guestOrders: any[] = []) {
    const pickupOrder = { id: 'o1', hotelId: 'hotel-a', status: 'submitted', metadata: {} };
    const lateOrder = { id: 'o2', hotelId: 'hotel-a', status: 'processing', metadata: {} };
    const hotels = { findBySlug: jest.fn().mockResolvedValue({ slug: 'hotel-a', settings }) };
    const laundry = {
      listPickupOverdueOrders: jest.fn().mockResolvedValue([pickupOrder]),
      listDeliveryOverdueOrders: jest.fn().mockResolvedValue([lateOrder]),
      markOrderWarned: jest.fn().mockResolvedValue(undefined),
    };
    const notifications = { notifyLaundryOrderEvent: jest.fn().mockResolvedValue([]) };
    const inspection = {
      listGuestConfirmOverdue: jest.fn().mockResolvedValue(guestOrders),
      markGuestConfirmWarned: jest.fn().mockResolvedValue(undefined),
    };
    const service = new LaundrySlaService(hotels as any, laundry as any, notifications as any, inspection as any);
    return { service, laundry, notifications, inspection, pickupOrder, lateOrder };
  }

  it('báo quá giờ lấy đồ và quá hạn trả, mỗi order đánh dấu đã báo', async () => {
    const { service, laundry, notifications, pickupOrder, lateOrder } = setup();
    const now = new Date('2026-12-22T10:00:00Z');
    await expect(service.scanOverdueOrders(now)).resolves.toEqual({ pickup: 1, delivery: 1, guestConfirm: 0 });
    expect(notifications.notifyLaundryOrderEvent.mock.calls.map(call => call[0].eventType))
      .toEqual(['laundry_order.pickup_overdue', 'laundry_order.overdue']);
    expect(laundry.markOrderWarned).toHaveBeenCalledWith(pickupOrder, 'pickupOverdueWarnedAt', now);
    expect(laundry.markOrderWarned).toHaveBeenCalledWith(lateOrder, 'deliveryOverdueWarnedAt', now);
  });

  it('khách sạn tắt cảnh báo thì không gửi', async () => {
    const { service, notifications, laundry } = setup({ laundry: { slaAlerts: false } });
    await expect(service.scanOverdueOrders()).resolves.toEqual({ pickup: 0, delivery: 0, guestConfirm: 0 });
    expect(notifications.notifyLaundryOrderEvent).not.toHaveBeenCalled();
    expect(laundry.markOrderWarned).not.toHaveBeenCalled();
  });

  it('khách chưa xác nhận giá mới quá hạn → báo staff gọi khách, đánh dấu trên đề xuất', async () => {
    const waiting = { id: 'o3', hotelId: 'hotel-a', status: 'awaiting_guest', metadata: {}, pendingRevision: { expiresAt: '2026-12-22T09:00:00Z' } };
    const { service, notifications, inspection } = setup({}, [waiting]);
    const now = new Date('2026-12-22T10:00:00Z');
    await expect(service.scanOverdueOrders(now)).resolves.toEqual({ pickup: 1, delivery: 1, guestConfirm: 1 });
    expect(notifications.notifyLaundryOrderEvent.mock.calls.map(call => call[0].eventType)).toContain('laundry_order.guest_confirm_overdue');
    expect(inspection.markGuestConfirmWarned).toHaveBeenCalledWith(waiting, now);
  });

  it('gửi lỗi thì không đánh dấu, lần quét sau báo lại', async () => {
    const { service, notifications, laundry } = setup();
    notifications.notifyLaundryOrderEvent.mockRejectedValue(new Error('down'));
    await service.scanOverdueOrders();
    expect(laundry.markOrderWarned).not.toHaveBeenCalled();
  });
});
