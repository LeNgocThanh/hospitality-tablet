import { Injectable, Logger } from '@nestjs/common';
import * as path from 'path';
import * as crypto from 'crypto';
import { RagCollectionScope, RagService } from '../rag.service';
import { DocumentParser } from './document-parser';
import { TextChunker, ChunkOptions } from './text-chunker';
import { SupportedLang } from '@app/shared';

export interface IngestFileOptions {
  hotelId:    string;
  lang:       SupportedLang | 'all';
  category:   string;             // menu | policy | faq | room | service | general
  documentId?: string;            // auto-generate nếu không truyền
  chunkOpts?: ChunkOptions;
  scope?: RagCollectionScope;
  metadata?: {
    hotelScope?: 'all' | 'specific';
    departmentScope?: 'all' | 'specific';
    department?: string;
    serviceKey?: string;
    tags?: string[];
  };
}

export interface IngestResult {
  documentId:  string;
  filename:    string;
  chunksTotal: number;
  lang:        string;
  category:    string;
  durationMs:  number;
}

export interface IngestTextOptions extends IngestFileOptions {
  title: string;
}

@Injectable()
export class IngestionService {
  private readonly logger  = new Logger(IngestionService.name);
  private readonly parser  = new DocumentParser();

  constructor(private readonly rag: RagService) {}

  // ─── Ingest từ file path ────────────────────────────────────────────────────

  async ingestFile(filePath: string, opts: IngestFileOptions): Promise<IngestResult> {
    const start      = Date.now();
    const filename   = path.basename(filePath);
    const documentId = opts.documentId ?? this._genId(filePath);

    this.logger.log(`Ingesting file: ${filename} [${opts.lang}/${opts.category}]`);

    // 1. Parse
    const parsed = await this.parser.parseFile(filePath);
    this.logger.debug(`Parsed ${parsed.metadata.sizeKb}KB → ${parsed.text.length} chars`);

    // 2. Chunk
    const chunker = new TextChunker(opts.chunkOpts);
    const chunks  = chunker.chunk(parsed.text);
    this.logger.debug(`Chunked → ${chunks.length} chunks`);

    // 3. Ingest vào Qdrant (qua RagService)
    const count = await this.rag.ingestDocument({
      hotelId:    opts.hotelId,
      lang:       opts.lang,
      category:   opts.category,
      documentId,
      chunks:     chunks.map(c => c.content),
      filename,
      scope:      opts.scope,
      metadata:   opts.metadata,
    });

    const durationMs = Date.now() - start;
    this.logger.log(`Done: ${count} chunks in ${durationMs}ms`);

    return { documentId, filename, chunksTotal: count, lang: opts.lang, category: opts.category, durationMs };
  }

  // ─── Ingest từ raw text ──────────────────────────────────────────────────────

  async ingestText(text: string, opts: IngestTextOptions): Promise<IngestResult> {
    const start      = Date.now();
    const documentId = opts.documentId ?? this._genId(opts.title);

    this.logger.log(`Ingesting text: "${opts.title}" [${opts.lang}/${opts.category}]`);

    const chunker = new TextChunker(opts.chunkOpts);
    const chunks  = chunker.chunk(text);

    const count = await this.rag.ingestDocument({
      hotelId:    opts.hotelId,
      lang:       opts.lang,
      category:   opts.category,
      documentId,
      chunks:     chunks.map(c => c.content),
      filename:   opts.title,
      scope:      opts.scope,
      metadata:   opts.metadata,
    });

    return {
      documentId,
      filename:    opts.title,
      chunksTotal: count,
      lang:        opts.lang,
      category:    opts.category,
      durationMs:  Date.now() - start,
    };
  }

  // ─── Ingest từ structured JSON ───────────────────────────────────────────────
  // Dùng cho menu, room list, policy list — format có cấu trúc rõ ràng

  async ingestStructuredJson(
    items: Record<string, any>[],
    opts: IngestTextOptions,
  ): Promise<IngestResult> {
    // Convert mỗi item thành 1 chunk riêng (không merge) — tối ưu cho menu/rooms
    const chunks = items.map(item => this._itemToNaturalText(item, opts.lang));

    const documentId = opts.documentId ?? this._genId(opts.title);
    const count = await this.rag.ingestDocument({
      hotelId:    opts.hotelId,
      lang:       opts.lang,
      category:   opts.category,
      documentId,
      chunks,
      filename:   opts.title,
      scope:      opts.scope,
      metadata:   opts.metadata,
    });

    return {
      documentId,
      filename:    opts.title,
      chunksTotal: count,
      lang:        opts.lang,
      category:    opts.category,
      durationMs:  0,
    };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  private _genId(seed: string): string {
    return crypto.createHash('md5').update(seed + Date.now()).digest('hex').slice(0, 12);
  }

  private _itemToNaturalText(item: Record<string, any>, lang: string): string {
    // Chuyển object thành câu tự nhiên thay vì key: value
    const parts: string[] = [];

    if (item.name || item.ten)       parts.push(item.name ?? item.ten);
    if (item.description || item.mo_ta) parts.push(item.description ?? item.mo_ta);
    if (item.price || item.gia)      parts.push(`Giá: ${item.price ?? item.gia}`);
    if (item.ingredients || item.thanh_phan) parts.push(`Thành phần: ${item.ingredients ?? item.thanh_phan}`);
    if (item.note || item.ghi_chu)   parts.push(item.note ?? item.ghi_chu);

    // Fallback: dump tất cả fields
    if (parts.length === 0) {
      return Object.entries(item)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `${k}: ${v}`)
        .join('. ');
    }

    return parts.filter(Boolean).join('. ');
  }
}
