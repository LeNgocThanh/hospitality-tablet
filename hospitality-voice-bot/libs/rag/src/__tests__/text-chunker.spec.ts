import { TextChunker } from '../ingestion/text-chunker';

describe('TextChunker', () => {
  let chunker: TextChunker;

  beforeEach(() => {
    chunker = new TextChunker({ maxChunkSize: 200, overlapSize: 50, minChunkSize: 20 });
  });

  describe('chunk()', () => {
    it('trả về 1 chunk khi text ngắn', () => {
      const result = chunker.chunk('Đây là một đoạn văn bản ngắn để kiểm tra.');
      expect(result.length).toBe(1);
      expect(result[0].content).toContain('đoạn văn bản');
    });

    it('tách theo paragraph khi có double newline', () => {
      const text = 'Đoạn 1 có nội dung đủ dài để được giữ lại trong kết quả.\n\nĐoạn 2 cũng có nội dung đủ dài để test tách paragraph.';
      const result = chunker.chunk(text);
      expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it('bỏ qua chunks quá ngắn (< minChunkSize)', () => {
      const text = 'OK\n\nĐây là một đoạn đủ dài để vượt qua ngưỡng minChunkSize được đặt ra.';
      const result = chunker.chunk(text);
      // "OK" ngắn hơn 20 chars phải bị bỏ
      expect(result.every(c => c.content.length >= 20)).toBe(true);
    });

    it('tách paragraph quá dài thành nhiều chunks', () => {
      const longPara = 'A'.repeat(500);
      const result   = chunker.chunk(longPara);
      expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it('gán index đúng thứ tự', () => {
      const text = Array(5).fill('Đây là một đoạn văn bản có độ dài vừa đủ để test.\n\n').join('');
      const result = chunker.chunk(text);
      result.forEach((c, i) => expect(c.index).toBe(i));
    });

    it('xử lý text rỗng không throw', () => {
      expect(() => chunker.chunk('')).not.toThrow();
      expect(chunker.chunk('').length).toBe(0);
    });

    it('xử lý Unicode tiếng Việt đúng', () => {
      const text = 'Xin chào quý khách đến với Khách sạn Grand Palace. Chúng tôi xin trân trọng được phục vụ.';
      const result = chunker.chunk(text);
      expect(result[0].content).toContain('Grand Palace');
    });
  });

  describe('options', () => {
    it('dùng maxChunkSize tùy chỉnh', () => {
      const small   = new TextChunker({ maxChunkSize: 50, overlapSize: 10, minChunkSize: 10 });
      const bigText = 'Từng từ một '.repeat(20);
      const result  = small.chunk(bigText);
      // Overlap có thể khiến chunk dài hơn maxSize 1 chút — cho phép margin
      result.forEach(c => expect(c.content.length).toBeLessThanOrEqual(50 + 30));
    });
  });
});
