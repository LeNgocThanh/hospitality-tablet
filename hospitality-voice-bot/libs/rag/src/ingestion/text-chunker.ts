/**
 * TextChunker — tách văn bản thành chunks có overlap
 *
 * Strategy:
 * 1. Ưu tiên tách theo paragraph (double newline)
 * 2. Nếu paragraph quá dài → tách theo câu
 * 3. Nếu câu quá dài → tách theo từ với sliding window
 */
export interface ChunkOptions {
  maxChunkSize?: number;   // ký tự, default 800
  overlapSize?:  number;   // ký tự overlap, default 150
  minChunkSize?: number;   // bỏ chunk quá ngắn, default 50
}

export interface TextChunk {
  content:    string;
  index:      number;
  charStart:  number;
  charEnd:    number;
}

export class TextChunker {
  private readonly maxSize:  number;
  private readonly overlap:  number;
  private readonly minSize:  number;

  constructor(opts: ChunkOptions = {}) {
    this.maxSize = opts.maxChunkSize ?? 800;
    this.overlap = opts.overlapSize  ?? 150;
    this.minSize = opts.minChunkSize ?? 50;
  }

  chunk(text: string): TextChunk[] {
    const cleaned = this._clean(text);
    const paragraphs = this._splitParagraphs(cleaned);
    const rawChunks  = this._mergeAndSplit(paragraphs);

    return rawChunks
      .filter(c => c.trim().length >= this.minSize)
      .map((content, index) => ({
        content: content.trim(),
        index,
        charStart: 0,   // simplified
        charEnd:   content.length,
      }));
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  private _clean(text: string): string {
    return text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/ {2,}/g, ' ')           // nhiều space → 1 space
      .replace(/\n{3,}/g, '\n\n')       // nhiều dòng trống → 2
      .trim();
  }

  private _splitParagraphs(text: string): string[] {
    return text
      .split(/\n\n+/)
      .map(p => p.trim())
      .filter(p => p.length > 0);
  }

  private _mergeAndSplit(paragraphs: string[]): string[] {
    const chunks: string[] = [];
    let current = '';

    for (const para of paragraphs) {
      if (para.length > this.maxSize) {
        // Paragraph quá dài → flush current rồi tách paragraph này
        if (current.trim()) {
          chunks.push(...this._addOverlap(chunks, current));
          current = '';
        }
        chunks.push(...this._splitLongText(para));
        continue;
      }

      const candidate = current ? `${current}\n\n${para}` : para;

      if (candidate.length <= this.maxSize) {
        current = candidate;
      } else {
        // Flush current, bắt đầu chunk mới
        if (current.trim()) chunks.push(current.trim());
        current = para;
      }
    }

    if (current.trim()) chunks.push(current.trim());

    return this._applyOverlap(chunks);
  }

  private _splitLongText(text: string): string[] {
    // Tách theo câu (. ! ? kèm space hoặc newline)
    const sentences = text.split(/(?<=[.!?。！？])\s+/);
    const chunks: string[] = [];
    let current = '';

    for (const sent of sentences) {
      if (sent.length > this.maxSize) {
        // Câu quá dài → sliding window theo từ
        if (current.trim()) { chunks.push(current.trim()); current = ''; }
        chunks.push(...this._slidingWindow(sent));
        continue;
      }

      const candidate = current ? `${current} ${sent}` : sent;
      if (candidate.length <= this.maxSize) {
        current = candidate;
      } else {
        if (current.trim()) chunks.push(current.trim());
        current = sent;
      }
    }

    if (current.trim()) chunks.push(current.trim());
    return chunks;
  }

  private _slidingWindow(text: string): string[] {
    const words  = text.split(' ');
    const chunks: string[] = [];
    let start = 0;

    while (start < words.length) {
      let end = start;
      let size = 0;
      while (end < words.length && size + words[end].length + 1 <= this.maxSize) {
        size += words[end].length + 1;
        end++;
      }
      if (end === start) end = start + 1; // tránh infinite loop
      chunks.push(words.slice(start, end).join(' '));

      // Tính overlap: lùi lại một số từ
      const overlapWords = Math.floor(this.overlap / 6); // ~6 chars/từ
      start = Math.max(start + 1, end - overlapWords);
    }
    return chunks;
  }

  private _applyOverlap(chunks: string[]): string[] {
    if (chunks.length <= 1) return chunks;

    return chunks.map((chunk, i) => {
      if (i === 0) return chunk;
      // Lấy phần cuối của chunk trước làm prefix overlap
      const prev       = chunks[i - 1];
      const overlapTxt = prev.slice(-this.overlap).trim();
      // Chỉ thêm nếu không bị duplicate
      if (chunk.startsWith(overlapTxt)) return chunk;
      return `${overlapTxt} ${chunk}`;
    });
  }

  private _addOverlap(existing: string[], current: string): string[] {
    return [current];
  }
}
