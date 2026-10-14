export type LocalizedText = string | Record<string, string>;

export type PlatformUser = {
  id: string;
  username?: string;
  email?: string;
  phone?: string;
  displayName: string;
  isActive: boolean;
  metadata?: {
    platformRoleKeys?: string[];
    platformPermissions?: string[];
    [key: string]: any;
  };
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type Hotel = {
  id: string;
  slug: string;
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type HotelUserMembership = {
  id: string;
  hotelId: string;
  userId: string;
  roleKeys: string[];
  permissions: string[];
  departmentKeys: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  user: PlatformUser;
};

export type PlatformUserWithMemberships = PlatformUser & {
  memberships: HotelUserMembership[];
};

export type PlatformRole = {
  id: string;
  hotelId?: string;
  roleKey: string;
  name: LocalizedText;
  permissions: string[];
  enabled: boolean;
  metadata?: Record<string, any>;
};

export type PermissionItem = {
  key: string;
  group: string;
  action: string;
};

export type DepartmentCatalog = {
  id: string;
  departmentKey: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  color?: string;
  enabled: boolean;
  priority: number;
  metadata?: Record<string, any>;
};

export type StatusCatalog = {
  id: string;
  domain: string;
  value: string;
  label: LocalizedText;
  group: 'active' | 'ended' | 'error' | string;
  terminal: boolean;
  priority: number;
  color?: string;
  icon?: string;
  metadata?: Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
};

export type MiniAppCatalog = {
  id: string;
  appKey: string;
  name: LocalizedText;
  description?: LocalizedText;
  icon?: string;
  route?: string;
  url?: string;
  launchMode?: 'iframe' | 'micro_frontend' | 'external';
  openMode?: 'modal' | 'full_screen' | 'new_tab' | 'inline';
  supportsIframe?: boolean;
  allowedOrigins?: string[];
  groupKey: string;
  enabled: boolean;
  priority: number;
  triggerKeywords?: string[];
  intentKeys?: string[];
  fallbackText?: LocalizedText;
  routingPriority?: number;
  statusDomain: string;
  statusWorkflowKey?: string;
  departmentKey?: string;
  departmentKeys?: string[];
  assignmentMode?: 'pool' | 'manual' | 'auto_suggest' | 'auto_assign';
  defaultAssigneePolicy?: Record<string, any>;
  terminalStatuses?: string[];
  cancelableStatuses?: string[];
  paymentStatuses?: string[];
  sla?: Record<string, any>;
  notificationRules?: Record<string, any>;
  escalationRules?: Record<string, any>;
  permissions?: Record<string, any>;
  requiredScopes?: Record<string, any>;
  contextSchema?: Record<string, any>;
  eventSchema?: Record<string, any>;
  inboxMapping?: Record<string, any>;
  payment?: Record<string, any>;
  ui?: Record<string, any>;
  metadata?: Record<string, any>;
};
