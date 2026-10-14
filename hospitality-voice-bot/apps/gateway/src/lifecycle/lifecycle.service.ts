import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { AnalyticsService } from '@app/analytics';
import { SessionService } from '@app/shared';

@Injectable()
export class LifecycleService {
  private readonly logger = new Logger(LifecycleService.name);
  private readonly timeoutMs = Number(process.env.VOICE_BOT_IDLE_TIMEOUT_MS ?? 10 * 60 * 1000);

  constructor(
    private readonly analytics: AnalyticsService,
    private readonly session: SessionService,
  ) {}

  @Interval(60_000)
  async sweep() {
    const result = await this.analytics.closeExpiredSessions(this.timeoutMs).catch(() => ({ closed: 0, sessionIds: [] as string[] }));
    await Promise.all((result.sessionIds ?? []).map(sessionId => this.session.clearSession(sessionId).catch(() => {})));
    if (result.closed > 0) {
      this.logger.log(`Closed ${result.closed} expired sessions`);
    }
  }
}
