import { ValidationPipe } from '@nestjs/common';
import { VietqrService } from '@app/vietqr';
import { VietqrPaymentWebhookService } from './vietqr-payment-webhook.service';

const restaurantSettings = (vietqr: Record<string, any>) => ({
  slug: 'demo-hotel',
  settings: { restaurant: { vietqr: { enabled: true, provider: 'sepay', bankCode: 'VCB', accountNo: '1', descriptionPrefix: 'FOOD', ...vietqr } } },
});

const sepayPayload = (overrides: Record<string, any> = {}) => ({
  id: 92704,
  gateway: 'Vietcombank',
  transactionDate: '2026-12-18 10:00:00',
  transferType: 'in',
  transferAmount: 150000,
  content: 'FOOD DS7K3QX9AB',
  referenceCode: 'MBVCB.1',
  ...overrides,
});

function setup(hotel: { slug: string; settings: Record<string, any> } = restaurantSettings({ webhookSecret: 'secret' })) {
  const transactionRepo = {
    findOne: jest.fn().mockResolvedValue(null),
    save: jest.fn(async v => ({ id: 'txn-1', ...v })),
    create: jest.fn(v => v),
    update: jest.fn(),
    find: jest.fn(),
  };
  const logRepo = { save: jest.fn(async v => v), create: jest.fn(v => v) };
  const vietqr = new VietqrService(logRepo as any, transactionRepo as any);
  const hotels = { findBySlug: jest.fn().mockResolvedValue(hotel) };
  const restaurant = {
    findDiningSessionByCode: jest.fn().mockResolvedValue({ id: 'ds-1', total: '150000', paidTotal: '0', currency: 'VND', guestPhone: '0901234567' }),
    recordDiningPayment: jest.fn().mockResolvedValue({ status: 'recorded', paymentId: 'p1', remainingBefore: 150000, writtenOff: 0 }),
  };
  const laundry = {
    getOrderByCode: jest.fn().mockResolvedValue({ id: 'ld-1', status: 'delivered', total: '200000', currency: 'VND', balance: { remaining: 200000 } }),
    recordPayment: jest.fn().mockResolvedValue({ status: 'recorded', paymentId: 'sp1', remainingBefore: 200000, writtenOff: 0 }),
    getOrder: jest.fn().mockResolvedValue({ id: 'ld-1', status: 'delivered', paymentStatus: 'partial' }),
  };
  const notifications = { notifyDiningPaymentEvent: jest.fn().mockResolvedValue([]), notifyLaundryOrderEvent: jest.fn().mockResolvedValue([]) };
  const service = new VietqrPaymentWebhookService(hotels as any, restaurant as any, laundry as any, vietqr, notifications as any);
  return { service, restaurant, laundry, transactionRepo, logRepo, notifications };
}

const laundrySettings = () => ({
  slug: 'demo-hotel',
  settings: { laundry: { vietqr: { enabled: true, provider: 'sepay', bankCode: 'VCB', accountNo: '1', webhookSecret: 'secret' } } },
});

describe('VietqrPaymentWebhookService – laundry ghi vào sổ (đợt 2b)', () => {
  it('chuyển thiếu: ghi đúng số thực nhận vào sổ, giao dịch chờ tra soát', async () => {
    const { service, laundry, notifications } = setup(laundrySettings());
    const result = await service.confirmPayment('laundry', 'demo-hotel', sepayPayload({ transferAmount: 150000, content: 'LAUNDRY LD7K3QX9AB' }), { authorization: 'Apikey secret' });
    expect(result.results).toEqual([{ status: 'partial' }]);
    expect(laundry.recordPayment).toHaveBeenCalledWith('demo-hotel', 'ld-1', expect.objectContaining({ amount: 150000, method: 'qr', allowCancelled: true, writeOffShortfallUpTo: 0 }));
    expect(notifications.notifyLaundryOrderEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'laundry_order.payment.needs_review' }));
  });

  it('giao dịch đã ghi (trùng) thì không xử lý lại', async () => {
    const { service, laundry } = setup(laundrySettings());
    laundry.recordPayment.mockResolvedValueOnce({ status: 'duplicate' });
    const result = await service.confirmPayment('laundry', 'demo-hotel', sepayPayload({ transferAmount: 200000, content: 'LAUNDRY LD7K3QX9AB' }), { authorization: 'Apikey secret' });
    expect(result.results).toEqual([{ status: 'duplicate' }]);
  });
});

describe('VietqrPaymentWebhookService', () => {
  it('từ chối khi khách sạn chưa cấu hình secret', async () => {
    const { service, restaurant } = setup(restaurantSettings({ webhookSecret: '' }));
    await expect(service.confirmPayment('restaurant', 'demo-hotel', sepayPayload(), {})).rejects.toThrow('VIETQR_WEBHOOK_NOT_CONFIGURED');
    expect(restaurant.recordDiningPayment).not.toHaveBeenCalled();
  });

  it('từ chối secret sai', async () => {
    const { service } = setup();
    await expect(service.confirmPayment('restaurant', 'demo-hotel', sepayPayload(), { authorization: 'Apikey wrong' })).rejects.toThrow('VIETQR_WEBHOOK_UNAUTHORIZED');
  });

  it('SePay đúng tiền: ghi payment theo mã giao dịch và response không chứa bill', async () => {
    const { service, restaurant } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload(), { authorization: 'Apikey secret' });
    expect(result).toEqual({ ok: true, success: true, total: 1, results: [{ status: 'matched' }] });
    expect(JSON.stringify(result)).not.toContain('0901234567');
    expect(restaurant.recordDiningPayment).toHaveBeenCalledWith('demo-hotel', 'ds-1', expect.objectContaining({
      amount: 150000,
      method: 'qr',
      reference: 'sepay:92704',
    }));
  });

  it('bỏ qua giao dịch tiền ra', async () => {
    const { service, restaurant } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ transferType: 'out' }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'ignored' }]);
    expect(restaurant.recordDiningPayment).not.toHaveBeenCalled();
  });

  it('giao dịch đã xử lý (cùng mã của provider) trả duplicate, không ghi thêm', async () => {
    const { service, restaurant, transactionRepo } = setup();
    transactionRepo.findOne.mockResolvedValueOnce({ id: 'old', status: 'matched', reference: 'DS7K3QX9AB' });
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload(), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'duplicate' }]);
    expect(restaurant.recordDiningPayment).not.toHaveBeenCalled();
  });

  it('chuyển thiếu: vẫn ghi đúng số tiền nhận, giao dịch partial cần tra soát và có thông báo', async () => {
    const { service, restaurant, transactionRepo, notifications } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ transferAmount: 100000 }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'partial' }]);
    expect(restaurant.recordDiningPayment).toHaveBeenCalledWith('demo-hotel', 'ds-1', expect.objectContaining({ amount: 100000, writeOffShortfallUpTo: 0 }));
    const saved = transactionRepo.save.mock.calls[transactionRepo.save.mock.calls.length - 1][0];
    expect(saved).toEqual(expect.objectContaining({ status: 'partial', needsReview: true, reviewReason: 'PARTIAL', receivedAmount: '100000.00', expectedAmount: '150000.00' }));
    expect(saved.metadata.raw).toEqual(expect.objectContaining({ id: 92704 }));
    expect(notifications.notifyDiningPaymentEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'dining_payment.needs_review', status: 'partial' }));
  });

  it('chuyển thừa: overpaid, cần tra soát', async () => {
    const { service, transactionRepo } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ transferAmount: 200000 }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'overpaid' }]);
    expect(transactionRepo.save.mock.calls[transactionRepo.save.mock.calls.length - 1][0]).toEqual(expect.objectContaining({ status: 'overpaid', needsReview: true }));
  });

  it('thiếu trong ngưỡng tolerance: within_tolerance, ghi điều chỉnh phần thiếu', async () => {
    const { service, restaurant } = setup(restaurantSettings({ webhookSecret: 'secret', toleranceAmount: 1000 }));
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ transferAmount: 149500 }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'within_tolerance' }]);
    expect(restaurant.recordDiningPayment).toHaveBeenCalledWith('demo-hotel', 'ds-1', expect.objectContaining({ amount: 149500, writeOffShortfallUpTo: 1000 }));
  });

  it('đủ tiền: thông báo đã nhận tiền, không cần tra soát', async () => {
    const { service, notifications, transactionRepo } = setup();
    await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload(), { 'x-vietqr-secret': 'secret' });
    expect(transactionRepo.save.mock.calls[transactionRepo.save.mock.calls.length - 1][0]).toEqual(expect.objectContaining({ status: 'matched', needsReview: false }));
    expect(notifications.notifyDiningPaymentEvent).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'dining_payment.received' }));
  });

  it('không tìm thấy mã bill: lưu giao dịch unmatched để tra soát', async () => {
    const { service, restaurant, transactionRepo } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ content: 'chuyen tien' }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'unmatched' }]);
    expect(restaurant.findDiningSessionByCode).not.toHaveBeenCalled();
    expect(transactionRepo.save).toHaveBeenCalledWith(expect.objectContaining({
      status: 'unmatched', targetType: 'unassigned', needsReview: true, providerTransactionId: 'sepay:92704', receivedAmount: '150000.00',
    }));
  });
});

describe('Webhook body không bị ValidationPipe xoá', () => {
  it('body kiểu Record<string, any> đi qua nguyên vẹn (payload SePay/Casso)', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const casso = { error: 0, data: [{ tid: 'T1', amount: 150000, description: 'FOOD DS7K3QX9AB' }] };
    const result = await pipe.transform(casso, { type: 'body', metatype: Object });
    expect(result).toEqual(casso);
  });
});
