import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC } from './auth.guard';
import { GUEST_SCOPES, GuestScopeGuard, normalizeGuestScopes } from './guest-scope.guard';
import { RestaurantController } from '../controllers/restaurant.controller';
import { LaundryController } from '../controllers/laundry.controller';
import { TransportController } from '../controllers/transport.controller';
import { MaintenanceController } from '../controllers/maintenance.controller';
import { LostFoundController } from '../controllers/lost-found.controller';

const TABLE_QR_SCOPES = ['miniapp:food_order:create', 'miniapp:food_order:read'];

function contextFor(controller: any, handlerName: string, user: any) {
  return {
    getHandler: () => controller.prototype[handlerName],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as any;
}

describe('GuestScopeGuard', () => {
  const guard = new GuestScopeGuard(new Reflector());

  it('token QR bàn (chỉ scope food-order) không gọi được route giặt là', () => {
    const user = { keyType: 'table_qr', scopes: TABLE_QR_SCOPES };
    expect(() => guard.canActivate(contextFor(LaundryController, 'createOrder', user))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contextFor(LaundryController, 'getCatalog', user))).toThrow(ForbiddenException);
    expect(guard.canActivate(contextFor(RestaurantController, 'createOrder', user))).toBe(true);
  });

  it('mini-app token laundry chỉ dùng cho laundry', () => {
    const user = { miniAppKey: 'laundry', scopes: ['miniapp:laundry:create', 'miniapp:laundry:read'] };
    expect(guard.canActivate(contextFor(LaundryController, 'createOrder', user))).toBe(true);
    expect(() => guard.canActivate(contextFor(TransportController, 'createRequest', user))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contextFor(RestaurantController, 'createOrder', user))).toThrow(ForbiddenException);
  });

  it('key chỉ có quyền đọc thì không tạo được order', () => {
    const user = { scopes: ['miniapp:laundry:read'] };
    expect(guard.canActivate(contextFor(LaundryController, 'getOrder', user))).toBe(true);
    expect(() => guard.canActivate(contextFor(LaundryController, 'createOrder', user))).toThrow('API key missing scope: miniapp:laundry:create');
  });

  it('scope cũ order:* vẫn được nhận cho food-order', () => {
    expect(normalizeGuestScopes(['order:create', 'order:read'])).toEqual(new Set(TABLE_QR_SCOPES));
    expect(guard.canActivate(contextFor(RestaurantController, 'createOrder', { scopes: ['order:create'] }))).toBe(true);
  });

  it('route @Public (đổi QR bàn lấy token) không cần scope', () => {
    expect(guard.canActivate(contextFor(RestaurantController, 'openTableQr', undefined))).toBe(true);
  });

  it('route chưa khai scope bị chặn (fail closed)', () => {
    class Unmarked { handler() { return null; } }
    expect(() => guard.canActivate(contextFor(Unmarked, 'handler', { scopes: TABLE_QR_SCOPES }))).toThrow('GUEST_SCOPE_NOT_DECLARED');
  });

  it.each([
    ['food_order', RestaurantController],
    ['laundry', LaundryController],
    ['transport', TransportController],
    ['maintenance', MaintenanceController],
    ['lost_found', LostFoundController],
  ])('mọi route khách của %s đều khai scope đúng app', (appKey, controller: any) => {
    const reflector = new Reflector();
    const routes = Object.getOwnPropertyNames(controller.prototype)
      .filter(name => name !== 'constructor')
      .filter(name => Reflect.getMetadata(PATH_METADATA, controller.prototype[name]) !== undefined
        && Reflect.getMetadata(METHOD_METADATA, controller.prototype[name]) !== undefined);
    expect(routes.length).toBeGreaterThan(0);
    for (const name of routes) {
      const handler = controller.prototype[name];
      if (reflector.get<boolean>(IS_PUBLIC, handler)) continue;
      const scopes = reflector.get<string[]>(GUEST_SCOPES, handler);
      expect({ route: name, scopes }).toEqual({ route: name, scopes: expect.any(Array) });
      expect(scopes.length).toBeGreaterThan(0);
      for (const scope of scopes) expect(scope.startsWith(`miniapp:${appKey}:`)).toBe(true);
    }
  });
});
