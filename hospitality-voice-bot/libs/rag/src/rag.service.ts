import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QdrantClient } from '@qdrant/qdrant-js';
import axios from 'axios';
import * as crypto from 'crypto';
import { RagChunk, RagResult, SupportedLang } from '@app/shared';

export type RagCollectionScope = 'guest' | 'internal';

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);
  private readonly qdrant: QdrantClient;
  private readonly ollamaUrl: string;
  private readonly embedModel: string;
  private readonly collection: string;
  private readonly internalCollection: string;
  private readonly topK: number;
  private readonly scoreThreshold: number;

  constructor(private readonly config: ConfigService) {
    this.qdrant = new QdrantClient({
      url: this.config.get<string>('ai.rag.qdrant.url'),
    });
    this.ollamaUrl      = this.config.get<string>('ai.llm.offline.baseUrl');
    this.embedModel     = this.config.get<string>('ai.llm.offline.embedModel');
    this.collection     = this.config.get<string>('ai.rag.qdrant.collectionName');
    this.internalCollection = this.config.get<string>('ai.rag.qdrant.internalCollectionName') || `${this.collection}_internal`;
    this.topK           = this.config.get<number>('ai.rag.qdrant.topK');
    this.scoreThreshold = this.config.get<number>('ai.rag.qdrant.scoreThreshold');
  }

  // ─── Search ─────────────────────────────────────────────────────────────────

  async search(
    query: string,
    lang: SupportedLang,
    hotelId: string,
    scope: RagCollectionScope = 'guest',
    options: { department?: string } = {},
  ): Promise<RagResult> {
    const start = Date.now();

    await this._ensureCollection(scope);
    const vector = await this._embed(query);
    const collection = this._collection(scope);

    const results = await this.qdrant.search(collection, {
      vector,
      limit: scope === 'internal' ? this.topK * 5 : this.topK,
      score_threshold: this.scoreThreshold,
      filter: scope === 'internal' ? {
        must: [
          {
            should: [
              { key: 'lang', match: { value: lang } },
              { key: 'lang', match: { value: 'all' } },
            ],
          },
        ],
      } : {
        must: [
          { key: 'hotel_id', match: { value: hotelId } },
          {
            should: [
              { key: 'lang', match: { value: lang } },
              { key: 'lang', match: { value: 'all' } },
            ],
          },
        ],
      },
      with_payload: true,
    });

    const scopedResults = scope === 'internal'
      ? results.filter((r) => this._matchesInternalScope(r.payload ?? {}, hotelId, options.department)).slice(0, this.topK)
      : results;

    const chunks: RagChunk[] = scopedResults.map((r) => ({
      content:    r.payload?.content as string,
      score:      r.score,
      category:   r.payload?.category as string ?? 'general',
      lang:       r.payload?.lang as SupportedLang ?? lang,
      documentId: r.payload?.document_id as string ?? '',
    }));

    const contextText = chunks.map((c) => c.content).join('\n\n');

    this.logger.debug(
      `RAG search "${query.slice(0, 40)}" → ${chunks.length} chunks in ${Date.now() - start}ms`,
    );

    return { chunks, contextText };
  }

  // ─── Ingest ─────────────────────────────────────────────────────────────────

  async ingestDocument(doc: {
    hotelId: string;
    lang: SupportedLang | 'all';
    category: string;
    documentId: string;
    chunks: string[];
    filename?: string;
    uploadedAt?: string;
    scope?: RagCollectionScope;
    metadata?: {
      hotelScope?: 'all' | 'specific';
      departmentScope?: 'all' | 'specific';
      department?: string;
      serviceKey?: string;
      tags?: string[];
    };
  }): Promise<number> {
    await this._ensureCollection(doc.scope);
    const collection = this._collection(doc.scope);

    const points = [];
    const uploadedAt = doc.uploadedAt ?? new Date().toISOString();
    const filename = doc.filename ?? doc.documentId;

    for (let i = 0; i < doc.chunks.length; i++) {
      const vector = await this._embed(doc.chunks[i]);
      points.push({
        id:      this._toUuid(`${doc.documentId}-${i}`),  // Qdrant requires UUID or uint
        vector,
        payload: {
          content:     doc.chunks[i],
          hotel_id:    doc.hotelId,
          hotel_scope: doc.metadata?.hotelScope ?? (doc.hotelId === 'all' ? 'all' : 'specific'),
          department_scope: doc.metadata?.departmentScope ?? 'all',
          department: doc.metadata?.departmentScope === 'specific' ? doc.metadata?.department : undefined,
          service_key: doc.metadata?.serviceKey || undefined,
          tags: doc.metadata?.tags ?? [],
          lang:        doc.lang,
          category:    doc.category,
          document_id: doc.documentId,
          filename,
          uploaded_at: uploadedAt,
          chunk_index: i,
        },
      });
    }

    await this.qdrant.upsert(collection, { points, wait: true });

    this.logger.log(
      `Ingested ${points.length} chunks for doc=${doc.documentId} hotel=${doc.hotelId}`,
    );

    return points.length;
  }

  async listDocuments(hotelId?: string, scope: RagCollectionScope = 'guest'): Promise<Array<{
    documentId: string;
    filename: string;
    lang: string;
    category: string;
    chunks: number;
    uploadedAt: string | null;
    hotelId: string | null;
    ownerStatus: 'active' | 'foreign' | 'unassigned';
  }>> {
    await this._ensureCollection(scope);
    const collection = this._collection(scope);

    const documents = new Map<string, {
      documentId: string;
      filename: string;
      lang: string;
      category: string;
      chunks: number;
      uploadedAt: string | null;
      hotelId: string | null;
      ownerStatus: 'active' | 'foreign' | 'unassigned';
    }>();
    let offset: any = undefined;

    do {
      const result: any = await this.qdrant.scroll(collection, {
        limit: 256,
        offset,
        with_payload: true,
        with_vector: false,
      });
      const points = result?.points ?? [];

      for (const point of points) {
        const payload = point.payload ?? {};
        const documentId = String(payload.document_id ?? '');
        if (!documentId) continue;
        const pointHotelId = this._payloadString(payload.hotel_id);
        const ownerStatus = scope === 'internal'
          ? this._internalOwnerStatus(payload, hotelId)
          : this._ownerStatus(pointHotelId, hotelId);

        const current = documents.get(documentId);
        const uploadedAt = typeof payload.uploaded_at === 'string' ? payload.uploaded_at : null;
        if (current) {
          current.chunks += 1;
          if (!current.uploadedAt && uploadedAt) current.uploadedAt = uploadedAt;
          if (current.ownerStatus !== 'active' && ownerStatus === 'active') {
            current.hotelId = pointHotelId;
            current.ownerStatus = ownerStatus;
          }
          continue;
        }

        documents.set(documentId, {
          documentId,
          filename: String(payload.filename ?? documentId),
          lang: String(payload.lang ?? 'all'),
          category: String(payload.category ?? 'general'),
          chunks: 1,
          uploadedAt,
          hotelId: pointHotelId,
          ownerStatus,
        });
      }

      offset = result?.next_page_offset;
    } while (offset);

    return [...documents.values()]
      .filter(doc => !hotelId || doc.ownerStatus !== 'foreign' || doc.hotelId === hotelId || this._looksLikeSeedHotelId(doc.hotelId))
      .sort((a, b) => {
      const left = a.uploadedAt ? Date.parse(a.uploadedAt) : 0;
      const right = b.uploadedAt ? Date.parse(b.uploadedAt) : 0;
      return right - left;
    });
  }

  async getDocument(documentId: string, scope: RagCollectionScope = 'guest'): Promise<{
    documentId: string;
    filename: string;
    lang: string;
    category: string;
    hotelId: string | null;
    hotelScope?: 'all' | 'specific';
    departmentScope?: 'all' | 'specific';
    department?: string | null;
    serviceKey?: string | null;
    uploadedAt: string | null;
    chunks: Array<{ index: number; content: string }>;
  } | null> {
    await this._ensureCollection(scope);
    const points = await this._scrollDocumentPoints(documentId, scope);
    if (points.length === 0) return null;

    const firstPayload = points[0].payload ?? {};
    return {
      documentId,
      filename: String(firstPayload.filename ?? documentId),
      lang: String(firstPayload.lang ?? 'all'),
      category: String(firstPayload.category ?? 'general'),
      hotelId: this._payloadString(firstPayload.hotel_id),
      hotelScope: firstPayload.hotel_scope === 'all' ? 'all' : 'specific',
      departmentScope: firstPayload.department_scope === 'specific' ? 'specific' : 'all',
      department: this._payloadString(firstPayload.department),
      serviceKey: this._payloadString(firstPayload.service_key),
      uploadedAt: typeof firstPayload.uploaded_at === 'string' ? firstPayload.uploaded_at : null,
      chunks: points
        .map((point: any) => ({
          index: Number(point.payload?.chunk_index ?? 0),
          content: String(point.payload?.content ?? ''),
        }))
        .sort((a, b) => a.index - b.index),
    };
  }

  async updateDocument(documentId: string, doc: {
    hotelId: string;
    lang: SupportedLang | 'all';
    category: string;
    filename: string;
    chunks: string[];
    metadata?: {
      hotelScope?: 'all' | 'specific';
      departmentScope?: 'all' | 'specific';
      department?: string;
      serviceKey?: string;
      tags?: string[];
    };
  }, scope: RagCollectionScope = 'guest'): Promise<number> {
    const existing = await this.getDocument(documentId, scope);
    await this.deleteDocument(documentId, undefined, scope);
    return this.ingestDocument({
      hotelId: doc.hotelId,
      lang: doc.lang,
      category: doc.category,
      documentId,
      filename: doc.filename,
      chunks: doc.chunks,
      uploadedAt: existing?.uploadedAt ?? new Date().toISOString(),
      scope,
      metadata: doc.metadata ?? {
        hotelScope: existing?.hotelScope,
        departmentScope: existing?.departmentScope,
        department: existing?.department ?? undefined,
        serviceKey: existing?.serviceKey ?? undefined,
      },
    });
  }

  async cloneDocument(documentId: string, targetHotelIds: string[], baseDocumentId?: string, scope: RagCollectionScope = 'guest'): Promise<Array<{
    hotelId: string;
    documentId: string;
    chunksIngested: number;
  }>> {
    const existing = await this.getDocument(documentId, scope);
    if (!existing) return [];

    const sourceChunks = existing.chunks
      .sort((a, b) => a.index - b.index)
      .map(chunk => chunk.content)
      .filter(Boolean);
    const sourceDocumentId = baseDocumentId ?? documentId;
    const results = [];

    for (const hotelId of targetHotelIds) {
      const targetDocumentId = `${sourceDocumentId}--${hotelId}`;
      const chunksIngested = await this.ingestDocument({
        hotelId,
        lang: existing.lang as SupportedLang | 'all',
        category: existing.category,
        documentId: targetDocumentId,
        filename: existing.filename,
        chunks: sourceChunks,
        uploadedAt: new Date().toISOString(),
        scope,
      });
      results.push({ hotelId, documentId: targetDocumentId, chunksIngested });
    }

    return results;
  }

  async deleteDocument(documentId: string, hotelId?: string, scope: RagCollectionScope = 'guest'): Promise<void> {
    await this.qdrant.delete(this._collection(scope), {
      filter: {
        must: [
          { key: 'document_id', match: { value: documentId } },
          ...(hotelId ? [{ key: 'hotel_id', match: { value: hotelId } }] : []),
        ],
      },
      wait: true,
    });
    this.logger.log(`Deleted chunks for doc=${documentId}`);
  }

  async healthCheck(): Promise<{ qdrant: boolean; ollama: boolean }> {
    const [qdrantOk, ollamaOk] = await Promise.all([
      this.qdrant.getCollections()
        .then(() => true).catch(() => false),
      axios.get(`${this.ollamaUrl}/api/tags`, { timeout: 3000 })
        .then(() => true).catch(() => false),
    ]);
    return { qdrant: qdrantOk, ollama: ollamaOk };
  }

  async qualityReport(options: {
    hotelId?: string;
    documentId?: string;
    validHotelIds?: string[];
    minChars?: number;
    maxChars?: number;
    scope?: RagCollectionScope;
  } = {}) {
    await this._ensureCollection(options.scope);
    const collection = this._collection(options.scope);
    const minChars = options.minChars ?? 40;
    const maxChars = options.maxChars ?? 2200;
    const validHotelIds = new Set((options.validHotelIds ?? []).filter(Boolean));
    const points: any[] = [];
    let offset: any = undefined;

    do {
      const must: any[] = [];
      if (options.hotelId && options.hotelId !== 'all') must.push({ key: 'hotel_id', match: { value: options.hotelId } });
      if (options.documentId) must.push({ key: 'document_id', match: { value: options.documentId } });
      const result: any = await this.qdrant.scroll(collection, {
        ...(must.length ? { filter: { must } } : {}),
        limit: 256,
        offset,
        with_payload: true,
        with_vector: false,
      });
      points.push(...(result?.points ?? []));
      offset = result?.next_page_offset;
    } while (offset);

    const issues: any[] = [];
    const documents = new Map<string, { documentId: string; filename: string; hotelId: string | null; chunks: number; issues: number; queryHint: string }>();
    const duplicates = new Map<string, any[]>();

    const addIssue = (issue: any) => {
      issues.push(issue);
      const doc = documents.get(issue.documentId);
      if (doc) doc.issues += 1;
    };

    for (const point of points) {
      const payload = point.payload ?? {};
      const content = String(payload.content ?? '');
      const documentId = String(payload.document_id ?? 'unknown-document');
      const filename = String(payload.filename ?? documentId);
      const hotelId = this._payloadString(payload.hotel_id);
      const chunkIndex = Number(payload.chunk_index ?? 0);
      const normalized = this._normalizeChunkForQuality(content);

      if (!documents.has(documentId)) {
        documents.set(documentId, { documentId, filename, hotelId, chunks: 0, issues: 0, queryHint: this._queryHintFromContent(content) });
      }
      documents.get(documentId)!.chunks += 1;

      if (hotelId && normalized.length >= minChars) {
        const duplicateKey = `${hotelId}::${normalized}`;
        const list = duplicates.get(duplicateKey) ?? [];
        list.push({ documentId, filename, hotelId, chunkIndex, content });
        duplicates.set(duplicateKey, list);
      }

      const base = { documentId, filename, hotelId, chunkIndex, length: content.length, preview: this._preview(content) };
      if (!hotelId) {
        addIssue({ ...base, type: 'missing_hotel_id', severity: 'danger', message: 'Chunk thiếu hotelId nên có thể lọt sai phạm vi khách sạn.' });
      } else if (validHotelIds.size > 0 && !validHotelIds.has(hotelId) && !this._looksLikeSeedHotelId(hotelId)) {
        addIssue({ ...base, type: 'foreign_hotel_id', severity: 'warning', message: `hotelId "${hotelId}" không nằm trong danh sách khách sạn hiện có.` });
      }
      if (content.trim().length < minChars) {
        addIssue({ ...base, type: 'too_short', severity: 'warning', message: `Chunk quá ngắn (< ${minChars} ký tự), dễ gây nhiễu khi search.` });
      }
      if (content.length > maxChars) {
        addIssue({ ...base, type: 'too_long', severity: 'warning', message: `Chunk quá dài (> ${maxChars} ký tự), nên tách nhỏ để RAG chính xác hơn.` });
      }
      if (this._looksLikeEncodingIssue(content)) {
        addIssue({ ...base, type: 'encoding', severity: 'danger', message: 'Nội dung có dấu hiệu lỗi encoding/mojibake.' });
      }
    }

    for (const group of duplicates.values()) {
      if (group.length <= 1) continue;
      for (const item of group) {
        addIssue({
          type: 'duplicate',
          severity: 'warning',
          documentId: item.documentId,
          filename: item.filename,
          hotelId: item.hotelId,
          chunkIndex: item.chunkIndex,
          length: item.content.length,
          message: `Chunk trùng nội dung với ${group.length - 1} chunk khác.`,
          preview: this._preview(item.content),
          duplicateCount: group.length,
        });
      }
    }

    const countByType = (type: string) => issues.filter(issue => issue.type === type).length;
    const totalChunks = points.length;
    const dangerWeight = issues.filter(issue => issue.severity === 'danger').length * 8;
    const warningWeight = issues.filter(issue => issue.severity === 'warning').length * 3;
    const score = totalChunks === 0 ? 100 : Math.max(0, Math.round(100 - ((dangerWeight + warningWeight) / Math.max(totalChunks, 1)) * 10));

    return {
      summary: {
        totalChunks,
        totalDocuments: documents.size,
        duplicateChunks: countByType('duplicate'),
        tooShortChunks: countByType('too_short'),
        tooLongChunks: countByType('too_long'),
        missingHotelIdChunks: countByType('missing_hotel_id'),
        foreignHotelIdChunks: countByType('foreign_hotel_id'),
        encodingIssueChunks: countByType('encoding'),
        score,
      },
      issues: issues
        .sort((a, b) => (a.severity === b.severity ? a.documentId.localeCompare(b.documentId) : a.severity === 'danger' ? -1 : 1))
        .slice(0, 300),
      documents: [...documents.values()].sort((a, b) => b.issues - a.issues || a.filename.localeCompare(b.filename)),
    };
  }

  // ─── Private helpers ─────────────────────────────────────────────────────────

  private async _embed(text: string): Promise<number[]> {
    const response = await axios.post(
      `${this.ollamaUrl}/api/embeddings`,
      { model: this.embedModel, prompt: text },
      { timeout: 30_000 },
    );
    return response.data.embedding as number[];
  }

  private async _scrollDocumentPoints(documentId: string, scope: RagCollectionScope = 'guest'): Promise<any[]> {
    const points: any[] = [];
    let offset: any = undefined;
    const collection = this._collection(scope);

    do {
      const result: any = await this.qdrant.scroll(collection, {
        filter: {
          must: [{ key: 'document_id', match: { value: documentId } }],
        },
        limit: 256,
        offset,
        with_payload: true,
        with_vector: false,
      });
      points.push(...(result?.points ?? []));
      offset = result?.next_page_offset;
    } while (offset);

    return points;
  }

  private _payloadString(value: any): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  private _ownerStatus(hotelId: string | null, selectedHotelId?: string): 'active' | 'foreign' | 'unassigned' {
    if (!selectedHotelId) return hotelId ? 'active' : 'unassigned';
    if (hotelId === selectedHotelId) return 'active';
    if (!hotelId || this._looksLikeSeedHotelId(hotelId)) return 'unassigned';
    return 'foreign';
  }

  private _internalOwnerStatus(payload: Record<string, any>, selectedHotelId?: string): 'active' | 'foreign' | 'unassigned' {
    if (!selectedHotelId || selectedHotelId === 'all') return 'active';
    if (payload.hotel_scope === 'all' || payload.hotel_id === 'all') return 'active';
    const hotelId = this._payloadString(payload.hotel_id);
    if (!hotelId) return 'unassigned';
    return hotelId === selectedHotelId ? 'active' : 'foreign';
  }

  private _matchesInternalScope(payload: Record<string, any>, hotelId: string, department?: string): boolean {
    const payloadHotelScope = String(payload.hotel_scope ?? '').trim();
    const payloadHotelId = this._payloadString(payload.hotel_id);
    const hotelMatches = !payloadHotelId
      || payloadHotelScope === 'all'
      || payloadHotelId === 'all'
      || payloadHotelId === hotelId;
    if (!hotelMatches) return false;

    const payloadDepartmentScope = String(payload.department_scope ?? '').trim();
    const payloadDepartment = this._payloadString(payload.department);
    if (!payloadDepartment || payloadDepartmentScope === 'all' || payloadDepartment === 'all') return true;
    if (!department || department === 'all') return false;
    return payloadDepartment === department;
  }

  private _looksLikeSeedHotelId(hotelId: string | null): boolean {
    if (!hotelId) return true;
    return /^(seed|demo|test|unknown|null|undefined)$/i.test(hotelId);
  }

  private _normalizeChunkForQuality(content: string): string {
    return content
      .toLowerCase()
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .trim();
  }

  private _looksLikeEncodingIssue(content: string): boolean {
    return /�|Ã.|Â.|â€|â€œ|â€|â€™|ðŸ|áº|á»|Ä‘|Æ°|Æ¡/.test(content);
  }

  private _preview(content: string): string {
    return content.replace(/\s+/g, ' ').trim().slice(0, 220);
  }

  private _queryHintFromContent(content: string): string {
    return content
      .replace(/\s+/g, ' ')
      .trim()
      .split(/[.!?。！？]/)[0]
      .slice(0, 120);
  }

  /**
   * Chuyển string bất kỳ thành UUID v5 (deterministic)
   * Qdrant chỉ chấp nhận UUID hoặc unsigned integer làm point ID
   */
  private _toUuid(seed: string): string {
    const hash = crypto.createHash('md5').update(seed).digest('hex');
    // Format thành UUID: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
    return [
      hash.slice(0, 8),
      hash.slice(8, 12),
      '4' + hash.slice(13, 16),   // version 4
      ((parseInt(hash[16], 16) & 0x3) | 0x8).toString(16) + hash.slice(17, 20),
      hash.slice(20, 32),
    ].join('-');
  }

  private _collection(scope: RagCollectionScope = 'guest'): string {
    return scope === 'internal' ? this.internalCollection : this.collection;
  }

  private async _ensureCollection(scope: RagCollectionScope = 'guest'): Promise<void> {
    const collection = this._collection(scope);
    try {
      await this.qdrant.getCollection(collection);
      this.logger.debug(`Collection "${collection}" already exists`);
    } catch {
      await this.qdrant.createCollection(collection, {
        vectors: {
          size:     1024,   // bge-m3: 1024 | nomic-embed-text: 768
          distance: 'Cosine',
        },
      });
      this.logger.log(`Created Qdrant collection: ${collection}`);
    }
  }
}
