import { OrchestratorService } from '../orchestrator/orchestrator.service';
import { BadRequestException } from '@nestjs/common';

// ─── Mocks ────────────────────────────────────────────────────────────────────

const mockStt = {
  transcribe:   jest.fn(),
  healthCheck:  jest.fn(),
};

const mockTts = {
  synthesize:   jest.fn(),
  healthCheck:  jest.fn(),
};

const mockLlm = {
  chat:         jest.fn(),
  parseQuestion: jest.fn().mockResolvedValue(null),
  healthCheck:  jest.fn(),
};

const mockRag = {
  search:       jest.fn(),
  healthCheck:  jest.fn(),
};

const mockSession = {
  getHistory:     jest.fn(),
  getSummary:     jest.fn().mockResolvedValue(''),
  getTags:        jest.fn().mockResolvedValue([]),
  appendHistory:  jest.fn(),
  clearSession:   jest.fn(),
  isUsingRedis:   true,
};

const mockHotels = {
  findBySlug: jest.fn(),
  listLiveApis: jest.fn().mockResolvedValue([]),
};

const mockAnalytics = {
  logConversation: jest.fn(),
  queueSurvey: jest.fn().mockResolvedValue(undefined),
  markIdle: jest.fn().mockResolvedValue(undefined),
  touchConversation: jest.fn().mockResolvedValue(undefined),
};

const mockWebhook = {
  dispatch: jest.fn(),
};

const mockScenarios = {
  run: jest.fn(),
};

const mockRestaurant = {
  listEnabledMenusWithEntries: jest.fn(),
};

// ─── Default return values ────────────────────────────────────────────────────

const DEFAULT_STT_RESULT   = { text: 'Giá phòng bao nhiêu?', lang: 'vi', durationMs: 300 };
const DEFAULT_RAG_RESULT   = { chunks: [], contextText: '' };
const DEFAULT_LLM_RESULT   = { text: 'Phòng Deluxe 1.800.000 VNĐ/đêm', lang: 'vi', usedRag: false, provider: 'ollama' };
const DEFAULT_TTS_RESULT   = { audioB64: 'UklGRi...', format: 'wav', sampleRate: 22050, voice: 'vi', provider: 'piper' };
const DEFAULT_SCENARIO_RES = { finalText: DEFAULT_LLM_RESULT.text, ctas: [], matchedScenarios: [], modified: false };
const DEFAULT_HOTEL        = { settings: { saveConversations: true } };

describe('OrchestratorService', () => {
  let service: OrchestratorService;

  beforeEach(() => {
    service = new OrchestratorService(
      mockStt     as any,
      mockTts     as any,
      mockLlm     as any,
      mockRag     as any,
      mockSession as any,
      mockHotels  as any,
      mockAnalytics as any,
      mockWebhook   as any,
      mockScenarios as any,
      mockRestaurant as any,
    );

    jest.clearAllMocks();

    // Default happy-path mocks
    mockStt.transcribe.mockResolvedValue(DEFAULT_STT_RESULT);
    mockRag.search.mockResolvedValue(DEFAULT_RAG_RESULT);
    mockLlm.chat.mockResolvedValue(DEFAULT_LLM_RESULT);
    mockTts.synthesize.mockResolvedValue(DEFAULT_TTS_RESULT);
    mockSession.getHistory.mockResolvedValue([]);
    mockSession.appendHistory.mockResolvedValue(undefined);
    mockHotels.findBySlug.mockResolvedValue(DEFAULT_HOTEL);
    mockScenarios.run.mockResolvedValue(DEFAULT_SCENARIO_RES);
    mockRestaurant.listEnabledMenusWithEntries.mockResolvedValue([]);
    mockAnalytics.logConversation.mockResolvedValue(undefined);
    mockWebhook.dispatch.mockResolvedValue(undefined);
  });

  // ─── Text chat ──────────────────────────────────────────────────────────────

  describe('handleVoiceChat() — text mode', () => {
    const baseReq = { text: 'Giá phòng?', sessionId: 'sess-1', hotelId: 'hotel-01' };

    it('trả về response đúng cấu trúc', async () => {
      const res = await service.handleVoiceChat(baseReq);

      expect(res).toMatchObject({
        text:      DEFAULT_SCENARIO_RES.finalText,
        audioB64:  DEFAULT_TTS_RESULT.audioB64,
        lang:      'vi',
        sessionId: 'sess-1',
        meta:      expect.objectContaining({
          llmProvider:     'ollama',
          usedRag:         false,
          totalDurationMs: expect.any(Number),
        }),
      });
    });

    it('không gọi STT khi có text', async () => {
      await service.handleVoiceChat(baseReq);
      expect(mockStt.transcribe).not.toHaveBeenCalled();
    });

    it('gọi RAG với hotelId đúng', async () => {
      await service.handleVoiceChat(baseReq);
      expect(mockRag.search).toHaveBeenCalledWith(
        baseReq.text, 'vi', 'hotel-01',
      );
    });

    it('gọi LLM với history từ session', async () => {
      const history = [
        { role: 'user',      content: 'câu trước' },
        { role: 'assistant', content: 'trả lời trước' },
      ];
      mockSession.getHistory.mockResolvedValue(history);

      await service.handleVoiceChat(baseReq);
      expect(mockLlm.chat).toHaveBeenCalledWith(
        baseReq.text, 'vi', [], history,
      );
    });

    it('lưu history sau khi chat', async () => {
      await service.handleVoiceChat(baseReq);
      expect(mockSession.appendHistory).toHaveBeenCalledWith(
        'sess-1', baseReq.text, DEFAULT_LLM_RESULT.text,
      );
    });

    it('gọi TTS với lang đúng', async () => {
      await service.handleVoiceChat(baseReq);
      expect(mockTts.synthesize).toHaveBeenCalledWith(
        expect.any(String), 'vi',
      );
    });

    it('dùng preferredLang override khi được cung cấp', async () => {
      await service.handleVoiceChat({ ...baseReq, preferredLang: 'en' as any });
      expect(mockTts.synthesize).toHaveBeenCalledWith(expect.any(String), 'en');
    });

    it('throw BadRequestException khi không có text và audio', async () => {
      await expect(service.handleVoiceChat({ sessionId: 's', hotelId: 'h' } as any))
        .rejects.toThrow(BadRequestException);
    });

    it('không bắt nhầm nhánh thời gian chỉ vì có từ "ngày"', async () => {
      await service.handleVoiceChat({ text: 'Tôi làm việc trong ngày', sessionId: 'sess-day', hotelId: 'hotel-01' });
      expect(mockRag.search).toHaveBeenCalledWith('Tôi làm việc trong ngày', 'vi', 'hotel-01');
    });
  });

  // ─── Audio chat ─────────────────────────────────────────────────────────────

  describe('handleVoiceChat() — audio mode', () => {
    const audioReq = {
      audioB64:  Buffer.from('fake').toString('base64'),
      sessionId: 'sess-2',
      hotelId:   'hotel-01',
    };

    it('gọi STT khi có audioB64', async () => {
      await service.handleVoiceChat(audioReq);
      expect(mockStt.transcribe).toHaveBeenCalled();
    });

    it('dùng ngôn ngữ từ STT detect', async () => {
      mockStt.transcribe.mockResolvedValue({ text: 'What time is check-in?', lang: 'en', durationMs: 280 });
      await service.handleVoiceChat(audioReq);
      expect(mockTts.synthesize).toHaveBeenCalledWith(expect.any(String), 'en');
    });

    it('meta có sttDurationMs', async () => {
      const res = await service.handleVoiceChat(audioReq);
      expect(res.meta.sttDurationMs).toBeGreaterThanOrEqual(0);
    });
  });

  // ─── Scenario engine ─────────────────────────────────────────────────────────

  describe('Scenario Engine integration', () => {
    it('dùng finalText từ scenario thay LLM text khi modified=true', async () => {
      mockScenarios.run.mockResolvedValue({
        finalText:        'Bot text + 🎬 Link video: https://youtube.com',
        ctas:             [{ type: 'video', url: 'https://youtube.com', label: { vi: 'Xem video' }, icon: '🎬' }],
        matchedScenarios: ['Du lịch & Tour'],
        modified:         true,
      });

      const res = await service.handleVoiceChat({ text: 'tour', sessionId: 's', hotelId: 'h' });
      expect(res.text).toContain('Link video');
    });

    it('TTS nhận text đã strip links/emoji', async () => {
      mockScenarios.run.mockResolvedValue({
        finalText:        'Hội An rất đẹp.\n\n🎬 Xem video: https://youtube.com',
        ctas:             [],
        matchedScenarios: ['Du lịch'],
        modified:         true,
      });

      await service.handleVoiceChat({ text: 'tour', sessionId: 's', hotelId: 'h' });

      const ttsCall = mockTts.synthesize.mock.calls[0][0] as string;
      expect(ttsCall).not.toContain('https://');
      expect(ttsCall).not.toContain('🎬');
      expect(ttsCall).toContain('Hội An');
    });

    it('CTAs xuất hiện trong meta', async () => {
      const ctas = [{ type: 'booking', url: 'https://book.com', label: { vi: 'Đặt ngay' }, icon: '📋' }];
      mockScenarios.run.mockResolvedValue({
        finalText: 'text', ctas, matchedScenarios: ['Nhà hàng'], modified: true,
      });

      const res = await service.handleVoiceChat({ text: 'ăn', sessionId: 's', hotelId: 'h' });
      expect((res.meta as any).ctas).toEqual(ctas);
    });
  });

  // ─── RAG fallback ────────────────────────────────────────────────────────────

  describe('RAG failure handling', () => {
    it('tiếp tục khi RAG lỗi — không throw', async () => {
      mockRag.search.mockRejectedValue(new Error('Qdrant connection refused'));
      await expect(
        service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' })
      ).resolves.toBeDefined();
    });

    it('gọi LLM với empty chunks khi RAG lỗi', async () => {
      mockRag.search.mockRejectedValue(new Error('RAG down'));
      await service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' });
      expect(mockLlm.chat).toHaveBeenCalledWith(expect.any(String), 'vi', [], expect.any(Array));
    });
  });

  // ─── Analytics + Webhook ──────────────────────────────────────────────────────

  describe('Analytics và Webhook', () => {
    it('gọi analytics.logConversation sau mỗi request', async () => {
      await service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' });
      // fire and forget nên đợi 1 tick
      await new Promise(r => setTimeout(r, 10));
      expect(mockAnalytics.logConversation).toHaveBeenCalled();
    });

    it('gọi webhook.dispatch sau mỗi request thành công', async () => {
      await service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' });
      await new Promise(r => setTimeout(r, 10));
      expect(mockWebhook.dispatch).toHaveBeenCalledWith(
        'h', 'conversation.created', expect.any(Object),
      );
    });

    it('gọi webhook conversation.error khi có lỗi', async () => {
      mockLlm.chat.mockRejectedValue(new Error('LLM down'));
      await expect(
        service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' })
      ).rejects.toThrow();
      await new Promise(r => setTimeout(r, 10));
      expect(mockWebhook.dispatch).toHaveBeenCalledWith(
        'h', 'conversation.error', expect.objectContaining({ error: 'LLM down' }),
      );
    });

    it('không lưu text khi saveConversations=false', async () => {
      mockHotels.findBySlug.mockResolvedValue({ settings: { saveConversations: false } });
      await service.handleVoiceChat({ text: 'private', sessionId: 's', hotelId: 'h' });
      await new Promise(r => setTimeout(r, 10));

      const logCall = mockAnalytics.logConversation.mock.calls[0][0];
      expect(logCall.saveText).toBe(false);
    });
  });

  // ─── healthCheck ─────────────────────────────────────────────────────────────

  describe('healthCheck()', () => {
    it('trả về status tất cả services', async () => {
      mockStt.healthCheck.mockResolvedValue({ provider: 'whisper', available: true });
      mockTts.healthCheck.mockResolvedValue({ provider: 'piper',   available: true });
      mockLlm.healthCheck.mockResolvedValue({ provider: 'ollama',  available: true });
      mockRag.healthCheck.mockResolvedValue({ qdrant: true, ollama: true });

      const result = await service.healthCheck();
      expect(result.stt.available).toBe(true);
      expect(result.tts.available).toBe(true);
      expect(result.llm.available).toBe(true);
      expect(result.rag.qdrant).toBe(true);
      expect(result.session.provider).toBe('redis');
    });
  });

  // ─── clearSession ─────────────────────────────────────────────────────────────

  describe('clearSession()', () => {
    it('gọi session.clearSession với đúng sessionId', async () => {
      await service.clearSession('sess-abc');
      expect(mockSession.clearSession).toHaveBeenCalledWith('sess-abc');
    });
  });

  // ─── _stripForTts ─────────────────────────────────────────────────────────────

  describe('_stripForTts() — private via integration', () => {
    it('strip URLs khỏi TTS input', async () => {
      mockScenarios.run.mockResolvedValue({
        finalText: 'Câu trả lời. Xem tại https://example.com/tour',
        ctas: [], matchedScenarios: [], modified: true,
      });
      await service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' });
      const ttsInput = mockTts.synthesize.mock.calls[0][0];
      expect(ttsInput).not.toContain('https://');
    });

    it('strip markdown bold', async () => {
      mockScenarios.run.mockResolvedValue({
        finalText: '**Phòng Deluxe** là lựa chọn tốt nhất.',
        ctas: [], matchedScenarios: [], modified: true,
      });
      await service.handleVoiceChat({ text: 'test', sessionId: 's', hotelId: 'h' });
      const ttsInput = mockTts.synthesize.mock.calls[0][0];
      expect(ttsInput).not.toContain('**');
      expect(ttsInput).toContain('Phòng Deluxe');
    });
  });
});
