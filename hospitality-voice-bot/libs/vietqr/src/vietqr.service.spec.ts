import { VietqrService } from './vietqr.service';

function createService(overrides: { transactionRepo?: Record<string, jest.Mock> } = {}) {
  const webhookLogRepo = { save: jest.fn(async v => v), create: jest.fn(v => v) };
  const transactionRepo = {
    findOne: jest.fn(),
    save: jest.fn(async v => v),
    create: jest.fn(v => v),
    update: jest.fn(),
    find: jest.fn(),
    ...(overrides.transactionRepo ?? {}),
  };
  return { service: new VietqrService(webhookLogRepo as any, transactionRepo as any), transactionRepo };
}

const config = {
  enabled: true,
  provider: 'sepay' as const,
  bankCode: 'VCB',
  accountNo: '0123456789',
  descriptionPrefix: 'FOOD',
  webhookSecret: 'super-secret',
};

describe('VietqrService', () => {
  describe('verifyWebhookSecret', () => {
    const { service } = createService();

    it('từ chối khi khách sạn chưa cấu hình secret (trước đây là cho qua)', () => {
      expect(service.verifyWebhookSecret({ ...config, webhookSecret: '' }, { 'x-vietqr-secret': 'anything' })).toBe(false);
      expect(service.isWebhookConfigured({ ...config, webhookSecret: '' })).toBe(false);
    });

    it('nhận secret qua x-vietqr-secret, Authorization Apikey (SePay), Bearer và secure-token (Casso)', () => {
      expect(service.verifyWebhookSecret(config, { 'x-vietqr-secret': 'super-secret' })).toBe(true);
      expect(service.verifyWebhookSecret(config, { authorization: 'Apikey super-secret' })).toBe(true);
      expect(service.verifyWebhookSecret(config, { authorization: 'Bearer super-secret' })).toBe(true);
      expect(service.verifyWebhookSecret(config, { 'secure-token': 'super-secret' })).toBe(true);
    });

    it('từ chối secret sai hoặc thiếu', () => {
      expect(service.verifyWebhookSecret(config, { 'x-vietqr-secret': 'wrong' })).toBe(false);
      expect(service.verifyWebhookSecret(config, { authorization: 'super-secret' })).toBe(false);
      expect(service.verifyWebhookSecret(config, {})).toBe(false);
    });
  });

  describe('parseWebhook', () => {
    const { service } = createService();

    it('đọc đủ payload SePay và nhận diện tiền ra', () => {
      const payload = {
        id: 92704,
        gateway: 'Vietcombank',
        transactionDate: '2026-12-18 10:00:00',
        transferType: 'in',
        transferAmount: 150000,
        content: 'FOOD DS7K3QX9AB',
        referenceCode: 'MBVCB.123',
      };
      const [incoming] = service.parseWebhook(config, payload);
      expect(incoming).toMatchObject({
        provider: 'sepay',
        direction: 'in',
        amount: 150000,
        transactionId: '92704',
        content: 'FOOD DS7K3QX9AB',
        reference: 'MBVCB.123',
      });
      const [outgoing] = service.parseWebhook(config, { ...payload, transferType: 'out' });
      expect(outgoing.direction).toBe('out');
    });

    it('Casso: xử lý mọi phần tử data[], số âm là tiền ra', () => {
      const items = service.parseWebhook({ ...config, provider: 'casso' }, {
        error: 0,
        data: [
          { tid: 'T1', amount: 150000, description: 'FOOD DS7K3QX9AB' },
          { tid: 'T2', amount: -50000, description: 'chuyen di' },
        ],
      });
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({ transactionId: 'T1', amount: 150000, direction: 'in' });
      expect(items[1]).toMatchObject({ transactionId: 'T2', direction: 'out' });
    });
  });

  describe('extractReference', () => {
    const { service } = createService();
    const restaurant = { codePrefix: 'DS', bodyLength: 8 };

    it('tìm mã dù ngân hàng bỏ khoảng trắng, dấu - hoặc đổi chữ thường', () => {
      expect(service.extractReference(config, 'FOOD DS7K3QX9AB', restaurant)).toBe('DS7K3QX9AB');
      expect(service.extractReference(config, 'FOODDS7K3QX9AB', restaurant)).toBe('DS7K3QX9AB');
      expect(service.extractReference(config, 'food ds-7k3qx9ab chuyen tien', restaurant)).toBe('DS7K3QX9AB');
      expect(service.extractReference(config, 'MBVCB.123.FOOD DS7K3QX9AB.CT tu 0123', restaurant)).toBe('DS7K3QX9AB');
    });

    it('không tìm thấy mã thì trả rỗng, không lấy cả nội dung', () => {
      expect(service.extractReference(config, 'chuyen tien an trua', restaurant)).toBe('');
      expect(service.extractReference(config, '', restaurant)).toBe('');
    });

    it('mã laundry cũ có dấu - được trả về đúng dạng lưu trong DB', () => {
      const laundry = { codePrefix: 'LD', storedWithHyphen: true };
      expect(service.extractReference({ ...config, descriptionPrefix: 'LAUNDRY' }, 'LAUNDRY LDMXSGDG70', laundry)).toBe('LD-MXSGDG70');
    });
  });

  describe('createPaymentRequest', () => {
    const { service } = createService();

    it('nội dung chuyển khoản chỉ gồm tiền tố và mã, không có tên khách hay ký tự đặc biệt', () => {
      const request = service.createPaymentRequest(config, { amount: 150000, reference: 'DS7K3QX9AB' });
      expect(request).toMatchObject({ enabled: true, transferContent: 'FOOD DS7K3QX9AB', amount: 150000 });
    });

    it('không sinh QR cho bill khác VND', () => {
      expect(service.createPaymentRequest(config, { amount: 10, reference: 'DS7K3QX9AB', currency: 'USD' })).toMatchObject({ enabled: false, reason: 'VIETQR_VND_ONLY' });
    });
  });

  describe('providerTransactionKey', () => {
    const { service } = createService();

    it('dùng mã giao dịch của provider khi có', () => {
      const [item] = service.parseWebhook(config, { id: 1, transferAmount: 1000, content: 'x' });
      expect(service.providerTransactionKey(item)).toBe('sepay:1');
    });

    it('không có mã giao dịch thì băm nội dung, không dùng mã bill', () => {
      const [a] = service.parseWebhook({ ...config, provider: 'generic' }, { amount: 1000, content: 'FOOD DS7K3QX9AB', transactionDate: 't1' });
      const [b] = service.parseWebhook({ ...config, provider: 'generic' }, { amount: 1000, content: 'FOOD DS7K3QX9AB', transactionDate: 't2' });
      expect(service.providerTransactionKey(a)).toMatch(/^generic:hash:/);
      expect(service.providerTransactionKey(a)).not.toBe(service.providerTransactionKey(b));
    });
  });

  describe('applyIncomingToTransaction', () => {
    it('khớp số tiền thì matched, lệch thì amount_mismatch', async () => {
      const { service } = createService();
      const [parsed] = service.parseWebhook(config, { id: 7, transferAmount: 100000, content: 'FOOD DS7K3QX9AB' });
      const matched = await service.applyIncomingToTransaction({ status: 'pending', expectedAmount: '100000.00', metadata: {} } as any, { parsed, providerTransactionId: 'sepay:7' });
      expect(matched.status).toBe('matched');
      const mismatch = await service.applyIncomingToTransaction({ status: 'pending', expectedAmount: '120000.00', metadata: {} } as any, { parsed, providerTransactionId: 'sepay:7' });
      expect(mismatch.status).toBe('amount_mismatch');
    });

    it('không dùng lại transaction đã matched', () => {
      const { service } = createService();
      const [parsed] = service.parseWebhook(config, { id: 7, transferAmount: 100000 });
      expect(() => service.applyIncomingToTransaction({ status: 'matched', expectedAmount: '100000' } as any, { parsed, providerTransactionId: 'sepay:7' }))
        .toThrow('PAYMENT_TRANSACTION_NOT_PENDING');
    });
  });

  describe('confirmTransactionManually', () => {
    it('chỉ xác nhận được từ pending/amount_mismatch', async () => {
      const { service } = createService({
        transactionRepo: { findOne: jest.fn().mockResolvedValue({ id: 't1', hotelId: 'h', status: 'matched' }) },
      });
      await expect(service.confirmTransactionManually('h', 't1', 'admin')).rejects.toThrow('PAYMENT_TRANSACTION_ALREADY_CONFIRMED');
    });

    it('hai lần bấm đồng thời: lần cập nhật không còn dòng nào thì báo đã xác nhận', async () => {
      const { service } = createService({
        transactionRepo: {
          findOne: jest.fn().mockResolvedValue({ id: 't1', hotelId: 'h', status: 'amount_mismatch' }),
          update: jest.fn().mockResolvedValue({ affected: 0 }),
        },
      });
      await expect(service.confirmTransactionManually('h', 't1', 'admin')).rejects.toThrow('PAYMENT_TRANSACTION_ALREADY_CONFIRMED');
    });
  });
});
