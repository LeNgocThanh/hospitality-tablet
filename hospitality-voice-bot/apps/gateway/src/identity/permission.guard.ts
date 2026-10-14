import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const REQUIRED_PERMISSIONS = 'requiredPermissions';
export const RequirePermissions = (...permissions: string[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]) ?? [];

    const request = context.switchToHttp().getRequest<any>();
    const user = request.user;
    this.assertHotelScope(request, user);
    if (!required.length) return true;

    const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
    if (permissions.includes('platform:manage')) return true;

    const missing = required.find(permission => !permissions.includes(permission));
    if (missing) throw new ForbiddenException(`Missing permission: ${missing}`);
    return true;
  }

  private assertHotelScope(request: any, user: any) {
    if (!user) return;
    if (user.type === 'env_admin' || user.role === 'admin') return;
    const permissions = Array.isArray(user.permissions) ? user.permissions : [];
    if (permissions.includes('platform:manage')) return;

    const hotelIds = this.extractHotelIds(request);
    if (!hotelIds.length) return;
    const allowed = new Set(user.hotelIds ?? []);
    const blocked = hotelIds.find(hotelId => hotelId && !allowed.has(hotelId));
    if (blocked) throw new ForbiddenException('Hotel is outside actor scope');
  }

  private extractHotelIds(request: any): string[] {
    const values = [
      request.params?.slug,
      request.params?.hotelSlug,
      request.query?.hotelSlug,
      request.query?.hotelId,
      request.body?.hotelSlug,
      request.body?.hotelId,
      request.body?.targetSlug,
      ...(Array.isArray(request.body?.hotelIds) ? request.body.hotelIds : []),
      ...(Array.isArray(request.body?.targetHotelIds) ? request.body.targetHotelIds : []),
    ];
    return Array.from(new Set(values.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim())));
  }
}
