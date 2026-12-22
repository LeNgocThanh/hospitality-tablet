import {
  computePromisedAt,
  expressSurchargeAmount,
  listPickupSlots,
  normalizeLaundrySettings,
  resolvePickupSlot,
  zonedDateTime,
} from './laundry-schedule';

const TZ = 'Asia/Ho_Chi_Minh';
const settings = normalizeLaundrySettings(undefined);

describe('laundry-schedule', () => {
  it('mặc định: giặt nhanh +50%, trả sau 4 giờ, giờ chốt 10:00, trả 18:00 (Q33/Q34)', () => {
    expect(settings.express).toEqual({ enabled: true, surchargePercent: 50, turnaroundHours: 4 });
    expect(settings.schedule.cutoffTime).toBe('10:00');
    expect(settings.schedule.returnTime).toBe('18:00');
  });

  it('bỏ khung giờ sai định dạng, kẹp giá trị ngoài khoảng', () => {
    const custom = normalizeLaundrySettings({
      express: { surchargePercent: 999, turnaroundHours: 0 },
      schedule: { pickupSlots: ['08:00-10:00', '25:00-26:00', '11:00-09:00', 'abc'], cutoffTime: '9h' },
    });
    expect(custom.express.surchargePercent).toBe(300);
    expect(custom.express.turnaroundHours).toBe(1);
    expect(custom.schedule.pickupSlots).toEqual(['08:00-10:00']);
    expect(custom.schedule.cutoffTime).toBe('10:00');
  });

  it('giờ theo múi giờ khách sạn, không theo giờ máy chủ', () => {
    expect(zonedDateTime('2026-12-22', '09:00', TZ).toISOString()).toBe('2026-12-22T02:00:00.000Z');
  });

  it('chỉ liệt kê khung giờ chưa kết thúc, trong số ngày cấu hình', () => {
    const now = new Date('2026-12-22T03:30:00Z'); // 10:30 giờ VN
    const slots = listPickupSlots(settings, now, TZ);
    expect(slots[0].label).toBe('2026-12-22 09:00-11:00'); // khung đang diễn ra vẫn chọn được
    expect(slots[slots.length - 1].label).toBe('2026-12-23 17:00-19:00');
    expect(slots).toHaveLength(7);
  });

  it('khung giờ khách gửi phải còn hợp lệ', () => {
    const now = new Date('2026-12-22T03:30:00Z');
    expect(resolvePickupSlot(settings, '2026-12-22T06:00:00.000Z', now, TZ)?.label).toBe('2026-12-22 13:00-15:00');
    expect(resolvePickupSlot(settings, '2026-12-22T00:00:00.000Z', now, TZ)).toBeNull(); // 07:00 đã qua
    expect(resolvePickupSlot(settings, '2026-12-22T06:30:00.000Z', now, TZ)).toBeNull(); // không phải đầu khung
  });

  it('giặt thường: lấy trước giờ chốt thì trả 18:00 cùng ngày, sau giờ chốt thì ngày hôm sau', () => {
    const before = computePromisedAt({
      settings, timeZone: TZ, express: false, serviceTypes: ['wash'],
      pickupStart: zonedDateTime('2026-12-22', '09:00', TZ), pickupEnd: zonedDateTime('2026-12-22', '11:00', TZ),
    });
    expect(before.toISOString()).toBe(zonedDateTime('2026-12-22', '18:00', TZ).toISOString());
    const after = computePromisedAt({
      settings, timeZone: TZ, express: false, serviceTypes: ['wash'],
      pickupStart: zonedDateTime('2026-12-22', '13:00', TZ), pickupEnd: zonedDateTime('2026-12-22', '15:00', TZ),
    });
    expect(after.toISOString()).toBe(zonedDateTime('2026-12-23', '18:00', TZ).toISOString());
  });

  it('giặt khô cộng thêm 1 ngày; giặt nhanh = cuối khung lấy + 4 giờ', () => {
    const dry = computePromisedAt({
      settings, timeZone: TZ, express: false, serviceTypes: ['wash', 'dry_clean'],
      pickupStart: zonedDateTime('2026-12-22', '09:00', TZ), pickupEnd: zonedDateTime('2026-12-22', '11:00', TZ),
    });
    expect(dry.toISOString()).toBe(zonedDateTime('2026-12-23', '18:00', TZ).toISOString());
    const express = computePromisedAt({
      settings, timeZone: TZ, express: true, serviceTypes: ['wash'],
      pickupStart: zonedDateTime('2026-12-22', '13:00', TZ), pickupEnd: zonedDateTime('2026-12-22', '15:00', TZ),
    });
    expect(express.toISOString()).toBe(zonedDateTime('2026-12-22', '19:00', TZ).toISOString());
  });

  it('lấy đồ sát giờ trả thì dời sang ngày sau (luôn sau lúc lấy đồ ít nhất 1 giờ)', () => {
    const custom = normalizeLaundrySettings({ schedule: { cutoffTime: '18:00', returnTime: '18:00' } });
    const promised = computePromisedAt({
      settings: custom, timeZone: TZ, express: false, serviceTypes: ['wash'],
      pickupStart: zonedDateTime('2026-12-22', '17:00', TZ), pickupEnd: zonedDateTime('2026-12-22', '19:00', TZ),
    });
    expect(promised.toISOString()).toBe(zonedDateTime('2026-12-23', '18:00', TZ).toISOString());
  });

  it('phụ phí giặt nhanh làm tròn theo tiền', () => {
    expect(expressSurchargeAmount(85000, 50, 'VND')).toBe(42500);
    expect(expressSurchargeAmount(33333, 50, 'VND')).toBe(16667);
    expect(expressSurchargeAmount(10.25, 50, 'USD')).toBe(5.13);
  });
});
