import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import axios from 'axios';
import * as crypto from 'crypto';
import { Webhook, WebhookEvent } from './entities/webhook.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';

// Retry schedule: 1m, 5m, 30m, 2h, 6h → max 5 attempts
const RETRY_DELAYS_MS = [60_000, 300_000, 1_800_000, 7_200_000, 21_600_000];

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    @InjectRepository(Webhook)         private readonly webhookRepo:  Repository<Webhook>,
    @InjectRepository(WebhookDelivery) private readonly deliveryRepo: Repository<WebhookDelivery>,
  ) {}

  // ─── CRUD ─────────────────────────────────────────────────────────────────────

  async create(hotelId: string, url: string, events: WebhookEvent[]): Promise<Webhook> {
    const secret = crypto.randomBytes(32).toString('hex');
    const webhook = this.webhookRepo.create({ hotelId, url, secret, events });
    return this.webhookRepo.save(webhook);
  }

  async list(hotelId: string): Promise<Webhook[]> {
    return this.webhookRepo.find({ where: { hotelId }, order: { createdAt: 'DESC' } });
  }

  async findActive(id: string, hotelId: string): Promise<Webhook | null> {
    return this.webhookRepo.findOne({ where: { id, hotelId, isActive: true } });
  }

  async delete(id: string, hotelId: string): Promise<void> {
    await this.webhookRepo.delete({ id, hotelId });
  }

  async rotateSecret(id: string): Promise<{ secret: string }> {
    const secret = crypto.randomBytes(32).toString('hex');
    await this.webhookRepo.update(id, { secret });
    return { secret };
  }

  // ─── Dispatch ─────────────────────────────────────────────────────────────────

  async dispatch(hotelId: string, event: WebhookEvent, data: Record<string, any>): Promise<void> {
    const webhooks = await this.webhookRepo.find({
      where: { hotelId, isActive: true },
    });

    const relevant = webhooks.filter(w => w.events.includes(event));
    if (relevant.length === 0) return;

    for (const webhook of relevant) {
      const payload = {
        id:        crypto.randomUUID(),
        event,
        hotelId,
        timestamp: new Date().toISOString(),
        data,
      };

      // Tạo delivery record
      const delivery = this.deliveryRepo.create({
        webhookId: webhook.id,
        event,
        payload,
        attempt: 1,
      });
      const saved = await this.deliveryRepo.save(delivery);

      // Fire async — không block main flow
      this._send(webhook, saved).catch(() => {});
    }
  }

  // ─── Retry cron — mỗi phút check pending retries ─────────────────────────────

  @Cron(CronExpression.EVERY_MINUTE)
  async processRetries(): Promise<void> {
    const pending = await this.deliveryRepo.find({
      where: {
        success:     false,
        nextRetryAt: LessThanOrEqual(new Date()),
      },
      relations: { webhook: true },
      take: 50,
    });

    for (const delivery of pending) {
      if (delivery.webhook?.isActive) {
        await this._send(delivery.webhook, delivery);
      }
    }
  }

  // ─── Private send ─────────────────────────────────────────────────────────────

  private async _send(webhook: Webhook, delivery: WebhookDelivery): Promise<void> {
    const start   = Date.now();
    const body    = JSON.stringify(delivery.payload);
    const sig     = this._sign(body, webhook.secret);

    try {
      const res = await axios.post(webhook.url, body, {
        timeout: 10_000,
        headers: {
          'Content-Type':           'application/json',
          'X-VBot-Event':           delivery.event,
          'X-VBot-Delivery':        delivery.id,
          'X-VBot-Signature-256':   `sha256=${sig}`,
          'X-VBot-Timestamp':       delivery.payload.timestamp,
        },
      });

      // Success
      await this.deliveryRepo.update(delivery.id, {
        success:      true,
        statusCode:   res.status,
        responseBody: JSON.stringify(res.data).slice(0, 500),
        durationMs:   Date.now() - start,
        nextRetryAt:  null,
      });

      await this.webhookRepo.update(webhook.id, {
        failureCount:    0,
        lastTriggeredAt: new Date(),
      });

      this.logger.debug(`Webhook delivered: ${webhook.url} [${res.status}] attempt=${delivery.attempt}`);

    } catch (err) {
      const statusCode = err.response?.status;
      const attempt    = delivery.attempt;
      const nextDelay  = RETRY_DELAYS_MS[attempt - 1];   // 0-indexed
      const nextRetry  = nextDelay
        ? new Date(Date.now() + nextDelay)
        : null;   // null = no more retries

      await this.deliveryRepo.update(delivery.id, {
        success:      false,
        statusCode,
        responseBody: (err.response?.data ? JSON.stringify(err.response.data) : err.message).slice(0, 500),
        durationMs:   Date.now() - start,
        attempt:      attempt + 1,
        nextRetryAt:  nextRetry,
      });

      await this.webhookRepo.update(webhook.id, {
        failureCount: () => 'failure_count + 1',
        lastErrorAt:  new Date(),
        lastError:    err.message.slice(0, 200),
      });

      this.logger.warn(
        `Webhook failed: ${webhook.url} attempt=${attempt} ` +
        `${nextRetry ? `retry at ${nextRetry.toISOString()}` : 'no more retries'}`,
      );
    }
  }

  // HMAC-SHA256 signature — client verify bằng cách:
  // computed = HMAC-SHA256(secret, body)
  // compare computed === X-VBot-Signature-256 header (bỏ "sha256=" prefix)
  private _sign(body: string, secret: string): string {
    return crypto.createHmac('sha256', secret).update(body).digest('hex');
  }

  // ─── Delivery history ─────────────────────────────────────────────────────────

  async getDeliveries(webhookId: string, limit = 20) {
    return this.deliveryRepo.find({
      where:  { webhookId },
      order:  { createdAt: 'DESC' },
      take:   limit,
      select: { id: true, event: true, success: true, statusCode: true, durationMs: true, attempt: true, createdAt: true },
    });
  }
}
