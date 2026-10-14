import { FallbackTtsProvider } from '../providers/fallback-tts.provider';
import { ITtsProvider } from '../interfaces/tts-provider.interface';
import { TtsResult } from '@app/shared';

function makeMock(name: string): jest.Mocked<ITtsProvider> {
  return { providerName: name, synthesize: jest.fn(), isAvailable: jest.fn() };
}

const MOCK_RESULT = (provider: string): TtsResult => ({
  audioB64:   `audio-from-${provider}`,
  format:     'wav',
  sampleRate: 22050,
  voice:      'vi-test',
  provider:   provider as any,
});

describe('FallbackTtsProvider', () => {
  let primary:  jest.Mocked<ITtsProvider>;
  let fallback: jest.Mocked<ITtsProvider>;
  let provider: FallbackTtsProvider;

  beforeEach(() => {
    primary  = makeMock('piper-offline');
    fallback = makeMock('azure-cloud');
    provider = new FallbackTtsProvider(primary, fallback);
    jest.clearAllMocks();
  });

  it('providerName kết hợp cả 2', () => {
    expect(provider.providerName).toBe('piper-offline→azure-cloud');
  });

  describe('synthesize()', () => {
    it('dùng primary khi OK', async () => {
      primary.synthesize.mockResolvedValue(MOCK_RESULT('piper'));
      const r = await provider.synthesize('test', 'vi');
      expect(r.provider).toBe('piper');
      expect(fallback.synthesize).not.toHaveBeenCalled();
    });

    it('fallback khi primary lỗi', async () => {
      primary.synthesize.mockRejectedValue(new Error('piper down'));
      fallback.synthesize.mockResolvedValue(MOCK_RESULT('azure'));
      const r = await provider.synthesize('test', 'vi');
      expect(r.provider).toBe('azure');
    });

    it('truyền đúng text, lang, speed', async () => {
      primary.synthesize.mockResolvedValue(MOCK_RESULT('piper'));
      await provider.synthesize('Xin chào quý khách', 'vi', 1.2);
      expect(primary.synthesize).toHaveBeenCalledWith('Xin chào quý khách', 'vi', 1.2);
    });

    it('re-throw khi cả 2 lỗi', async () => {
      primary.synthesize.mockRejectedValue(new Error('piper down'));
      fallback.synthesize.mockRejectedValue(new Error('azure down'));
      await expect(provider.synthesize('test', 'vi')).rejects.toThrow('azure down');
    });

    it('circuit open sau 3 lần lỗi liên tiếp', async () => {
      primary.synthesize.mockRejectedValue(new Error('down'));
      fallback.synthesize.mockResolvedValue(MOCK_RESULT('azure'));

      await provider.synthesize('t', 'vi'); // fail 1
      await provider.synthesize('t', 'vi'); // fail 2
      await provider.synthesize('t', 'vi'); // fail 3 → circuit open

      primary.synthesize.mockClear();
      await provider.synthesize('t', 'vi'); // circuit open → skip primary
      expect(primary.synthesize).not.toHaveBeenCalled();
    });

    it('reset circuit khi primary thành công', async () => {
      primary.synthesize.mockRejectedValueOnce(new Error('down'));
      primary.synthesize.mockRejectedValueOnce(new Error('down'));
      primary.synthesize.mockResolvedValue(MOCK_RESULT('piper'));
      fallback.synthesize.mockResolvedValue(MOCK_RESULT('azure'));

      await provider.synthesize('t', 'vi'); // fail
      await provider.synthesize('t', 'vi'); // fail
      await provider.synthesize('t', 'vi'); // ok → reset

      primary.synthesize.mockClear();
      primary.synthesize.mockResolvedValue(MOCK_RESULT('piper'));
      const r = await provider.synthesize('t', 'vi');
      expect(primary.synthesize).toHaveBeenCalled();
      expect(r.provider).toBe('piper');
    });

    it('half-open sau 60s — thử lại primary', async () => {
      (provider as any).failCount    = 3;
      (provider as any).lastFailTime = Date.now() - 65_000;
      primary.synthesize.mockResolvedValue(MOCK_RESULT('piper'));
      const r = await provider.synthesize('t', 'vi');
      expect(r.provider).toBe('piper');
    });
  });

  describe('isAvailable()', () => {
    it('true khi primary ok', async () => {
      primary.isAvailable.mockResolvedValue(true);
      fallback.isAvailable.mockResolvedValue(false);
      expect(await provider.isAvailable()).toBe(true);
    });

    it('true khi chỉ fallback ok', async () => {
      primary.isAvailable.mockResolvedValue(false);
      fallback.isAvailable.mockResolvedValue(true);
      expect(await provider.isAvailable()).toBe(true);
    });

    it('false khi cả 2 down', async () => {
      primary.isAvailable.mockResolvedValue(false);
      fallback.isAvailable.mockResolvedValue(false);
      expect(await provider.isAvailable()).toBe(false);
    });
  });
});
