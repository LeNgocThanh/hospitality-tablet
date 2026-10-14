import { AnalyticsService } from '../analytics.service';

const mockQb = {
  select:          jest.fn().mockReturnThis(),
  where:           jest.fn().mockReturnThis(),
  andWhere:        jest.fn().mockReturnThis(),
  groupBy:         jest.fn().mockReturnThis(),
  orderBy:         jest.fn().mockReturnThis(),
  take:            jest.fn().mockReturnThis(),
  skip:            jest.fn().mockReturnThis(),
  getRawOne:       jest.fn().mockResolvedValue({ total: 5, errors: 1, rag_hits: 3, avg_duration_ms: 1500 }),
  getRawMany:      jest.fn().mockResolvedValue([{ lang: 'vi', count: 3 }, { lang: 'en', count: 2 }]),
  getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
};

const mockRepo = {
  save:               jest.fn(),
  create:             jest.fn(),
  count:              jest.fn().mockResolvedValue(5),
  find:               jest.fn().mockResolvedValue([]),
  findAndCount:       jest.fn().mockResolvedValue([[], 0]),
  createQueryBuilder: jest.fn().mockReturnValue(mockQb),
};

const mockSessionRepo = {
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  update: jest.fn(),
};

const mockSurveyRepo = {
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
};

describe('AnalyticsService', () => {
  let service: AnalyticsService;

  beforeEach(() => {
    service = new AnalyticsService(mockRepo as any, mockSessionRepo as any, mockSurveyRepo as any);
    jest.clearAllMocks();
    mockRepo.createQueryBuilder.mockReturnValue(mockQb);
  });

  // ── logConversation ───────────────────────────────────────────────────────────

  describe('logConversation()', () => {
    const baseDto = {
      request:  { hotelId: 'h1', sessionId: 's1', text: 'test' } as any,
      saveText: true,
    };

    it('lưu conversation với metadata đầy đủ', async () => {
      mockRepo.create.mockImplementation(d => d);
      mockRepo.save.mockResolvedValue({ id: 'c1' });

      await service.logConversation({
        ...baseDto,
        response: {
          text: 'Bot trả lời', lang: 'vi', audioB64: 'x', sessionId: 's1',
          meta: { usedRag: true, ragChunks: 3, llmProvider: 'ollama', totalDurationMs: 1500, ttsDurationMs: 200 },
        },
      });

      expect(mockRepo.save).toHaveBeenCalled();
      const saved = mockRepo.create.mock.calls[0][0];
      expect(saved.hotelId).toBe('h1');
      expect(saved.sessionId).toBe('s1');
      expect(saved.ragHit).toBe(true);
      expect(saved.ragChunks).toBe(3);
      expect(saved.llmProvider).toBe('ollama');
    });

    it('lưu userText/botText khi saveText=true', async () => {
      mockRepo.create.mockImplementation(d => d);
      mockRepo.save.mockResolvedValue({ id: 'c1' });

      await service.logConversation({
        request:  { hotelId: 'h1', sessionId: 's1', text: 'Câu hỏi của khách' } as any,
        response: { text: 'Câu trả lời', lang: 'vi', audioB64: '', sessionId: 's1', meta: {} as any },
        saveText: true,
      });

      const saved = mockRepo.create.mock.calls[0][0];
      expect(saved.userText).toBe('Câu hỏi của khách');
      expect(saved.botText).toBe('Câu trả lời');
    });

    it('ẩn userText/botText khi saveText=false', async () => {
      mockRepo.create.mockImplementation(d => d);
      mockRepo.save.mockResolvedValue({ id: 'c1' });

      await service.logConversation({
        request:  { hotelId: 'h1', sessionId: 's1', text: 'private text' } as any,
        response: { text: 'reply', lang: 'vi', audioB64: '', sessionId: 's1', meta: {} as any },
        saveText: false,
      });

      const saved = mockRepo.create.mock.calls[0][0];
      expect(saved.userText).toBeNull();
      expect(saved.botText).toBeNull();
    });

    it('lưu hadError=true và errorMessage khi có lỗi', async () => {
      mockRepo.create.mockImplementation(d => d);
      mockRepo.save.mockResolvedValue({ id: 'c1' });

      await service.logConversation({
        ...baseDto,
        error: 'Ollama connection refused',
      });

      const saved = mockRepo.create.mock.calls[0][0];
      expect(saved.hadError).toBe(true);
      expect(saved.errorMessage).toBe('Ollama connection refused');
    });

    it('không throw khi save fail — analytics không crash main flow', async () => {
      mockRepo.create.mockImplementation(d => d);
      mockRepo.save.mockRejectedValue(new Error('DB connection lost'));

      await expect(service.logConversation(baseDto)).resolves.not.toThrow();
    });

    it('detect hadAudio từ audioB64 trong request', async () => {
      mockRepo.create.mockImplementation(d => d);
      mockRepo.save.mockResolvedValue({ id: 'c1' });

      await service.logConversation({
        request:  { hotelId: 'h1', sessionId: 's1', audioB64: 'abc123' } as any,
        saveText: false,
      });

      const saved = mockRepo.create.mock.calls[0][0];
      expect(saved.hadAudio).toBe(true);
    });
  });

  // ── getConversations ──────────────────────────────────────────────────────────

  describe('getConversations()', () => {
    it('trả về phân trang đúng cấu trúc', async () => {
      mockQb.getManyAndCount.mockResolvedValue([
        [{ id: 'c1', hotelId: 'h1' }], 1,
      ]);

      const result = await service.getConversations({ hotelId: 'h1' }, 1, 20);
      expect(result).toMatchObject({
        items: expect.any(Array),
        total: 1,
        page:  1,
        limit: 20,
        pages: 1,
      });
    });

    it('tính pages đúng', async () => {
      mockQb.getManyAndCount.mockResolvedValue([[], 55]);
      const result = await service.getConversations({ hotelId: 'h1' }, 1, 20);
      expect(result.pages).toBe(3); // ceil(55/20) = 3
    });

    it('áp filter lang', async () => {
      mockQb.getManyAndCount.mockResolvedValue([[], 0]);
      await service.getConversations({ hotelId: 'h1', lang: 'vi' }, 1, 20);
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('lang'), expect.objectContaining({ lang: 'vi' }),
      );
    });

    it('áp filter ragHit', async () => {
      mockQb.getManyAndCount.mockResolvedValue([[], 0]);
      await service.getConversations({ hotelId: 'h1', ragHit: true }, 1, 20);
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ragHit'), expect.objectContaining({ ragHit: true }),
      );
    });

    it('áp full-text search khi có search param', async () => {
      mockQb.getManyAndCount.mockResolvedValue([[], 0]);
      await service.getConversations({ hotelId: 'h1', search: 'phở bò' }, 1, 20);
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE'), expect.objectContaining({ s: '%phở bò%' }),
      );
    });

    it('phân trang đúng — skip = (page-1) * limit', async () => {
      mockQb.getManyAndCount.mockResolvedValue([[], 100]);
      await service.getConversations({ hotelId: 'h1' }, 3, 10);
      expect(mockQb.skip).toHaveBeenCalledWith(20); // (3-1)*10
      expect(mockQb.take).toHaveBeenCalledWith(10);
    });
  });

  // ── getStats ──────────────────────────────────────────────────────────────────

  describe('getStats()', () => {
    it('trả về đúng cấu trúc stats', async () => {
      mockRepo.count.mockResolvedValue(10);
      mockQb.getRawOne.mockResolvedValue({
        total: 10, errors: 2, rag_hits: 7,
        avg_duration_ms: 1800, avg_stt_ms: 400, avg_tts_ms: 300,
      });
      mockQb.getRawMany
        .mockResolvedValueOnce([{ lang: 'vi', count: 7 }, { lang: 'en', count: 3 }])
        .mockResolvedValueOnce([{ date: '2026-06-01', count: 5, avg_ms: 1500 }])
        .mockResolvedValueOnce([{ provider: 'ollama', count: 8 }, { provider: 'gemini', count: 2 }]);

      const result = await service.getStats({ hotelId: 'h1' });

      expect(result).toHaveProperty('period');
      expect(result).toHaveProperty('summary');
      expect(result).toHaveProperty('byLang');
      expect(result).toHaveProperty('byDay');
      expect(result).toHaveProperty('byProvider');
      expect(result).toHaveProperty('ragHitRate');
    });

    it('tính ragHitRate đúng phần trăm', async () => {
      mockRepo.count.mockResolvedValue(10);
      mockQb.getRawOne.mockResolvedValue({ total: 10, rag_hits: 7 });
      mockQb.getRawMany.mockResolvedValue([]);

      const result = await service.getStats({ hotelId: 'h1' });
      expect(result.ragHitRate).toBe(70);
    });

    it('ragHitRate = 0 khi total = 0', async () => {
      mockRepo.count.mockResolvedValue(0);
      mockQb.getRawOne.mockResolvedValue({ total: 0, rag_hits: 0 });
      mockQb.getRawMany.mockResolvedValue([]);

      const result = await service.getStats({ hotelId: 'h1' });
      expect(result.ragHitRate).toBe(0);
    });

    it('dùng default 30 ngày khi không truyền fromDate/toDate', async () => {
      mockRepo.count.mockResolvedValue(0);
      mockQb.getRawOne.mockResolvedValue({});
      mockQb.getRawMany.mockResolvedValue([]);

      const before = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      const result = await service.getStats({ hotelId: 'h1' });

      expect(new Date(result.period.from).getTime()).toBeGreaterThan(before.getTime());
    });
  });

  // ── getRecentErrors ───────────────────────────────────────────────────────────

  describe('getRecentErrors()', () => {
    it('filter hadError=true', async () => {
      mockRepo.find.mockResolvedValue([{ id: 'e1', hadError: true }]);
      await service.getRecentErrors('h1', 5);
      expect(mockRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ hotelId: 'h1', hadError: true }),
          take: 5,
        }),
      );
    });

    it('dùng limit mặc định 10', async () => {
      mockRepo.find.mockResolvedValue([]);
      await service.getRecentErrors('h1');
      expect(mockRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ take: 10 }),
      );
    });
  });
});
