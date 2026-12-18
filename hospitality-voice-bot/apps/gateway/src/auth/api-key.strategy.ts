import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-custom';
import { JwtService } from '@nestjs/jwt';
import { HotelService } from '@app/hotel';

export interface ApiKeyPayload {
  hotelId: string;
  key: string;
  keyId: string;
  keyLabel: string;
  keyType: string;
  scopes: string[];
  department?: string;
  context?: Record<string, any>;
  /** Chỉ có khi xác thực bằng mini-app token: app được cấp token. */
  miniAppKey?: string;
  /** Chỉ có khi xác thực bằng mini-app token: phiên chat của tablet lúc cấp token (đã ký). */
  sessionId?: string;
}

type MiniAppSessionPayload = {
  typ?: string;
  appKey?: string;
  hotelId?: string;
  apiKeyId?: string;
  apiKeyLabel?: string;
  apiKeyType?: string;
  sessionId?: string;
  scopes?: string[];
  context?: Record<string, any>;
};

@Injectable()
export class ApiKeyStrategy extends PassportStrategy(Strategy, 'api-key') {
  constructor(private readonly hotels: HotelService, private readonly jwt: JwtService) {
    super();
  }

  async validate(req: Request): Promise<ApiKeyPayload> {
    const apiKey = (req.headers as any)['x-api-key'];
    if (!apiKey) return this.validateMiniAppToken(req);
    const result = await this.hotels.validateApiKey(apiKey);
    if (!result) throw new UnauthorizedException('Invalid API key');
    return {
      hotelId: result.hotelId,
      key: apiKey,
      keyId: result.keyId,
      keyLabel: result.label,
      keyType: result.type,
      scopes: result.scopes ?? [],
      department: result.department,
      context: result.context ?? {},
    };
  }

  private validateMiniAppToken(req: Request): ApiKeyPayload {
    const authHeader = `${(req.headers as any).authorization ?? ''}`;
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) throw new UnauthorizedException('Missing X-API-Key header');
    let payload: MiniAppSessionPayload;
    try {
      payload = this.jwt.verify<MiniAppSessionPayload>(token);
    } catch {
      throw new UnauthorizedException('Invalid mini app token');
    }
    if (payload.typ !== 'mini_app_session' || !payload.hotelId || !payload.apiKeyId) {
      throw new UnauthorizedException('Invalid mini app token');
    }
    return {
      hotelId: payload.hotelId,
      key: `miniapp:${payload.appKey ?? 'unknown'}`,
      keyId: payload.apiKeyId,
      keyLabel: payload.apiKeyLabel ?? payload.appKey ?? 'mini-app',
      keyType: payload.apiKeyType ?? 'mini_app_session',
      scopes: payload.scopes ?? [],
      context: payload.context ?? {},
      miniAppKey: payload.appKey,
      sessionId: payload.sessionId,
    };
  }
}
