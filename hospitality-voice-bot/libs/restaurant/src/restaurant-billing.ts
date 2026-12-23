import type { BillingSettings } from '@app/billing/billing-calc';

/**
 * Bộ tính phí/thuế đã chuyển sang `@app/billing` (đợt 2b laundry) để các dịch vụ dùng chung.
 * Giữ file này để code restaurant import như cũ.
 */
export { computeBill, currencyDecimals, normalizeBillingSettings, roundMoney, zonedDayStart, zonedRange } from '@app/billing/billing-calc';
export type { BillBreakdown } from '@app/billing/billing-calc';

/** Cấu hình `hotel.settings.restaurant.billing` (Q29). */
export type RestaurantBillingSettings = BillingSettings;
