import { FallbackLlmProvider } from '../providers/fallback-llm.provider';
import { ILlmProvider } from '../interfaces/llm-provider.interface';
import { LlmMessage, LlmResult } from '@app/shared';

// ─── Mock providers ───────────────────────────────────────────────────────────

function makeMockProvider(name: string): jest.Mocked<ILlmProvider> {
  return {
    providerName: name,
    chat:         jest.fn(),
    isAvailable:  jest.fn(),
  };
}

const MOCK_RESULT = (provider: string): LlmResult => ({
  text:     `Response from ${provider}`,
  lang:     'vi',
  usedRag:  false,
  provider: provider as any,
});

const MESSAGES: LlmMessage[] = [
  { role: 'system', content: 'You are helpful.' },
  { role: 'user',   content: 'Giá phòng?' },
];

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('FallbackLlmProvider', () => {
  let primary:  jest.Mocked<ILlmProvider>;
  let fallback: jest.Mocked<ILlmProvider>;
  let provider: FallbackLlmProvider;

  beforeEach(() => {
    primary  = makeMockProvider('ollama-offline');
    fallback = makeMockProvider('gemini-cloud');
    provider = new FallbackLlmProvider(primary, fallback, {
      enabled:            true,
      latencyMsThreshold: 2000,
    });
    jest.clearAllMocks();
  });

  // ── providerName ─────────────────────────────────────────────────────────────

  it('providerName kết hợp cả 2 providers', () => {
    expect(provider.providerName).toBe('ollama-offline→gemini-cloud');
  });

  // ── fallback disabled ─────────────────────────────────────────────────────────

  describe('khi fallback disabled', () => {
    it('luôn dùng primary, không fallback', async () => {
      provider = new FallbackLlmProvider(primary, fallback, {
        enabled: false, latencyMsThreshold: 100,
      });
      primary.chat.mockRejectedValue(new Error('primary down'));

      await expect(provider.chat(MESSAGES)).rejects.toThrow('primary down');
      expect(fallback.chat).not.toHaveBeenCalled();
    });
  });

  // ── happy path ───────────────────────────────────────────────────────────────

  describe('happy path', () => {
    it('dùng primary khi thành công', async () => {
      primary.chat.mockResolvedValue(MOCK_RESULT('ollama'));

      const result = await provider.chat(MESSAGES);
      expect(result.provider).toBe('ollama');
      expect(primary.chat).toHaveBeenCalledWith(MESSAGES);
      expect(fallback.chat).not.toHaveBeenCalled();
    });

    it('truyền đúng messages xuống primary', async () => {
      primary.chat.mockResolvedValue(MOCK_RESULT('ollama'));
      await provider.chat(MESSAGES);
      expect(primary.chat).toHaveBeenCalledWith(MESSAGES);
    });
  });

  // ── error fallback ────────────────────────────────────────────────────────────

  describe('khi primary throw lỗi', () => {
    it('fallback sang cloud khi primary lỗi', async () => {
      primary.chat.mockRejectedValue(new Error('Ollama connection refused'));
      fallback.chat.mockResolvedValue(MOCK_RESULT('gemini'));

      const result = await provider.chat(MESSAGES);
      expect(result.provider).toBe('gemini');
      expect(fallback.chat).toHaveBeenCalledWith(MESSAGES);
    });

    it('re-throw nếu cả 2 đều lỗi', async () => {
      primary.chat.mockRejectedValue(new Error('primary down'));
      fallback.chat.mockRejectedValue(new Error('fallback down'));

      await expect(provider.chat(MESSAGES)).rejects.toThrow('fallback down');
    });
  });

  // ── timeout fallback ──────────────────────────────────────────────────────────

  describe('khi primary timeout', () => {
    it('fallback sang cloud khi primary quá threshold', async () => {
      const fastProvider = new FallbackLlmProvider(primary, fallback, {
        enabled: true, latencyMsThreshold: 50, // 50ms threshold rất thấp
      });

      // Primary mất 200ms — quá threshold
      primary.chat.mockImplementation(
        () => new Promise(resolve => setTimeout(() => resolve(MOCK_RESULT('ollama')), 200)),
      );
      fallback.chat.mockResolvedValue(MOCK_RESULT('gemini'));

      const result = await fastProvider.chat(MESSAGES);
      expect(result.provider).toBe('gemini');
    }, 5000);

    it('không timeout khi primary đủ nhanh', async () => {
      primary.chat.mockResolvedValue(MOCK_RESULT('ollama'));
      const result = await provider.chat(MESSAGES); // threshold 2000ms
      expect(result.provider).toBe('ollama');
      expect(fallback.chat).not.toHaveBeenCalled();
    });
  });

  // ── circuit breaker ───────────────────────────────────────────────────────────

  describe('circuit breaker', () => {
    it('mở circuit sau MAX_FAILS lần lỗi', async () => {
      primary.chat.mockRejectedValue(new Error('down'));
      fallback.chat.mockResolvedValue(MOCK_RESULT('gemini'));

      // Fail 3 lần → circuit mở
      await provider.chat(MESSAGES);
      await provider.chat(MESSAGES);
      await provider.chat(MESSAGES);

      // Lần 4: primary không được gọi vì circuit đang mở
      primary.chat.mockClear();
      await provider.chat(MESSAGES);

      expect(primary.chat).not.toHaveBeenCalled();
      expect(fallback.chat).toHaveBeenCalled();
    });

    it('reset failCount sau khi primary thành công', async () => {
      primary.chat.mockRejectedValueOnce(new Error('down'));
      primary.chat.mockRejectedValueOnce(new Error('down'));
      primary.chat.mockResolvedValue(MOCK_RESULT('ollama')); // lần 3 OK
      fallback.chat.mockResolvedValue(MOCK_RESULT('gemini'));

      await provider.chat(MESSAGES); // fail 1
      await provider.chat(MESSAGES); // fail 2
      await provider.chat(MESSAGES); // success → reset

      primary.chat.mockClear();
      fallback.chat.mockClear();

      // Lần tiếp theo primary phải được gọi lại
      primary.chat.mockResolvedValue(MOCK_RESULT('ollama'));
      await provider.chat(MESSAGES);
      expect(primary.chat).toHaveBeenCalled();
    });

    it('half-open sau CIRCUIT_OPEN_MS — thử lại primary', async () => {
      // Tạo provider với circuit open ngay
      const provider2 = new FallbackLlmProvider(primary, fallback, {
        enabled: true, latencyMsThreshold: 5000,
      });

      // Hack: set internal state
      (provider2 as any).failCount    = 3;
      (provider2 as any).lastFailTime = Date.now() - 70_000; // 70s trước

      primary.chat.mockResolvedValue(MOCK_RESULT('ollama'));
      fallback.chat.mockResolvedValue(MOCK_RESULT('gemini'));

      const result = await provider2.chat(MESSAGES);
      // Circuit phải half-open → thử primary
      expect(primary.chat).toHaveBeenCalled();
      expect(result.provider).toBe('ollama');
    });
  });

  // ── isAvailable ───────────────────────────────────────────────────────────────

  describe('isAvailable()', () => {
    it('true khi primary available', async () => {
      primary.isAvailable.mockResolvedValue(true);
      fallback.isAvailable.mockResolvedValue(false);
      expect(await provider.isAvailable()).toBe(true);
    });

    it('true khi fallback available', async () => {
      primary.isAvailable.mockResolvedValue(false);
      fallback.isAvailable.mockResolvedValue(true);
      expect(await provider.isAvailable()).toBe(true);
    });

    it('false khi cả 2 không available', async () => {
      primary.isAvailable.mockResolvedValue(false);
      fallback.isAvailable.mockResolvedValue(false);
      expect(await provider.isAvailable()).toBe(false);
    });

    it('kiểm tra cả 2 song song', async () => {
      primary.isAvailable.mockResolvedValue(true);
      fallback.isAvailable.mockResolvedValue(true);
      await provider.isAvailable();
      expect(primary.isAvailable).toHaveBeenCalled();
      expect(fallback.isAvailable).toHaveBeenCalled();
    });
  });
});
