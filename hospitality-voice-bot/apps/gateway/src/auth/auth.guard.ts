import { Injectable, ExecutionContext } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';

// ─── Decorator để mark route là public ───────────────────────────────────────

import { SetMetadata } from '@nestjs/common';
export const IS_PUBLIC = 'isPublic';
export const Public    = () => SetMetadata(IS_PUBLIC, true);

// ─── API Key Guard (tablet) ───────────────────────────────────────────────────

@Injectable()
export class ApiKeyGuard extends AuthGuard('api-key') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<any>();
    const path = request?.path ?? request?.url ?? '';
    if (path.startsWith('/v1/admin') || path.startsWith('/v1/platform') || path.startsWith('/v1/rag') || path.startsWith('/v1/internal-rag') || path.startsWith('/v1/auth') || path.startsWith('/v1/staff/me') || path.startsWith('/v1/notifications')) return true;

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }
}

// ─── JWT Guard (admin) ────────────────────────────────────────────────────────

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }
}
