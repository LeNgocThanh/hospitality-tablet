import { LlmService } from '../llm.service';
import { ILlmProvider } from '../interfaces/llm-provider.interface';
import { LlmResult, RagChunk } from '@app/shared';

const mockProvider: jest.Mocked<ILlmProvider> = {
  providerName: 'mock-llm',
  chat:         jest.fn(),
  isAvailable:  jest.fn(),
};

const mockConfig = {
  get: (key: string, def?: any) =>
    key === 'ai.llm.systemPrompt'
      ? 'You are a helpful hospitality assistant. Respond in language: {{lang}}.'
      : def,
};

describe('LlmService', () => {
  let service: LlmService;

  beforeEach(() => {
    service = new LlmService(mockProvider, mockConfig as any);
    jest.clearAllMocks();
  });

  describe('chat()', () => {
    const mockResult: LlmResult = {
      text:      'PhÃ²ng Deluxe giÃ¡ 1.800.000 VNÄ/Ä‘Ãªm.',
      lang:      'vi',
      usedRag:   false,
      provider:  'ollama',
    };

    it('gá»i provider vá»›i messages Ä‘Ãºng format', async () => {
      mockProvider.chat.mockResolvedValue(mockResult);

      await service.chat('GiÃ¡ phÃ²ng bao nhiÃªu?', 'vi');

      const call = mockProvider.chat.mock.calls[0][0];
      expect(call[0].role).toBe('system');
      expect(call[call.length - 1].role).toBe('user');
      expect(call[call.length - 1].content).toBe('GiÃ¡ phÃ²ng bao nhiÃªu?');
    });

    it('inject RAG context vÃ o system prompt', async () => {
      mockProvider.chat.mockResolvedValue({ ...mockResult, usedRag: true });

      const chunks: RagChunk[] = [
        { content: 'PhÃ²ng Deluxe: 1.800.000 VNÄ/Ä‘Ãªm', score: 0.9, category: 'policy', lang: 'vi', documentId: 'd1' },
      ];
      await service.chat('GiÃ¡ phÃ²ng?', 'vi', chunks);

      const systemMsg = mockProvider.chat.mock.calls[0][0][0].content;
      expect(systemMsg).toContain('PhÃ²ng Deluxe: 1.800.000');
      expect(systemMsg).toContain('knowledge base context');
    });

    it('set usedRag=true khi cÃ³ RAG chunks', async () => {
      mockProvider.chat.mockResolvedValue(mockResult);
      const chunks: RagChunk[] = [
        { content: 'test', score: 0.8, category: 'menu', lang: 'vi', documentId: 'd1' },
      ];
      const result = await service.chat('test', 'vi', chunks);
      expect(result.usedRag).toBe(true);
    });

    it('set usedRag=false khi khÃ´ng cÃ³ RAG chunks', async () => {
      mockProvider.chat.mockResolvedValue(mockResult);
      const result = await service.chat('test', 'vi', []);
      expect(result.usedRag).toBe(false);
    });

    it('override lang tá»« STT detect', async () => {
      mockProvider.chat.mockResolvedValue({ ...mockResult, lang: 'ja' });
      const result = await service.chat('test', 'vi', []);
      // Lang pháº£i dÃ¹ng tá»« param, khÃ´ng tá»« LLM output
      expect(result.lang).toBe('vi');
    });

    it('giá»¯ tá»‘i Ä‘a 6 messages history', async () => {
      mockProvider.chat.mockResolvedValue(mockResult);
      const longHistory = Array.from({ length: 10 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' as const : 'assistant' as const,
        content: `message ${i}`,
      }));
      await service.chat('new question', 'vi', [], longHistory);

      const call    = mockProvider.chat.mock.calls[0][0];
      const history = call.slice(1, -1); // bá» system + user cuá»‘i
      expect(history.length).toBeLessThanOrEqual(6);
    });

    it('system prompt cÃ³ ngÃ´n ngá»¯ Ä‘Ãºng', async () => {
      mockProvider.chat.mockResolvedValue(mockResult);
      await service.chat('test', 'en');

      const systemMsg = mockProvider.chat.mock.calls[0][0][0].content;
      expect(systemMsg).toContain('en');
    });
  });

  describe('healthCheck()', () => {
    it('tráº£ vá» available=true', async () => {
      mockProvider.isAvailable.mockResolvedValue(true);
      const result = await service.healthCheck();
      expect(result).toEqual({ provider: 'mock-llm', available: true });
    });
  });
  describe('parseQuestion()', () => {
    it('parse được nhiều intents từ JSON hợp lệ', async () => {
      mockProvider.chat.mockResolvedValue({
        text: '{"intents":["date","weather","travel"],"needsClarification":false,"clarificationHint":"none"}',
        lang: 'vi',
        usedRag: false,
        provider: 'ollama',
      });

      const result = await service.parseQuestion('hôm nay thứ mấy và thời tiết thế nào, tôi muốn đi du lịch?', 'vi');

      expect(result).toEqual({
        intents: ['date', 'weather', 'travel'],
        needsClarification: false,
        clarificationHint: 'none',
        raw: '{"intents":["date","weather","travel"],"needsClarification":false,"clarificationHint":"none"}',
      });
    });

    it('cắt intents vượt quá 3 phần tử', async () => {
      mockProvider.chat.mockResolvedValue({
        text: '{"intents":["date","weather","fx","travel"],"needsClarification":true}',
        lang: 'vi',
        usedRag: false,
        provider: 'ollama',
      });

      const result = await service.parseQuestion('test', 'vi');

      expect(result?.intents).toEqual(['date', 'weather', 'fx']);
      expect(result?.needsClarification).toBe(true);
    });

    it('parse được JSON khi provider bọc trong markdown fence', async () => {
      mockProvider.chat.mockResolvedValue({
        text: '```json\n{"intents":["unknown"],"needsClarification":false,"clarificationHint":null}\n```',
        lang: 'zh',
        usedRag: false,
        provider: 'ollama',
      });

      const result = await service.parseQuestion('你好', 'zh');

      expect(result?.intents).toEqual(['unknown']);
      expect(result?.needsClarification).toBe(false);
    });

    it('trả null khi parser lỗi JSON', async () => {
      mockProvider.chat.mockResolvedValue({
        text: 'not-json',
        lang: 'vi',
        usedRag: false,
        provider: 'ollama',
      });

      await expect(service.parseQuestion('test', 'vi')).resolves.toBeNull();
    });
  });
});
