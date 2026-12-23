export const PLATFORM_ADMIN_PERMISSIONS = [
  'platform:manage',
  'hotel:read',
  'hotel:manage',
  'api_key:manage',
  'analytics:read',
  'knowledge:read',
  'knowledge:manage',
  'internal_knowledge:read',
  'internal_knowledge:manage',
  'scenario:read',
  'scenario:manage',
  'live_api:read',
  'live_api:manage',
  'user:read',
  'user:create',
  'user:update',
  'user:disable',
  'role:read',
  'role:manage',
  'catalog:manage',
  'conversation:assist',
  'service:read',
  'service:manage',
  'service:assign',
  'service:status:update',
  'service:note:add',
  'staff_availability:read',
  'staff_availability:update_self',
  'staff_availability:manage',
  'staff_handover:request',
  'staff_handover:approve',
  'expense_approval:read',
  'expense_approval:request',
  'expense_approval:approve',
  'expense_approval:reject',
  'expense_approval:manage',
  'webhook:read',
  'webhook:manage',
  'notification:read',
  'notification:manage',
  'notification:rule:manage',
  'miniapp:food_order:read',
  'miniapp:food_order:create',
  'miniapp:food_order:status:update',
  'miniapp:food_order:payment:update',
  'miniapp:food_order:manage',
  'miniapp:laundry:read',
  'miniapp:laundry:create',
  'miniapp:laundry:status:update',
  'miniapp:laundry:payment:update',
  'miniapp:laundry:manage',
  // Đợt 2b: sổ giao dịch dịch vụ, khoản ghi phòng, duyệt hoàn tiền vượt ngưỡng.
  'billing:read',
  'billing:room_charge:settle',
  'billing:refund:approve',
  'miniapp:maintenance:read',
  'miniapp:maintenance:create',
  'miniapp:maintenance:status:update',
  'miniapp:maintenance:manage',
  'miniapp:transport:read',
  'miniapp:transport:create',
  'miniapp:transport:status:update',
  'miniapp:transport:payment:update',
  'miniapp:transport:manage',
  'miniapp:lost_found:read',
  'miniapp:lost_found:create',
  'miniapp:lost_found:status:update',
  'miniapp:lost_found:manage',
] as const;

export type IdentityActor = {
  type: 'env_admin' | 'user';
  userId?: string;
  username?: string;
  displayName?: string;
  email?: string;
  role?: string;
  permissions: string[];
  hotelIds: string[];
  departments: Record<string, string[]>;
};

export type IdentityJwtPayload = {
  sub: string;
  type: 'env_admin' | 'user';
  username?: string;
  displayName?: string;
  email?: string;
  role?: string;
  permissions?: string[];
  hotelIds?: string[];
  departments?: Record<string, string[]>;
  tokenVersion?: number;
  iat?: number;
  exp?: number;
};
