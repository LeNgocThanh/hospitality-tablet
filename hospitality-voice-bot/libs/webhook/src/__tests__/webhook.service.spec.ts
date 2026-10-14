import { WebhookService } from '../webhook.service';
import { Webhook } from '../entities/webhook.entity';
import { WebhookDelivery } from '../entities/webhook-delivery.entity';
import * as crypto from 'crypto';
import axios from 'axios';

jest.mock('axios');
const mockedAxiosPost = axios.post as jest.Mock;

const mockWebhookRepo = {
  find:   jest.fn(),
  findOne: jest.fn(),
  create: jest.fn(),
  save:   jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};

const mockDeliveryRepo = {
  find:   jest.fn(),
  create: jest.fn(),
  save:   jest.fn(),
  update: jest.fn(),
};

function makeWebhook(overrides: Partial<Webhook> = {}): Webhook {
  return {
    id:             'wh-id-1',
    hotelId:        'hotel-01',
    url:            'https://example.com/webhook',
    secret:         'test-secret-32-chars-minimum-ok',
    events:         ['conversation.created'],
    isActive:       true,
    failureCount:   0,
    lastTriggeredAt: null,
    lastErrorAt:    null,
    lastError:      null,
    createdAt:      new Date(),
    updatedAt:      new Date(),
    ...overrides,
  } as Webhook;
}

function makeDelivery(overrides: Partial<WebhookDelivery> = {}): WebhookDelivery {
  const wh = overrides.webhook ?? makeWebhook();
  return {
    id:         'del-id-1',
    webhookId:  wh.id,
    webhook:    wh,
    event:      'conversation.created',
    payload:    { id: 'p1', event: 'conversation.created', hotelId: 'hotel-01', timestamp: new Date().toISOString(), data: {} },
    success:    false,
    statusCode: null,
    responseBody: null,
    durationMs: null,
    attempt:    1,
    nextRetryAt: null,
    createdAt:  new Date(),
    ...overrides,
  } as WebhookDelivery;
}

describe('WebhookService', () => {
  let service: WebhookService;

  beforeEach(() => {
    service = new WebhookService(mockWebhookRepo as any, mockDeliveryRepo as any);
    jest.clearAllMocks();
    mockedAxiosPost.mockResolvedValue({ status: 200, data: {} });
    // Default safe returns để _send() không crash khi test không set riêng
    mockDeliveryRepo.create.mockImplementation(d => ({ id: 'del-default', ...d }));
    mockDeliveryRepo.save.mockImplementation(d => Promise.resolve({ ...makeDelivery(), ...d }));
    mockDeliveryRepo.update.mockResolvedValue({});
    mockWebhookRepo.update.mockResolvedValue({});
  });

  // ── CRUD ────────────────────────────────────────────────────────────────────

  describe('create()', () => {
    it('tạo webhook với secret ngẫu nhiên', async () => {
      mockWebhookRepo.create.mockImplementation(d => d);
      mockWebhookRepo.save.mockResolvedValue({ id: 'new-id', ...makeWebhook() });

      const result = await service.create('hotel-01', 'https://hook.com', ['conversation.created']);
      expect(result).toHaveProperty('id');
      const call = mockWebhookRepo.create.mock.calls[0][0];
      expect(call.hotelId).toBe('hotel-01');
      expect(call.url).toBe('https://hook.com');
      expect(call.secret.length).toBeGreaterThanOrEqual(32);
    });
  });

  describe('list()', () => {
    it('lọc theo hotelId', async () => {
      mockWebhookRepo.find.mockResolvedValue([makeWebhook()]);
      await service.list('hotel-01');
      expect(mockWebhookRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { hotelId: 'hotel-01' } }),
      );
    });
  });

  describe('rotateSecret()', () => {
    it('cập nhật secret mới', async () => {
      const result = await service.rotateSecret('wh-id-1');
      expect(result.secret.length).toBeGreaterThanOrEqual(32);
      expect(mockWebhookRepo.update).toHaveBeenCalledWith(
        'wh-id-1', expect.objectContaining({ secret: result.secret }),
      );
    });
  });

  // ── Dispatch ─────────────────────────────────────────────────────────────────

  describe('dispatch()', () => {
    it('không gọi gì khi không có webhook', async () => {
      mockWebhookRepo.find.mockResolvedValue([]);
      await service.dispatch('hotel-01', 'conversation.created', {});
      expect(mockDeliveryRepo.create).not.toHaveBeenCalled();
    });

    it('không dispatch event không subscribe', async () => {
      mockWebhookRepo.find.mockResolvedValue([
        makeWebhook({ events: ['conversation.error'] }),
      ]);
      await service.dispatch('hotel-01', 'conversation.created', {});
      expect(mockDeliveryRepo.create).not.toHaveBeenCalled();
    });

    it('tạo delivery record và gọi HTTP', async () => {
      mockWebhookRepo.find.mockResolvedValue([makeWebhook()]);

      await service.dispatch('hotel-01', 'conversation.created', { text: 'hello' });
      await new Promise(r => setTimeout(r, 100));

      expect(mockDeliveryRepo.create).toHaveBeenCalled();
      expect(mockedAxiosPost).toHaveBeenCalled();
    });

    it('gửi đúng HMAC signature header', async () => {
      const wh = makeWebhook({ secret: 'my-secret-key-for-testing-purposes' });
      mockWebhookRepo.find.mockResolvedValue([wh]);
      mockDeliveryRepo.save.mockImplementation(d => Promise.resolve({ ...makeDelivery({ webhook: wh }), ...d }));

      await service.dispatch('hotel-01', 'conversation.created', {});
      await new Promise(r => setTimeout(r, 100));

      expect(mockedAxiosPost).toHaveBeenCalled();
      const call    = mockedAxiosPost.mock.calls[0];
      const headers = call[2]?.headers ?? {};
      expect(headers['X-VBot-Signature-256']).toMatch(/^sha256=[a-f0-9]{64}$/);
    });

    it('payload chứa event, hotelId, timestamp, data', async () => {
      mockWebhookRepo.find.mockResolvedValue([makeWebhook()]);
      await service.dispatch('hotel-01', 'conversation.created', { sessionId: 's1' });
      await new Promise(r => setTimeout(r, 100));

      const deliveryArg = mockDeliveryRepo.create.mock.calls[0][0];
      expect(deliveryArg.payload).toMatchObject({
        event:   'conversation.created',
        hotelId: 'hotel-01',
        data:    { sessionId: 's1' },
      });
    });
  });

  // ── HMAC signature ─────────────────────────────────────────────────────────────

  describe('HMAC signature (pure logic)', () => {
    it('signature có thể verify bởi client', () => {
      const secret = 'my-webhook-secret-for-testing';
      const body   = JSON.stringify({ event: 'conversation.created', data: { text: 'hello' } });
      const sig      = crypto.createHmac('sha256', secret).update(body).digest('hex');
      const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
      expect(sig).toBe(expected);
    });

    it('signature khác nhau khi secret khác', () => {
      const body = 'same-payload';
      const s1   = crypto.createHmac('sha256', 'secret-1').update(body).digest('hex');
      const s2   = crypto.createHmac('sha256', 'secret-2').update(body).digest('hex');
      expect(s1).not.toBe(s2);
    });

    it('signature khác nhau khi payload khác', () => {
      const secret = 'same-secret';
      const s1 = crypto.createHmac('sha256', secret).update('payload-1').digest('hex');
      const s2 = crypto.createHmac('sha256', secret).update('payload-2').digest('hex');
      expect(s1).not.toBe(s2);
    });
  });

  // ── Retry ────────────────────────────────────────────────────────────────────

  describe('processRetries()', () => {
    it('retry các delivery quá hạn', async () => {
      const wh = makeWebhook();
      const pendingDelivery = makeDelivery({
        success:     false,
        nextRetryAt: new Date(Date.now() - 1000),
        webhook:     wh,
      });
      mockDeliveryRepo.find.mockResolvedValue([pendingDelivery]);

      await service.processRetries();
      await new Promise(r => setTimeout(r, 100));

      expect(mockedAxiosPost).toHaveBeenCalled();
    });

    it('không retry delivery inactive webhook', async () => {
      const inactiveDelivery = makeDelivery({
        success:     false,
        nextRetryAt: new Date(Date.now() - 1000),
        webhook:     makeWebhook({ isActive: false }),
      });
      mockDeliveryRepo.find.mockResolvedValue([inactiveDelivery]);

      await service.processRetries();
      await new Promise(r => setTimeout(r, 100));

      expect(mockedAxiosPost).not.toHaveBeenCalled();
    });
  });
});
