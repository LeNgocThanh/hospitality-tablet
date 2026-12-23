import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { HotelService } from '@app/hotel';
import { LaundryInspectionService, LaundryOrder, LaundryService } from '@app/laundry';
import { DEFAULT_HOTEL_TIMEZONE } from '@app/restaurant';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Cảnh báo trễ giặt là (B8), mỗi order chỉ báo một lần cho mỗi loại:
 * - `laundry_order.pickup_overdue`: hết khung giờ lấy đồ mà order vẫn ở `submitted`/`accepted`;
 * - `laundry_order.overdue`: quá hạn trả (`promisedAt`) mà chưa trả đồ;
 * - `laundry_order.guest_confirm_overdue` (2c): khách chưa trả lời đề xuất giá mới sau `guestConfirmMinutes` → gọi khách.
 * Tắt bằng `settings.laundry.slaAlerts = false`.
 */
@Injectable()
export class LaundrySlaService {
  private readonly logger = new Logger(LaundrySlaService.name);
  private running = false;

  constructor(
    private readonly hotels: HotelService,
    private readonly laundry: LaundryService,
    private readonly notifications: NotificationsService,
    private readonly inspection?: LaundryInspectionService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async scanOverdueOrders(now = new Date()) {
    if (this.running) return { pickup: 0, delivery: 0, guestConfirm: 0 };
    this.running = true;
    try {
      const hotelCache = new Map<string, { enabled: boolean; timeZone: string }>();
      const hotelInfo = async (hotelId: string) => {
        if (!hotelCache.has(hotelId)) {
          const hotel = await this.hotels.findBySlug(hotelId).catch(() => null);
          hotelCache.set(hotelId, {
            enabled: Boolean(hotel) && hotel?.settings?.laundry?.slaAlerts !== false,
            timeZone: hotel?.settings?.timezone || DEFAULT_HOTEL_TIMEZONE,
          });
        }
        return hotelCache.get(hotelId)!;
      };
      const warn = async (orders: LaundryOrder[], eventType: string, key: 'pickupOverdueWarnedAt' | 'deliveryOverdueWarnedAt' | 'guestConfirm') => {
        let count = 0;
        for (const order of orders) {
          const info = await hotelInfo(order.hotelId);
          if (!info.enabled) continue;
          try {
            await this.notifications.notifyLaundryOrderEvent({ eventType, order, status: order.status, timeZone: info.timeZone, actor: { source: 'system' } });
            if (key === 'guestConfirm') await this.inspection!.markGuestConfirmWarned(order, now);
            else await this.laundry.markOrderWarned(order, key, now);
            count += 1;
          } catch (err: any) {
            this.logger.warn(`Không gửi được cảnh báo ${eventType} cho order ${order.id}: ${err?.message}`);
          }
        }
        return count;
      };
      const pickup = await warn(await this.laundry.listPickupOverdueOrders(now), 'laundry_order.pickup_overdue', 'pickupOverdueWarnedAt');
      const delivery = await warn(await this.laundry.listDeliveryOverdueOrders(now), 'laundry_order.overdue', 'deliveryOverdueWarnedAt');
      const guestConfirm = this.inspection
        ? await warn(await this.inspection.listGuestConfirmOverdue(now), 'laundry_order.guest_confirm_overdue', 'guestConfirm')
        : 0;
      return { pickup, delivery, guestConfirm };
    } finally {
      this.running = false;
    }
  }
}
