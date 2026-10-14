import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { IdentityJwtPayload, PLATFORM_ADMIN_PERMISSIONS } from '../identity/identity.types';

export type JwtPayload = IdentityJwtPayload;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(private readonly config: ConfigService) {
    super({
      jwtFromRequest:   ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey:      config.get<string>('auth.jwtSecret'),
    });
  }

  async validate(payload: JwtPayload) {
    if (payload.role === 'admin' || payload.type === 'env_admin') {
      return {
        type: 'env_admin',
        sub: payload.sub,
        username: payload.username,
        displayName: payload.displayName,
        role: 'admin',
        permissions: [...PLATFORM_ADMIN_PERMISSIONS],
        hotelIds: ['*'],
        departments: {},
      };
    }

    if (payload.type !== 'user') throw new UnauthorizedException();
    return {
      type: 'user',
      sub: payload.sub,
      userId: payload.sub,
      username: payload.username,
      displayName: payload.displayName,
      email: payload.email,
      role: payload.role,
      permissions: payload.permissions ?? [],
      hotelIds: payload.hotelIds ?? [],
      departments: payload.departments ?? {},
      tokenVersion: payload.tokenVersion,
    };
  }
}
