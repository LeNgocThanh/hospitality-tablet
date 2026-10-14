import { OrchestratorService } from '../orchestrator/orchestrator.service';

const mockStt = {
  transcribe: jest.fn(),
  healthCheck: jest.fn(),
};

const mockTts = {
  synthesize: jest.fn(),
  healthCheck: jest.fn(),
};

const mockLlm = {
  chat: jest.fn(),
  parseQuestion: jest.fn(),
  healthCheck: jest.fn(),
};

const mockRag = {
  search: jest.fn(),
  healthCheck: jest.fn(),
};

const mockSession = {
  getHistory: jest.fn(),
  getSummary: jest.fn(),
  getTags: jest.fn(),
  appendHistory: jest.fn(),
  clearSession: jest.fn(),
  setSummary: jest.fn(),
  setTags: jest.fn(),
  isUsingRedis: true,
};

const mockHotels = {
  findBySlug: jest.fn(),
  listLiveApis: jest.fn(),
};

const mockAnalytics = {
  logConversation: jest.fn(),
  queueSurvey: jest.fn(),
  markIdle: jest.fn(),
  touchConversation: jest.fn(),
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

describe('OrchestratorService dynamic facts', () => {
  let service: OrchestratorService;

  beforeEach(() => {
    jest.clearAllMocks();

    service = new OrchestratorService(
      mockStt as any,
      mockTts as any,
      mockLlm as any,
      mockRag as any,
      mockSession as any,
      mockHotels as any,
      mockAnalytics as any,
      mockWebhook as any,
      mockScenarios as any,
      mockRestaurant as any,
    );

    mockHotels.findBySlug.mockResolvedValue({ settings: { saveConversations: true, timezone: 'Asia/Ho_Chi_Minh' } });
    mockHotels.listLiveApis.mockResolvedValue([]);
    mockSession.getHistory.mockResolvedValue([]);
    mockSession.getSummary.mockResolvedValue('');
    mockSession.getTags.mockResolvedValue([]);
    mockRag.search.mockResolvedValue({ chunks: [], contextText: '' });
    mockLlm.chat.mockResolvedValue({ text: 'LLM fallback text', provider: 'ollama', usedRag: false });
    mockLlm.parseQuestion.mockResolvedValue(null);
    mockScenarios.run.mockResolvedValue({ finalText: 'LLM fallback text', ctas: [], matchedScenarios: [], modified: false });
    mockRestaurant.listEnabledMenusWithEntries.mockResolvedValue([]);
    mockTts.synthesize.mockResolvedValue({ audioB64: 'audio' });
    mockAnalytics.logConversation.mockResolvedValue(undefined);
    mockAnalytics.queueSurvey.mockResolvedValue(undefined);
    mockAnalytics.markIdle.mockResolvedValue(undefined);
    mockAnalytics.touchConversation.mockResolvedValue(undefined);
    mockWebhook.dispatch.mockResolvedValue(undefined);
  });

  it('không nhảy sang nhánh thời gian chỉ vì có từ "ngày"', async () => {
    await service.handleVoiceChat({
      text: 'Tôi làm việc trong ngày',
      sessionId: 'sess-day',
      hotelId: 'hotel-01',
    });

    expect(mockTts.synthesize).toHaveBeenCalledWith(
      expect.stringContaining('LLM fallback text'),
      'vi',
    );
    expect(mockTts.synthesize.mock.calls[0][0]).not.toMatch(/Hôm nay là|Today is|Current time/i);
  });

  it('trả lời menu nhà hàng hôm nay bằng restaurant data và không dùng RAG ngày tháng', async () => {
    mockRestaurant.listEnabledMenusWithEntries.mockResolvedValue([
      {
        id: 'menu-1',
        key: 'breakfast',
        enabled: true,
        name: { vi: 'Menu sáng' },
        schedule: { days: [], timeWindows: [{ from: '06:00', to: '10:00' }] },
        entries: [
          { id: 'e1', enabled: true, itemId: 'i1', item: { enabled: true, available: true, name: { vi: 'Phở bò' }, price: '80000', currency: 'VND' } },
        ],
      },
    ]);

    await service.handleVoiceChat({
      text: 'Menu nhà hàng hôm nay?',
      sessionId: 'sess-menu',
      hotelId: 'hotel-01',
    });

    expect(mockTts.synthesize.mock.calls[0][0]).toContain('Menu sáng');
    expect(mockTts.synthesize.mock.calls[0][0]).toContain('Phở bò');
    expect(mockRag.search).not.toHaveBeenCalled();
    expect(mockTts.synthesize.mock.calls[0][0]).not.toMatch(/Hôm nay là|Today is|Current time/i);
  });

  it('không thêm câu hỏi lại khi LLM parser bảo menu query hơi rộng nhưng restaurant data đã có', async () => {
    mockLlm.parseQuestion.mockResolvedValue({
      intents: ['restaurant_menu'],
      needsClarification: true,
      clarificationHint: 'too broad',
      raw: '{"intents":["restaurant_menu"],"needsClarification":true}',
    });
    mockRestaurant.listEnabledMenusWithEntries.mockResolvedValue([
      {
        id: 'menu-1',
        key: 'breakfast',
        enabled: true,
        name: { vi: 'Ăn sáng' },
        schedule: { days: [], timeWindows: [{ from: '06:00', to: '10:00' }] },
        entries: [
          { id: 'e1', enabled: true, itemId: 'i1', item: { enabled: true, available: true, name: { vi: 'Phở bò' }, price: '55000', currency: 'VND' } },
        ],
      },
    ]);

    await service.handleVoiceChat({
      text: 'Menu nhà hàng hôm nay?',
      sessionId: 'sess-menu-broad',
      hotelId: 'hotel-01',
    });

    expect(mockTts.synthesize.mock.calls[0][0]).toContain('Ăn sáng');
    expect(mockTts.synthesize.mock.calls[0][0]).not.toMatch(/hơi rộng|tách thành từng ý|too broad/i);
  });

  it('vẫn trả thời gian/ngày khi hỏi thật sự rõ nghĩa', async () => {
    await service.handleVoiceChat({
      text: 'Hôm nay là ngày mấy và bây giờ mấy giờ?',
      sessionId: 'sess-time',
      hotelId: 'hotel-01',
    });

    expect(mockTts.synthesize.mock.calls[0][0]).toMatch(/Hôm nay là|Hiện tại theo múi giờ/);
  });
});
