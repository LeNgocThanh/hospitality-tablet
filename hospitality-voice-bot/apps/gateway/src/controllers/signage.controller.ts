import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Request } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { AnalyticsService } from '@app/analytics';
import { HotelService } from '@app/hotel';
import { SignageService } from '@app/signage';

@ApiTags('Hotel Signage')
@ApiSecurity('api-key')
@Controller('v1/hotel/signage')
export class SignageController {
  constructor(
    private readonly signage: SignageService,
    private readonly hotels: HotelService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách signage đang hoạt động theo API key tablet' })
  async listActive(@Request() req: any) {
    const hotel = await this.hotels.findBySlug(req.user.hotelId);
    return {
      settings: {
        idleTimeoutSeconds: Number(hotel.settings?.signage?.idleTimeoutSeconds ?? 60),
      },
      items: await this.signage.listActive(req.user.hotelId, new Date(), {
        apiKeyId: req.user?.keyId,
        roomNumber: req.user?.context?.roomNumber,
      }),
    };
  }

  @Post(':id/events')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log sự kiện signage từ tablet' })
  async logEvent(
    @Param('id') id: string,
    @Body() body: { event?: string; sessionId?: string; lang?: string },
    @Request() req: any,
  ) {
    const event = ['signage_shown', 'signage_dismissed', 'signage_cta_clicked'].includes(String(body.event))
      ? String(body.event)
      : 'signage_shown';
    if (body.sessionId) {
      const content = await this.signage.get(req.user.hotelId, id);
      await this.analytics.logConversationEvent({
        hotelId: req.user.hotelId,
        sessionId: body.sessionId,
        lang: body.lang ?? 'vi',
        botText: event,
        meta: {
          eventType: event,
          signageContentId: id,
          sourceApiKeyId: req.user?.keyId,
          sourceApiKeyLabel: req.user?.keyLabel,
          roomNumber: req.user?.context?.roomNumber,
          scopeType: content?.metadata?.signageScope?.type ?? 'all',
          ctaType: content?.cta?.type,
          ctaTarget: content?.cta?.appKey || content?.cta?.serviceKey || content?.cta?.url,
          dismissReason: (body as any).dismissReason,
          visibleDurationMs: Number((body as any).visibleDurationMs ?? 0),
        },
        senderType: 'system',
      });
    }
    return { success: true };
  }
}
