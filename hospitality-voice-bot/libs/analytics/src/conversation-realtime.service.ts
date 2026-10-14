import { Injectable, Logger, MessageEvent, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { Observable } from 'rxjs';
import { Conversation } from './entities/conversation.entity';

@Injectable()
export class ConversationRealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConversationRealtimeService.name);
  private readonly channel = 'conversation_realtime';
  private readonly subscribers = new Map<string, Set<(event: MessageEvent) => void>>();
  private publisher?: Redis;
  private subscriber?: Redis;
  private redisReady = false;

  constructor(@Optional() private readonly config?: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.config?.get<string>('REDIS_URL');
    const backplane = this.config?.get<string>('CONVERSATION_REALTIME_BACKPLANE');
    if (!redisUrl || backplane === 'memory') return;

    this.publisher = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    this.subscriber = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });

    this.publisher.on('error', error => this.logger.warn(`Redis realtime publisher error: ${error.message}`));
    this.subscriber.on('error', error => this.logger.warn(`Redis realtime subscriber error: ${error.message}`));
    this.subscriber.on('message', (_channel, raw) => this.handleRedisMessage(raw));

    try {
      await Promise.all([this.publisher.connect(), this.subscriber.connect()]);
      await this.subscriber.subscribe(this.channel);
      this.redisReady = true;
      this.logger.log('Conversation realtime backplane: redis');
    } catch (error: any) {
      this.redisReady = false;
      this.logger.warn(`Conversation realtime fallback to memory: ${error.message}`);
      await this.closeRedis();
    }
  }

  async onModuleDestroy() {
    await this.closeRedis();
  }

  stream(hotelId: string, sessionId?: string) {
    return new Observable<MessageEvent>(subscriber => {
      const emit = (event: MessageEvent) => subscriber.next(event);
      const unsubscribe = this.subscribe(hotelId, sessionId, emit);
      const heartbeat = setInterval(() => {
        emit({ type: 'heartbeat', data: { ts: new Date().toISOString() } });
      }, 25_000);
      return () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
    });
  }

  subscribe(hotelId: string, sessionId: string | undefined, listener: (event: MessageEvent) => void): () => void {
    const key = this.key(hotelId, sessionId);
    const bucket = this.subscribers.get(key) ?? new Set<(event: MessageEvent) => void>();
    bucket.add(listener);
    this.subscribers.set(key, bucket);
    listener({ type: 'connected', data: { hotelId, sessionId: sessionId ?? null, ts: new Date().toISOString() } });
    return () => {
      bucket.delete(listener);
      if (bucket.size === 0) this.subscribers.delete(key);
    };
  }

  emitConversation(row: Conversation) {
    const keys = [this.key(row.hotelId), this.key(row.hotelId, row.sessionId)];
    const event: MessageEvent = {
      type: 'conversation',
      data: {
        id: row.id,
        hotelId: row.hotelId,
        sessionId: row.sessionId,
        lang: row.lang,
        userText: row.userText,
        botText: row.botText,
        meta: row.meta ?? {},
        llmProvider: row.llmProvider,
        createdAt: row.createdAt,
      },
    };
    if (this.redisReady && this.publisher) {
      this.publisher.publish(this.channel, JSON.stringify({ keys, event })).catch(() => {
        keys.forEach(key => this.emitLocal(key, event));
      });
      return;
    }
    keys.forEach(key => this.emitLocal(key, event));
  }

  private handleRedisMessage(raw: string) {
    try {
      const payload = JSON.parse(raw) as { keys?: string[]; event?: MessageEvent };
      if (!payload.event || !Array.isArray(payload.keys)) return;
      payload.keys.forEach(key => this.emitLocal(key, payload.event!));
    } catch (error: any) {
      this.logger.warn(`Invalid conversation realtime payload: ${error.message}`);
    }
  }

  private emitLocal(key: string, event: MessageEvent) {
    const bucket = this.subscribers.get(key);
    if (!bucket) return;
    bucket.forEach(listener => listener(event));
  }

  private async closeRedis() {
    const publisher = this.publisher;
    const subscriber = this.subscriber;
    this.publisher = undefined;
    this.subscriber = undefined;
    this.redisReady = false;
    await Promise.all([
      publisher?.quit().catch(() => publisher.disconnect()),
      subscriber?.quit().catch(() => subscriber.disconnect()),
    ]);
  }

  private key(hotelId: string, sessionId?: string) {
    return sessionId ? `${hotelId}:${sessionId}` : `${hotelId}:*`;
  }
}
