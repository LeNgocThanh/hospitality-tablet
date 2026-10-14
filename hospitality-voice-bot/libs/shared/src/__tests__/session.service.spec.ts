import { SessionService } from '../session/session.service';

const mockRedis = {
  connect:    jest.fn().mockResolvedValue(undefined),
  get:        jest.fn(),
  set:        jest.fn().mockResolvedValue('OK'),
  del:        jest.fn().mockResolvedValue(1),
  ttl:        jest.fn().mockResolvedValue(1800),
  disconnect: jest.fn(),
};

jest.mock('ioredis', () => jest.fn().mockImplementation(() => mockRedis));

const mockConfig = {
  get: (key: string, def?: any) => {
    const map: Record<string, any> = {
      'session.redisUrl': 'redis://localhost:6379',
      'session.ttlSec':   1800,
    };
    return map[key] ?? def;
  },
};

describe('SessionService', () => {
  let service: SessionService;

  beforeEach(async () => {
    jest.clearAllMocks();
    service = new SessionService(mockConfig as any);
    await service.onModuleInit();
  });

  // ── isUsingRedis ──────────────────────────────────────────────────────────────

  describe('isUsingRedis', () => {
    it('true sau khi connect Redis thành công', () => {
      expect(service.isUsingRedis).toBe(true);
    });

    it('false khi không có REDIS_URL', async () => {
      const noRedisConfig = { get: (k: string, d?: any) => k === 'session.redisUrl' ? '' : d };
      const s = new SessionService(noRedisConfig as any);
      await s.onModuleInit();
      expect(s.isUsingRedis).toBe(false);
    });
  });

  // ── getHistory ────────────────────────────────────────────────────────────────

  describe('getHistory()', () => {
    it('trả về [] khi session chưa tồn tại', async () => {
      mockRedis.get.mockResolvedValue(null);
      const result = await service.getHistory('new-session');
      expect(result).toEqual([]);
    });

    it('parse JSON từ Redis đúng', async () => {
      const history = [
        { role: 'user',      content: 'Giá phòng?' },
        { role: 'assistant', content: 'Phòng Deluxe 1.800.000 VNĐ' },
      ];
      mockRedis.get.mockResolvedValue(JSON.stringify(history));
      const result = await service.getHistory('sess-1');
      expect(result).toEqual(history);
    });

    it('dùng đúng Redis key prefix', async () => {
      mockRedis.get.mockResolvedValue(null);
      await service.getHistory('sess-abc');
      expect(mockRedis.get).toHaveBeenCalledWith('vbot:session:sess-abc');
    });
  });

  // ── appendHistory ─────────────────────────────────────────────────────────────

  describe('appendHistory()', () => {
    it('thêm user + assistant messages vào history', async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify([
        { role: 'user', content: 'câu trước' },
        { role: 'assistant', content: 'trả lời trước' },
      ]));

      await service.appendHistory('sess-1', 'câu mới', 'trả lời mới');

      const setCall  = mockRedis.set.mock.calls[0];
      const saved    = JSON.parse(setCall[1]);
      expect(saved).toHaveLength(4);
      expect(saved[2]).toEqual({ role: 'user',      content: 'câu mới' });
      expect(saved[3]).toEqual({ role: 'assistant', content: 'trả lời mới' });
    });

    it('set TTL 1800 giây', async () => {
      mockRedis.get.mockResolvedValue(null);
      await service.appendHistory('sess-1', 'q', 'a');
      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        'EX',
        1800,
      );
    });

    it('trim history xuống MAX_HISTORY (10) messages', async () => {
      const longHistory = Array.from({ length: 12 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `msg ${i}`,
      }));
      mockRedis.get.mockResolvedValue(JSON.stringify(longHistory));

      await service.appendHistory('sess-1', 'new q', 'new a');

      const saved = JSON.parse(mockRedis.set.mock.calls[0][1]);
      expect(saved.length).toBeLessThanOrEqual(10);
    });

    it('giữ messages mới nhất khi trim', async () => {
      const history = Array.from({ length: 10 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `msg ${i}`,
      }));
      mockRedis.get.mockResolvedValue(JSON.stringify(history));

      await service.appendHistory('sess-1', 'newest q', 'newest a');

      const saved = JSON.parse(mockRedis.set.mock.calls[0][1]);
      const last  = saved[saved.length - 1];
      expect(last.content).toBe('newest a');
    });
  });

  // ── clearSession ──────────────────────────────────────────────────────────────

  describe('clearSession()', () => {
    it('xóa key khỏi Redis', async () => {
      await service.clearSession('sess-del');
      expect(mockRedis.del).toHaveBeenCalledWith('vbot:session:sess-del');
    });
  });

  // ── getSessionMeta ────────────────────────────────────────────────────────────

  describe('getSessionMeta()', () => {
    it('trả về exists=true khi TTL > 0', async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify([
        { role: 'user', content: 'q1' },
        { role: 'assistant', content: 'a1' },
      ]));
      mockRedis.ttl.mockResolvedValue(900);

      const result = await service.getSessionMeta('sess-1');
      expect(result.exists).toBe(true);
      expect(result.turns).toBe(1);
      expect(result.ttl).toBe(900);
    });

    it('trả về exists=false khi key không tồn tại', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockRedis.ttl.mockResolvedValue(-2);

      const result = await service.getSessionMeta('no-sess');
      expect(result.exists).toBe(false);
      expect(result.turns).toBe(0);
    });

    it('tính turns = messages / 2', async () => {
      const history = Array.from({ length: 6 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant', content: `msg ${i}`,
      }));
      mockRedis.get.mockResolvedValue(JSON.stringify(history));
      mockRedis.ttl.mockResolvedValue(1000);

      const result = await service.getSessionMeta('sess-x');
      expect(result.turns).toBe(3);
    });
  });

  // ── In-memory fallback ────────────────────────────────────────────────────────

  describe('in-memory fallback (Redis disabled)', () => {
    let memService: SessionService;

    beforeEach(async () => {
      const noRedis = { get: (k: string, d?: any) => k === 'session.redisUrl' ? '' : d };
      memService = new SessionService(noRedis as any);
      await memService.onModuleInit();
    });

    it('isUsingRedis = false', () => {
      expect(memService.isUsingRedis).toBe(false);
    });

    it('getHistory trả về [] cho session mới', async () => {
      const r = await memService.getHistory('new');
      expect(r).toEqual([]);
    });

    it('appendHistory lưu vào memory', async () => {
      await memService.appendHistory('sess-m', 'q1', 'a1');
      const history = await memService.getHistory('sess-m');
      expect(history).toHaveLength(2);
      expect(history[0].content).toBe('q1');
      expect(history[1].content).toBe('a1');
    });

    it('clearSession xóa khỏi memory', async () => {
      await memService.appendHistory('sess-del', 'q', 'a');
      await memService.clearSession('sess-del');
      const history = await memService.getHistory('sess-del');
      expect(history).toHaveLength(0);
    });

    it('getSessionMeta trả về đúng turns', async () => {
      await memService.appendHistory('sess-meta', 'q1', 'a1');
      await memService.appendHistory('sess-meta', 'q2', 'a2');
      const meta = await memService.getSessionMeta('sess-meta');
      expect(meta.exists).toBe(true);
      expect(meta.turns).toBe(2);
    });
  });
});
