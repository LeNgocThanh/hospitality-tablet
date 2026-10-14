import { TtsService } from '../tts.service';
import { ITtsProvider } from '../interfaces/tts-provider.interface';
import { TtsResult } from '@app/shared';

const mockProvider: jest.Mocked<ITtsProvider> = {
  providerName: 'mock-tts',
  synthesize:   jest.fn(),
  isAvailable:  jest.fn(),
};

describe('TtsService', () => {
  let service: TtsService;

  beforeEach(() => {
    service = new TtsService(mockProvider);
    jest.clearAllMocks();
  });

  describe('synthesize()', () => {
    it('trả về TtsResult từ provider', async () => {
      const expected: TtsResult = {
        audioB64:   'UklGRi...',
        format:     'wav',
        sampleRate: 22050,
        voice:      'vi_VN-vais1000-medium',
        provider:   'piper',
      };
      mockProvider.synthesize.mockResolvedValue(expected);

      const result = await service.synthesize('Xin chào quý khách', 'vi');
      expect(result).toEqual(expected);
      expect(mockProvider.synthesize).toHaveBeenCalledWith('Xin chào quý khách', 'vi', 1.0);
    });

    it('truyền speed xuống provider', async () => {
      mockProvider.synthesize.mockResolvedValue({
        audioB64: 'x', format: 'wav', sampleRate: 22050, voice: 'test', provider: 'piper',
      });
      await service.synthesize('test', 'en', 1.5);
      expect(mockProvider.synthesize).toHaveBeenCalledWith('test', 'en', 1.5);
    });

    it('dùng speed mặc định 1.0', async () => {
      mockProvider.synthesize.mockResolvedValue({
        audioB64: 'x', format: 'wav', sampleRate: 22050, voice: 'test', provider: 'piper',
      });
      await service.synthesize('test', 'vi');
      expect(mockProvider.synthesize).toHaveBeenCalledWith('test', 'vi', 1.0);
    });

    it('re-throw lỗi từ provider', async () => {
      mockProvider.synthesize.mockRejectedValue(new Error('TTS failed'));
      await expect(service.synthesize('test', 'vi')).rejects.toThrow('TTS failed');
    });

    it('hỗ trợ các ngôn ngữ khác nhau', async () => {
      mockProvider.synthesize.mockResolvedValue({
        audioB64: 'x', format: 'wav', sampleRate: 22050, voice: 'en', provider: 'piper',
      });
      for (const lang of ['vi', 'en', 'zh', 'ja', 'ko'] as const) {
        await service.synthesize('test', lang);
        expect(mockProvider.synthesize).toHaveBeenCalledWith('test', lang, 1.0);
      }
    });
  });

  describe('healthCheck()', () => {
    it('trả về đúng provider name', async () => {
      mockProvider.isAvailable.mockResolvedValue(true);
      const result = await service.healthCheck();
      expect(result.provider).toBe('mock-tts');
      expect(result.available).toBe(true);
    });
  });
});
