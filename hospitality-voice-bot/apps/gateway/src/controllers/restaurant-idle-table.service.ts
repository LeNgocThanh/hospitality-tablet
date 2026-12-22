import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { HotelService } from '@app/hotel';
import { RestaurantService } from '@app/restaurant';
import { NotificationsService } from '../notifications/notifications.service';

export const DEFAULT_TABLE_IDLE_WARN_HOURS = 3;
const MIN_TABLE_IDLE_WARN_HOURS = 1;
const MAX_TABLE_IDLE_WARN_HOURS = 48;

/**
 * Đọc `settings.restaurant.tableIdleWarnHours`: không khai báo → 3 giờ; `0` → tắt cảnh báo;
 * giá trị khác được kẹp trong 1–48 giờ.
 */
export function resolveTableIdleWarnHours(settings: any): number {
  const raw = settings?.restaurant?.tableIdleWarnHours;
  if (raw === undefined || raw === null || raw === '') return DEFAULT_TABLE_IDLE_WARN_HOURS;
  const hours = Number(raw);
  if (!Number.isFinite(hours)) return DEFAULT_TABLE_IDLE_WARN_HOURS;
  if (hours <= 0) return 0;
  return Math.min(MAX_TABLE_IDLE_WARN_HOURS, Math.max(MIN_TABLE_IDLE_WARN_HOURS, hours));
}

/**
 * Cảnh báo bàn mở quá lâu: bill bàn còn mở mà N giờ không có order/thanh toán mới thì báo bộ phận
 * nhà hàng một lần cho mỗi mốc hoạt động. Không tự đóng bill, nhất là khi còn tiền phải thu.
 */
@Injectable()
export class RestaurantIdleTableService {
  private readonly logger = new Logger(RestaurantIdleTableService.name);
  private running = false;

  constructor(
    private readonly hotels: HotelService,
    private readonly restaurant: RestaurantService,
    private readonly notifications: NotificationsService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async scanIdleTableSessions(now = new Date()) {
    if (this.running) return { warned: 0 };
    this.running = true;
    try {
      const before = new Date(now.getTime() - MIN_TABLE_IDLE_WARN_HOURS * 3600_000);
      const sessions = await this.restaurant.listIdleTableSessions(before, 500);
      const hoursByHotel = new Map<string, number>();
      let warned = 0;
      for (const session of sessions) {
        if (!hoursByHotel.has(session.hotelId)) {
          const hotel = await this.hotels.findBySlug(session.hotelId).catch(() => null);
          hoursByHotel.set(session.hotelId, hotel ? resolveTableIdleWarnHours(hotel.settings) : 0);
        }
        const hours = hoursByHotel.get(session.hotelId) ?? 0;
        if (!hours) continue;
        const idleMs = now.getTime() - new Date(session.updatedAt).getTime();
        if (idleMs < hours * 3600_000) continue;
        try {
          await this.notifications.notifyDiningTableIdle({
            session,
            idleHours: hours,
            remaining: this.restaurant.sessionBalance(session).remaining,
          });
          await this.restaurant.markTableSessionIdleWarned(session);
          warned += 1;
        } catch (error) {
          this.logger.warn(`Idle table warning failed for ${session.id}: ${(error as Error).message}`);
        }
      }
      return { warned };
    } finally {
      this.running = false;
    }
  }
}
