import { SttService } from '../stt.service';
import { ISttProvider } from '../interfaces/stt-provider.interface';
import { SttResult } from '@app/shared';

const mockProvider: jest.Mocked<ISttProvider> = {
  providerName: 'mock-stt',
  transcribe:   jest.fn(),
  isAvailable:  jest.fn(),
};

describe('SttService', () => {
  let service: SttService;

  beforeEach(() => {
    service = new SttService(mockProvider);
    jest.clearAllMocks();
  });

  describe('transcribe()', () => {
    it('trả về SttResult từ provider', async () => {
      const expected: SttResult = {
        text: 'Xin chào, tôi muốn đặt phòng',
        lang: 'vi',
        confidence: 0.95,
        durationMs: 320,
      };
      mockProvider.transcribe.mockResolvedValue(expected);

      const buf    = Buffer.from('fake-audio-data');
      const result = await service.transcribe(buf);

      expect(result).toEqual(expected);
      expect(mockProvider.transcribe).toHaveBeenCalledWith(buf, undefined);
    });

    it('truyền mimeType xuống provider', async () => {
      mockProvider.transcribe.mockResolvedValue({
        text: 'test', lang: 'en', durationMs: 100,
      });
      await service.transcribe(Buffer.from('x'), 'audio/webm');
      expect(mockProvider.transcribe).toHaveBeenCalledWith(
        expect.any(Buffer), 'audio/webm',
      );
    });

    it('re-throw lỗi từ provider', async () => {
      mockProvider.transcribe.mockRejectedValue(new Error('STT timeout'));
      await expect(service.transcribe(Buffer.from('x'))).rejects.toThrow('STT timeout');
    });

    it('detect ngôn ngữ EN', async () => {
      mockProvider.transcribe.mockResolvedValue({
        text: 'What time is check-in?', lang: 'en', durationMs: 280,
      });
      const result = await service.transcribe(Buffer.from('x'));
      expect(result.lang).toBe('en');
    });
  });

  describe('healthCheck()', () => {
    it('trả về available=true khi provider OK', async () => {
      mockProvider.isAvailable.mockResolvedValue(true);
      const result = await service.healthCheck();
      expect(result).toEqual({ provider: 'mock-stt', available: true });
    });

    it('trả về available=false khi provider down', async () => {
      mockProvider.isAvailable.mockResolvedValue(false);
      const result = await service.healthCheck();
      expect(result.available).toBe(false);
    });
  });
});
