import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { LlmMessage } from '../types/ai.types';

const SESSION_TTL_SEC = 60 * 30;  // 30 phút không hoạt động → xóa
const MAX_HISTORY     = 10;        // tối đa 5 turns (10 messages)
const KEY_PREFIX      = 'vbot:session:';
const SUMMARY_PREFIX   = 'vbot:summary:';
const TAGS_PREFIX      = 'vbot:tags:';

@Injectable()
export class SessionService implements OnModuleInit {
  private readonly logger = new Logger(SessionService.name);
  private redis: Redis | null = null;

  // Fallback in-memory khi Redis không có
  private readonly memStore = new Map<string, { messages: LlmMessage[]; updatedAt: number }>();

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.config.get<string>('session.redisUrl');
    if (!redisUrl) {
      this.logger.warn('REDIS_URL not set — using in-memory session (not suitable for production)');
      return;
    }

    try {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 2,
        connectTimeout:       3000,
        lazyConnect:          true,
      });
      await this.redis.connect();
      this.logger.log(`Redis session connected: ${redisUrl}`);
    } catch (err) {
      this.logger.warn(`Redis connection failed (${err.message}) — falling back to in-memory`);
      this.redis = null;
    }
  }

  // ─── Public API ──────────────────────────────────────────────────────────────

  async getHistory(sessionId: string): Promise<LlmMessage[]> {
    if (this.redis) {
      const raw = await this.redis.get(this._key(sessionId));
      return raw ? JSON.parse(raw) : [];
    }
    return this.memStore.get(sessionId)?.messages ?? [];
  }

  async getSummary(sessionId: string): Promise<string> {
    if (this.redis) {
      return (await this.redis.get(this._summaryKey(sessionId))) ?? '';
    }
    return this.memStore.get(this._summaryKey(sessionId))?.messages?.[0]?.content ?? '';
  }

  async setSummary(sessionId: string, summary: string): Promise<void> {
    const value = summary.trim();
    if (this.redis) {
      if (value) {
        await this.redis.set(this._summaryKey(sessionId), value, 'EX', SESSION_TTL_SEC);
      } else {
        await this.redis.del(this._summaryKey(sessionId));
      }
      return;
    }

    if (!value) {
      this.memStore.delete(this._summaryKey(sessionId));
      return;
    }
    this.memStore.set(this._summaryKey(sessionId), { messages: [{ role: 'system', content: value }], updatedAt: Date.now() });
    this._cleanupMemStore();
  }

  async appendHistory(sessionId: string, user: string, assistant: string): Promise<void> {
    const history = await this.getHistory(sessionId);

    history.push(
      { role: 'user',      content: user },
      { role: 'assistant', content: assistant },
    );

    // Giữ tối đa MAX_HISTORY messages
    const trimmed = history.length > MAX_HISTORY
      ? history.slice(history.length - MAX_HISTORY)
      : history;

    if (this.redis) {
      await this.redis.set(this._key(sessionId), JSON.stringify(trimmed), 'EX', SESSION_TTL_SEC);
    } else {
    this.memStore.set(sessionId, { messages: trimmed, updatedAt: Date.now() });
      this._cleanupMemStore();
    }
  }

  async getTags(sessionId: string): Promise<string[]> {
    if (this.redis) {
      const raw = await this.redis.get(this._tagsKey(sessionId));
      if (!raw) return [];
      try {
        return JSON.parse(raw) as string[];
      } catch {
        return [];
      }
    }
    return this.memStore.get(this._tagsKey(sessionId))?.messages?.map(m => m.content) ?? [];
  }

  async setTags(sessionId: string, tags: string[]): Promise<void> {
    const normalized = [...new Set(tags.map(tag => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
    if (this.redis) {
      if (normalized.length > 0) {
        await this.redis.set(this._tagsKey(sessionId), JSON.stringify(normalized), 'EX', SESSION_TTL_SEC);
      } else {
        await this.redis.del(this._tagsKey(sessionId));
      }
      return;
    }

    if (normalized.length === 0) {
      this.memStore.delete(this._tagsKey(sessionId));
      return;
    }
    this.memStore.set(this._tagsKey(sessionId), { messages: normalized.map(tag => ({ role: 'system', content: tag })), updatedAt: Date.now() });
    this._cleanupMemStore();
  }

  async clearSession(sessionId: string): Promise<void> {
    if (this.redis) {
      await this.redis.del(this._key(sessionId));
      await this.redis.del(this._summaryKey(sessionId));
      await this.redis.del(this._tagsKey(sessionId));
    } else {
      this.memStore.delete(sessionId);
      this.memStore.delete(this._summaryKey(sessionId));
      this.memStore.delete(this._tagsKey(sessionId));
    }
    this.logger.debug(`Session cleared: ${sessionId}`);
  }

  async getSessionMeta(sessionId: string): Promise<{ exists: boolean; ttl?: number; turns: number }> {
    const history = await this.getHistory(sessionId);
    const turns   = Math.floor(history.length / 2);

    if (this.redis) {
      const ttl = await this.redis.ttl(this._key(sessionId));
      return { exists: ttl > 0, ttl, turns };
    }

    const mem = this.memStore.get(sessionId);
    return { exists: !!mem, turns };
  }

  get isUsingRedis(): boolean {
    return this.redis !== null;
  }

  // ─── Private ─────────────────────────────────────────────────────────────────

  private _key(sessionId: string): string {
    return `${KEY_PREFIX}${sessionId}`;
  }

  private _summaryKey(sessionId: string): string {
    return `${SUMMARY_PREFIX}${sessionId}`;
  }

  private _tagsKey(sessionId: string): string {
    return `${TAGS_PREFIX}${sessionId}`;
  }

  // Dọn dẹp in-memory store — xóa session quá 30 phút
  private _cleanupMemStore(): void {
    if (this.memStore.size < 100) return;  // chỉ cleanup khi > 100 sessions
    const cutoff = Date.now() - SESSION_TTL_SEC * 1000;
    for (const [key, val] of this.memStore.entries()) {
      if (val.updatedAt < cutoff) this.memStore.delete(key);
    }
  }
}
