/**
 * Chính sách thu tiền chung của khách sạn: `hotel.settings.billing` (đợt 2b).
 * - `roomCharge.enabled`: cho ghi vào phòng (mặc định bật);
 * - `roomCharge.limitPerRoom`: tổng khoản ghi phòng đang mở tối đa mỗi phòng, mọi dịch vụ (0 = không giới hạn);
 * - `refundApprovalThreshold`: hoàn/điều chỉnh/huỷ ghi phòng vượt mức này phải có quyền `billing:refund:approve`.
 */
export type HotelBillingPolicy = {
  roomCharge: { enabled: boolean; limitPerRoom: number };
  refundApprovalThreshold: number;
};

export const DEFAULT_HOTEL_BILLING_POLICY: HotelBillingPolicy = {
  roomCharge: { enabled: true, limitPerRoom: 5_000_000 },
  refundApprovalThreshold: 500_000,
};

const nonNegative = (value: unknown, fallback: number) => {
  const numberValue = Number(value);
  return value === undefined || value === null || value === '' || !Number.isFinite(numberValue) || numberValue < 0 ? fallback : numberValue;
};

export function normalizeHotelBillingPolicy(settings?: Record<string, any> | null): HotelBillingPolicy {
  const raw = settings?.billing ?? {};
  return {
    roomCharge: {
      enabled: raw.roomCharge?.enabled !== false,
      limitPerRoom: nonNegative(raw.roomCharge?.limitPerRoom, DEFAULT_HOTEL_BILLING_POLICY.roomCharge.limitPerRoom),
    },
    refundApprovalThreshold: nonNegative(raw.refundApprovalThreshold, DEFAULT_HOTEL_BILLING_POLICY.refundApprovalThreshold),
  };
}

/** Quyền để hoàn/điều chỉnh vượt ngưỡng và quyền thu khoản ghi phòng. */
export const BILLING_PERMISSIONS = {
  read: 'billing:read',
  settleRoomCharge: 'billing:room_charge:settle',
  approveRefund: 'billing:refund:approve',
} as const;
