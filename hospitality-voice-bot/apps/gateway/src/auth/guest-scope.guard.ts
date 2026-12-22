import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC } from './auth.guard';

export const GUEST_SCOPES = 'guestScopes';

/**
 * Scope API key / mini-app token phải có để gọi route khách (cần có tất cả).
 * Ví dụ `@GuestScope('miniapp:laundry:create')`.
 */
export const GuestScope = (...scopes: string[]) => SetMetadata(GUEST_SCOPES, scopes);

/** Scope cũ trước khi đổi tên sang `miniapp:<app>:*`. Key cũ lưu scope dạng này vẫn dùng được. */
export const LEGACY_GUEST_SCOPE_ALIASES: Record<string, string> = {
  'order:create': 'miniapp:food_order:create',
  'order:read': 'miniapp:food_order:read',
};

export function normalizeGuestScopes(scopes: unknown): Set<string> {
  const list = Array.isArray(scopes) ? scopes.filter((scope): scope is string => typeof scope === 'string') : [];
  return new Set(list.map(scope => LEGACY_GUEST_SCOPE_ALIASES[scope] ?? scope));
}

/**
 * Kiểm scope cho route mini-app phía khách (gắn ở controller bằng `@UseGuards(GuestScopeGuard)`).
 *
 * - Chạy sau `ApiKeyGuard` (guard toàn cục), nên `req.user` là API key hoặc mini-app token đã xác thực.
 * - Route trong controller có guard này mà quên khai `@GuestScope` thì bị chặn (fail closed).
 * - Mini-app token chỉ mang scope của đúng app được cấp, token QR bàn chỉ mang scope food-order,
 *   nên chúng không gọi được route của mini-app khác.
 */
@Injectable()
export class GuestScopeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const required = this.reflector.getAllAndOverride<string[] | undefined>(GUEST_SCOPES, targets);
    if (!required) throw new ForbiddenException('GUEST_SCOPE_NOT_DECLARED');
    const request = context.switchToHttp().getRequest<any>();
    const granted = normalizeGuestScopes(request?.user?.scopes);
    const missing = required.find(scope => !granted.has(scope));
    if (missing) throw new ForbiddenException(`API key missing scope: ${missing}`);
    return true;
  }
}
