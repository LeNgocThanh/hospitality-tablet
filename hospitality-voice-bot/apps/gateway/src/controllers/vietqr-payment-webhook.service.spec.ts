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

function setup(hotel = restaurantSettings({ webhookSecret: 'secret' })) {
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
    recordDiningPayment: jest.fn().mockResolvedValue({ status: 'recorded', paymentId: 'p1' }),
  };
  const laundry = { getOrderByCode: jest.fn(), updatePaymentStatus: jest.fn() };
  const service = new VietqrPaymentWebhookService(hotels as any, restaurant as any, laundry as any, vietqr);
  return { service, restaurant, transactionRepo, logRepo };
}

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

  it('lệch tiền: amount_mismatch, không ghi payment', async () => {
    const { service, restaurant } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ transferAmount: 100000 }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'amount_mismatch' }]);
    expect(restaurant.recordDiningPayment).not.toHaveBeenCalled();
  });

  it('không tìm thấy mã bill: unmatched', async () => {
    const { service, restaurant } = setup();
    const result = await service.confirmPayment('restaurant', 'demo-hotel', sepayPayload({ content: 'chuyen tien' }), { 'x-vietqr-secret': 'secret' });
    expect(result.results).toEqual([{ status: 'unmatched' }]);
    expect(restaurant.findDiningSessionByCode).not.toHaveBeenCalled();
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
