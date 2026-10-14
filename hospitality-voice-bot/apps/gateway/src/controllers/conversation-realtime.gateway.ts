import { MessageEvent } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WsException,
} from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { ConversationRealtimeService } from '@app/analytics';
import { HotelService } from '@app/hotel';
import { Public } from '../auth/auth.guard';
import { PLATFORM_ADMIN_PERMISSIONS } from '../identity/identity.types';

type RealtimeActor =
  | { type: 'api_key'; hotelId: string }
  | { type: 'user'; hotelIds: string[]; permissions: string[] };

type RealtimeSocket = Socket & {
  data: {
    unsubscribe?: () => void;
    actor?: RealtimeActor;
  };
};

@Public()
@WebSocketGateway({
  namespace: '/conversation-realtime',
  cors: { origin: true, credentials: true },
})
export class ConversationRealtimeGateway implements OnGatewayDisconnect {
  constructor(
    private readonly realtime: ConversationRealtimeService,
    private readonly hotels: HotelService,
    private readonly jwt: JwtService,
  ) {}

  handleDisconnect(client: RealtimeSocket) {
    client.data.unsubscribe?.();
  }

  @SubscribeMessage('conversation.subscribe')
  async subscribe(@ConnectedSocket() client: RealtimeSocket, @MessageBody() body: any) {
    const hotelId = `${body?.hotelId ?? ''}`.trim();
    const sessionId = `${body?.sessionId ?? ''}`.trim() || undefined;
    if (!hotelId) throw new WsException('hotelId is required');

    const actor = client.data.actor ?? await this.authenticate(client);
    if (!this.canAccessHotel(actor, hotelId)) throw new WsException('Forbidden');
    client.data.actor = actor;
    client.data.unsubscribe?.();
    client.data.unsubscribe = this.realtime.subscribe(hotelId, sessionId, (event: MessageEvent) => {
      client.emit('conversation.event', event);
    });
    return { ok: true, hotelId, sessionId: sessionId ?? null };
  }

  @SubscribeMessage('conversation.unsubscribe')
  unsubscribe(@ConnectedSocket() client: RealtimeSocket) {
    client.data.unsubscribe?.();
    client.data.unsubscribe = undefined;
    return { ok: true };
  }

  private async authenticate(client: RealtimeSocket): Promise<RealtimeActor> {
    const apiKey = this.pickAuthValue(client, 'apiKey') || this.pickHeader(client, 'x-api-key');
    if (apiKey) {
      const result = await this.hotels.validateApiKey(apiKey);
      if (!result) throw new WsException('Invalid API key');
      return { type: 'api_key', hotelId: result.hotelId };
    }

    const bearer = this.pickAuthValue(client, 'token') || this.pickBearerToken(client);
    if (!bearer) throw new WsException('Unauthorized');
    try {
      const payload: any = this.jwt.verify(bearer);
      if (payload.role === 'admin' || payload.type === 'env_admin') {
        return { type: 'user', hotelIds: ['*'], permissions: [...PLATFORM_ADMIN_PERMISSIONS] };
      }
      return {
        type: 'user',
        hotelIds: Array.isArray(payload.hotelIds) ? payload.hotelIds : [],
        permissions: Array.isArray(payload.permissions) ? payload.permissions : [],
      };
    } catch {
      throw new WsException('Invalid token');
    }
  }

  private canAccessHotel(actor: RealtimeActor, hotelId: string): boolean {
    if (actor.type === 'api_key') return actor.hotelId === hotelId;
    const canAssist = actor.permissions.includes('conversation:assist') || actor.permissions.includes('platform:manage');
    if (!canAssist) return false;
    return actor.hotelIds.includes('*') || actor.hotelIds.includes(hotelId);
  }

  private pickAuthValue(client: RealtimeSocket, key: string): string {
    const authValue = client.handshake.auth?.[key];
    const queryValue = client.handshake.query?.[key];
    return `${authValue ?? queryValue ?? ''}`.trim();
  }

  private pickHeader(client: RealtimeSocket, key: string): string {
    const value = client.handshake.headers?.[key];
    return Array.isArray(value) ? `${value[0] ?? ''}`.trim() : `${value ?? ''}`.trim();
  }

  private pickBearerToken(client: RealtimeSocket): string {
    const authHeader = this.pickHeader(client, 'authorization');
    return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  }
}
