import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { In, IsNull, Repository } from 'typeorm';
import { IdentityUser } from './entities/identity-user.entity';
import { IdentityRole } from './entities/identity-role.entity';
import { HotelUserMembership } from './entities/hotel-user-membership.entity';
import { IdentityRefreshToken } from './entities/refresh-token.entity';
import { IdentityUserProfile } from './entities/identity-user-profile.entity';
import { IdentityUserProfileEvent } from './entities/identity-user-profile-event.entity';
import { IdentityActor, IdentityJwtPayload, PLATFORM_ADMIN_PERMISSIONS } from './identity.types';
import { MiniAppCatalog } from '@app/hotel';

type CreateUserInput = {
  username?: string;
  email?: string;
  password?: string;
  displayName: string;
  phone?: string;
  hotelId: string;
  roleKeys?: string[];
  permissions?: string[];
  departmentKeys?: string[];
};

type CreatePlatformUserInput = {
  username?: string;
  email?: string;
  password?: string;
  displayName: string;
  phone?: string;
  platformRoleKeys?: string[];
  platformPermissions?: string[];
  isActive?: boolean;
};

type UpdatePlatformUserInput = {
  username?: string | null;
  email?: string | null;
  displayName?: string;
  phone?: string | null;
  platformRoleKeys?: string[];
  platformPermissions?: string[];
  isActive?: boolean;
};

type UpdateOwnProfileInput = {
  displayName?: string;
  email?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  telegramChatId?: string | null;
  telegramUsername?: string | null;
  zaloUserId?: string | null;
  zaloPhone?: string | null;
  facebookId?: string | null;
  facebookMessengerId?: string | null;
  facebookProfileUrl?: string | null;
  preferredNotifyChannel?: string | null;
  notificationEnabled?: boolean;
  metadata?: Record<string, any>;
};

type ChangeOwnPasswordInput = {
  currentPassword: string;
  newPassword: string;
};

type PlatformMembershipInput = {
  hotelId: string;
  roleKeys?: string[];
  permissions?: string[];
  departmentKeys?: string[];
  isActive?: boolean;
};

type UpdateMembershipInput = {
  roleKeys?: string[];
  permissions?: string[];
  departmentKeys?: string[];
  isActive?: boolean;
};

type RoleInput = {
  hotelId?: string;
  roleKey: string;
  name?: Record<string, string> | string;
  permissions?: string[];
  enabled?: boolean;
  metadata?: Record<string, any>;
};

const FOOD_ORDER_PERMISSION_ALIASES: Record<string, string> = {
  'order:create': 'miniapp:food_order:create',
  'order:read': 'miniapp:food_order:read',
  'order:status:update': 'miniapp:food_order:status:update',
  'order:payment:update': 'miniapp:food_order:payment:update',
};

@Injectable()
export class IdentityService {
  constructor(
    @InjectRepository(IdentityUser) private readonly users: Repository<IdentityUser>,
    @InjectRepository(IdentityRole) private readonly roles: Repository<IdentityRole>,
    @InjectRepository(HotelUserMembership) private readonly memberships: Repository<HotelUserMembership>,
    @InjectRepository(IdentityRefreshToken) private readonly refreshTokens: Repository<IdentityRefreshToken>,
    @InjectRepository(IdentityUserProfile) private readonly profiles: Repository<IdentityUserProfile>,
    @InjectRepository(IdentityUserProfileEvent) private readonly profileEvents: Repository<IdentityUserProfileEvent>,
    @InjectRepository(MiniAppCatalog) private readonly miniApps: Repository<MiniAppCatalog>,
    private readonly jwt: JwtService,
  ) {}

  async login(identifier: string, password: string) {
    const user = await this.findUserByLoginIdentifier(identifier);
    if (!user?.isActive) throw new UnauthorizedException('Invalid credentials');
    if (!bcrypt.compareSync(password, user.passwordHash)) throw new UnauthorizedException('Invalid credentials');

    await this.users.update(user.id, { lastLoginAt: new Date() });
    const actor = await this.buildUserActor(user);
    return this.issueTokens(user, actor);
  }

  async refresh(refreshToken: string) {
    const tokenHash = this.hashRefreshToken(refreshToken);
    const row = await this.refreshTokens.findOne({ where: { tokenHash } });
    if (!row || row.revokedAt || row.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.users.findOne({ where: { id: row.userId } });
    if (!user?.isActive) throw new UnauthorizedException('Invalid refresh token');

    await this.refreshTokens.update(row.id, { revokedAt: new Date() });
    const actor = await this.buildUserActor(user);
    return this.issueTokens(user, actor);
  }

  async logout(refreshToken?: string) {
    if (!refreshToken) return { success: true };
    await this.refreshTokens.update({ tokenHash: this.hashRefreshToken(refreshToken) }, { revokedAt: new Date() });
    return { success: true };
  }

  async me(actor: IdentityActor) {
    return actor;
  }

  async getOwnProfile(actor: IdentityActor) {
    const user = await this.getActorUser(actor);
    const profile = await this.ensureProfile(user.id);
    return { user: this.safeUser(user), profile };
  }

  async updateOwnProfile(input: UpdateOwnProfileInput, actor: IdentityActor, meta: { ip?: string; userAgent?: string }) {
    const user = await this.getActorUser(actor);
    const profile = await this.ensureProfile(user.id);
    const before = this.snapshotProfile(user, profile);

    const nextEmail = input.email !== undefined ? this.normalizeEmail(input.email) : user.email;
    const nextPhone = input.phone !== undefined ? this.normalizePhone(input.phone) : user.phone;
    this.assertHasLoginIdentifier(user.username ?? undefined, nextEmail ?? undefined, nextPhone ?? undefined);
    await this.assertIdentifiersAvailable({ email: nextEmail ?? undefined, phone: nextPhone ?? undefined }, user.id);

    if (input.displayName !== undefined) user.displayName = input.displayName;
    if (input.email !== undefined) user.email = nextEmail ?? null;
    if (input.phone !== undefined) user.phone = nextPhone ?? null;

    for (const key of this.profilePatchKeys()) {
      if (input[key] !== undefined) (profile as any)[key] = this.normalizeNullable(input[key] as any) ?? null;
    }
    if (input.notificationEnabled !== undefined) profile.notificationEnabled = input.notificationEnabled;
    if (input.metadata !== undefined) profile.metadata = input.metadata ?? {};

    const savedUser = await this.users.save(user);
    const savedProfile = await this.profiles.save(profile);
    const after = this.snapshotProfile(savedUser, savedProfile);
    const changedFields = this.changedFields(before, after);
    if (changedFields.length) {
      await this.writeProfileEvent(user.id, actor.userId, 'profile.updated', changedFields, before, after, meta);
    }
    return { user: this.safeUser(savedUser), profile: savedProfile };
  }

  async changeOwnPassword(input: ChangeOwnPasswordInput, actor: IdentityActor, meta: { ip?: string; userAgent?: string }) {
    const user = await this.getActorUser(actor);
    if (!bcrypt.compareSync(input.currentPassword, user.passwordHash)) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (!input.newPassword || input.newPassword.length < 6) {
      throw new BadRequestException('New password must be at least 6 characters');
    }
    user.passwordHash = bcrypt.hashSync(input.newPassword, 12);
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await this.users.save(user);
    await this.refreshTokens.update({ userId: user.id }, { revokedAt: new Date() });
    await this.writeProfileEvent(user.id, actor.userId, 'password.changed', ['password'], {}, { changed: true }, meta);
    return { success: true };
  }

  async listOwnProfileEvents(actor: IdentityActor) {
    const user = await this.getActorUser(actor);
    return this.profileEvents.find({ where: { userId: user.id }, order: { createdAt: 'DESC' }, take: 50 });
  }

  async listHotelUsers(hotelId: string, actor: IdentityActor) {
    this.assertHotelPermission(actor, hotelId, 'user:read');
    const rows = await this.memberships.find({ where: { hotelId }, order: { createdAt: 'DESC' } });
    const userIds = rows.map(row => row.userId);
    const users = userIds.length ? await this.users.find({ where: { id: In(userIds) } }) : [];
    const userById = new Map(users.map(user => [user.id, user]));
    return rows.map(row => ({
      ...row,
      user: this.safeUser(userById.get(row.userId)),
    }));
  }

  async listPlatformUsers(actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const [users, memberships] = await Promise.all([
      this.users.find({ order: { createdAt: 'DESC' } }),
      this.memberships.find({ order: { hotelId: 'ASC', createdAt: 'DESC' } }),
    ]);
    const membershipsByUser = memberships.reduce<Record<string, HotelUserMembership[]>>((acc, row) => {
      acc[row.userId] = [...(acc[row.userId] ?? []), row];
      return acc;
    }, {});
    return users.map(user => ({
      ...this.safeUser(user),
      memberships: membershipsByUser[user.id] ?? [],
    }));
  }

  async createPlatformUser(input: CreatePlatformUserInput, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const username = this.normalizeUsername(input.username);
    const email = this.normalizeEmail(input.email);
    const phone = this.normalizePhone(input.phone);
    this.assertHasLoginIdentifier(username, email, phone);
    await this.assertIdentifiersAvailable({ username, email, phone });
    if (!input.password) throw new BadRequestException('Password is required for new user');
    const user = this.users.create({
      username,
      email,
      phone,
      displayName: input.displayName,
      passwordHash: bcrypt.hashSync(input.password, 12),
      isActive: input.isActive ?? true,
      metadata: {
        platformRoleKeys: input.platformRoleKeys ?? [],
        platformPermissions: this.normalizePermissions(input.platformPermissions),
      },
    });
    return this.safeUser(await this.users.save(user));
  }

  async updatePlatformUser(userId: string, input: UpdatePlatformUserInput, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    const nextUsername = input.username !== undefined ? this.normalizeUsername(input.username) : user.username;
    const nextEmail = input.email !== undefined ? this.normalizeEmail(input.email) : user.email;
    const nextPhone = input.phone !== undefined ? this.normalizePhone(input.phone) : user.phone;
    this.assertHasLoginIdentifier(nextUsername ?? undefined, nextEmail ?? undefined, nextPhone ?? undefined);
    await this.assertIdentifiersAvailable({ username: nextUsername ?? undefined, email: nextEmail ?? undefined, phone: nextPhone ?? undefined }, user.id);
    if (input.username !== undefined) user.username = nextUsername ?? null;
    if (input.email !== undefined) user.email = nextEmail ?? null;
    if (input.displayName !== undefined) user.displayName = input.displayName;
    if (input.phone !== undefined) user.phone = nextPhone ?? null;
    if (input.isActive !== undefined) user.isActive = input.isActive;
    user.metadata = {
      ...(user.metadata ?? {}),
      ...(input.platformRoleKeys !== undefined ? { platformRoleKeys: input.platformRoleKeys } : {}),
      ...(input.platformPermissions !== undefined ? { platformPermissions: this.normalizePermissions(input.platformPermissions) } : {}),
    };
    return this.safeUser(await this.users.save(user));
  }

  async createPlatformMembership(userId: string, input: PlatformMembershipInput, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    const exists = await this.memberships.findOne({ where: { hotelId: input.hotelId, userId } });
    if (exists) throw new BadRequestException('User already belongs to this hotel');
    const membership = this.memberships.create({
      hotelId: input.hotelId,
      userId,
      roleKeys: input.roleKeys ?? ['staff'],
      permissions: this.normalizePermissions(input.permissions),
      departmentKeys: input.departmentKeys ?? [],
      isActive: input.isActive ?? true,
    });
    return this.memberships.save(membership);
  }

  async updatePlatformMembership(userId: string, hotelId: string, input: Partial<PlatformMembershipInput>, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const membership = await this.memberships.findOne({ where: { hotelId, userId } });
    if (!membership) throw new NotFoundException('Membership not found');
    if (input.roleKeys !== undefined) membership.roleKeys = input.roleKeys;
    if (input.permissions !== undefined) membership.permissions = this.normalizePermissions(input.permissions);
    if (input.departmentKeys !== undefined) membership.departmentKeys = input.departmentKeys;
    if (input.isActive !== undefined) membership.isActive = input.isActive;
    return this.memberships.save(membership);
  }

  async createHotelUser(input: CreateUserInput, actor: IdentityActor) {
    this.assertHotelPermission(actor, input.hotelId, 'user:create');
    await this.assertAssignable(actor, input.hotelId, input.permissions ?? [], input.departmentKeys ?? [], input.roleKeys ?? []);

    const username = this.normalizeUsername(input.username);
    const email = this.normalizeEmail(input.email);
    const phone = this.normalizePhone(input.phone);
    this.assertHasLoginIdentifier(username, email, phone);
    const existing = await this.findUserByIdentifiers({ username, email, phone });
    if (!existing && !input.password) throw new BadRequestException('Password is required for new user');
    const user = existing ?? await this.users.save(this.users.create({
      username,
      email,
      phone,
      displayName: input.displayName,
      passwordHash: bcrypt.hashSync(input.password as string, 12),
      isActive: true,
    }));

    let membership = await this.memberships.findOne({ where: { hotelId: input.hotelId, userId: user.id } });
    if (membership) throw new BadRequestException('User already belongs to this hotel');

    membership = this.memberships.create({
      hotelId: input.hotelId,
      userId: user.id,
      roleKeys: input.roleKeys ?? ['staff'],
      permissions: input.permissions ?? [],
      departmentKeys: input.departmentKeys ?? [],
      isActive: true,
    });

    return { user: this.safeUser(user), membership: await this.memberships.save(membership) };
  }

  async updateHotelUser(hotelId: string, userId: string, input: UpdateMembershipInput, actor: IdentityActor) {
    this.assertHotelPermission(actor, hotelId, 'user:update');
    await this.assertAssignable(actor, hotelId, input.permissions ?? [], input.departmentKeys ?? [], input.roleKeys ?? []);

    const membership = await this.memberships.findOne({ where: { hotelId, userId } });
    if (!membership) throw new NotFoundException('Membership not found');

    if (input.roleKeys !== undefined) membership.roleKeys = input.roleKeys;
    if (input.permissions !== undefined) membership.permissions = input.permissions;
    if (input.departmentKeys !== undefined) membership.departmentKeys = input.departmentKeys;
    if (input.isActive !== undefined) membership.isActive = input.isActive;

    return this.memberships.save(membership);
  }

  async disableHotelUser(hotelId: string, userId: string, actor: IdentityActor) {
    this.assertHotelPermission(actor, hotelId, 'user:disable');
    const membership = await this.memberships.findOne({ where: { hotelId, userId } });
    if (!membership) throw new NotFoundException('Membership not found');
    membership.isActive = false;
    return this.memberships.save(membership);
  }

  async disablePlatformMembership(userId: string, hotelId: string, actor: IdentityActor) {
    return this.updatePlatformMembership(userId, hotelId, { isActive: false }, actor);
  }

  async listRoles(hotelId?: string) {
    const roles = await this.roles.find({
      where: hotelId ? [{ hotelId }, { hotelId: IsNull() }] : {},
      order: { hotelId: 'ASC', roleKey: 'ASC' },
    });
    return roles.map(role => ({ ...role, permissions: this.normalizePermissions(role.permissions) }));
  }

  async listPermissionCatalog() {
    const miniApps = await this.miniApps.find({ where: { enabled: true } });
    const permissions = Array.from(new Set([
      ...PLATFORM_ADMIN_PERMISSIONS,
      ...miniApps.flatMap(app => this.extractMiniAppPermissions(app)),
    ])).sort();

    return permissions.map(permission => ({
      key: permission,
      group: permission.split(':')[0],
      action: permission.split(':')[1] ?? '',
    }));
  }

  async createRole(input: RoleInput, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const role = this.roles.create({
      hotelId: input.hotelId,
      roleKey: input.roleKey,
      name: input.name ?? input.roleKey,
      permissions: this.normalizePermissions(input.permissions),
      enabled: input.enabled ?? true,
      metadata: input.metadata ?? {},
    });
    return this.roles.save(role);
  }

  async updateRole(id: string, input: Partial<RoleInput>, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    const role = await this.roles.findOne({ where: { id } });
    if (!role) throw new NotFoundException('Role not found');
    if (input.hotelId !== undefined) role.hotelId = input.hotelId;
    if (input.roleKey !== undefined) role.roleKey = input.roleKey;
    if (input.name !== undefined) role.name = input.name;
    if (input.permissions !== undefined) role.permissions = this.normalizePermissions(input.permissions);
    if (input.enabled !== undefined) role.enabled = input.enabled;
    if (input.metadata !== undefined) role.metadata = input.metadata;
    return this.roles.save(role);
  }

  async deleteRole(id: string, actor: IdentityActor) {
    this.assertPlatformManage(actor);
    await this.roles.delete(id);
    return { success: true };
  }

  async ensureDefaultRoles() {
    const defaults = [
      { roleKey: 'hotel_admin', name: { vi: 'Quản trị khách sạn', en: 'Hotel admin' }, permissions: ['hotel:read', 'hotel:manage', 'api_key:manage', 'analytics:read', 'knowledge:read', 'knowledge:manage', 'internal_knowledge:read', 'internal_knowledge:manage', 'scenario:read', 'scenario:manage', 'live_api:read', 'live_api:manage', 'user:read', 'user:create', 'user:update', 'user:disable', 'role:read', 'catalog:manage', 'conversation:assist', 'service:read', 'service:manage', 'service:assign', 'service:status:update', 'service:note:add', 'staff_availability:read', 'staff_availability:manage', 'staff_handover:approve', 'webhook:read', 'webhook:manage', 'notification:read', 'notification:manage', 'notification:rule:manage', 'expense_approval:read', 'expense_approval:request', 'expense_approval:approve', 'expense_approval:reject', 'expense_approval:manage', 'miniapp:food_order:read', 'miniapp:food_order:status:update', 'miniapp:food_order:payment:update', 'miniapp:food_order:manage', 'miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:laundry:payment:update', 'miniapp:laundry:manage', 'billing:read', 'billing:room_charge:settle', 'billing:refund:approve', 'miniapp:maintenance:read', 'miniapp:maintenance:status:update', 'miniapp:maintenance:manage', 'miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:transport:payment:update', 'miniapp:transport:manage', 'miniapp:lost_found:read', 'miniapp:lost_found:status:update', 'miniapp:lost_found:manage'] },
      { roleKey: 'frontdesk_staff', name: { vi: 'Lễ tân', en: 'Front desk' }, permissions: ['hotel:read', 'service:read', 'service:assign', 'service:status:update', 'service:note:add', 'staff_availability:read', 'staff_availability:update_self', 'staff_handover:request', 'notification:read', 'internal_knowledge:read', 'miniapp:food_order:read', 'miniapp:maintenance:read', 'miniapp:transport:read', 'miniapp:transport:status:update', 'miniapp:lost_found:read', 'miniapp:lost_found:status:update', 'billing:read', 'billing:room_charge:settle'] },
      { roleKey: 'restaurant_staff', name: { vi: 'Nhà hàng', en: 'Restaurant' }, permissions: ['hotel:read', 'staff_availability:update_self', 'staff_handover:request', 'notification:read', 'internal_knowledge:read', 'miniapp:food_order:read', 'miniapp:food_order:status:update'] },
      { roleKey: 'cashier', name: { vi: 'Thu ngân', en: 'Cashier' }, permissions: ['hotel:read', 'staff_availability:update_self', 'staff_handover:request', 'notification:read', 'internal_knowledge:read', 'miniapp:food_order:read', 'miniapp:food_order:payment:update'] },
      { roleKey: 'maintenance_staff', name: { vi: 'Kỹ thuật', en: 'Maintenance' }, permissions: ['hotel:read', 'staff_availability:update_self', 'staff_handover:request', 'notification:read', 'internal_knowledge:read', 'expense_approval:request', 'miniapp:maintenance:read', 'miniapp:maintenance:status:update'] },
      { roleKey: 'housekeeping_staff', name: { vi: 'Buồng phòng', en: 'Housekeeping' }, permissions: ['hotel:read', 'service:read', 'service:assign', 'service:status:update', 'service:note:add', 'staff_availability:update_self', 'staff_handover:request', 'notification:read', 'internal_knowledge:read', 'miniapp:laundry:read', 'miniapp:laundry:status:update', 'miniapp:lost_found:read', 'miniapp:lost_found:status:update'] },
    ];

    for (const item of defaults) {
      const exists = await this.roles.findOne({ where: { hotelId: IsNull(), roleKey: item.roleKey } });
      if (!exists) await this.roles.save(this.roles.create(item));
      else await this.roles.update(exists.id, { name: item.name, permissions: item.permissions, enabled: true });
    }
  }

  actorFromJwt(payload: IdentityJwtPayload): IdentityActor {
    if (payload.type === 'env_admin' || payload.role === 'admin') {
      return {
        type: 'env_admin',
        userId: payload.sub,
        username: payload.username,
        displayName: payload.displayName ?? payload.username,
        role: 'admin',
        permissions: [...PLATFORM_ADMIN_PERMISSIONS],
        hotelIds: ['*'],
        departments: {},
      };
    }

    return {
      type: 'user',
      userId: payload.sub,
      username: payload.username,
      displayName: payload.displayName,
      email: payload.email,
      role: payload.role,
      permissions: payload.permissions ?? [],
      hotelIds: payload.hotelIds ?? [],
      departments: payload.departments ?? {},
    };
  }

  private async buildUserActor(user: IdentityUser): Promise<IdentityActor> {
    const memberships = await this.memberships.find({ where: { userId: user.id, isActive: true } });
    const platformRoleKeys = Array.isArray(user.metadata?.platformRoleKeys) ? user.metadata.platformRoleKeys : [];
    const platformPermissions = Array.isArray(user.metadata?.platformPermissions) ? user.metadata.platformPermissions : [];
    const roleKeys = Array.from(new Set([...platformRoleKeys, ...memberships.flatMap(item => item.roleKeys ?? [])]));
    const roleRows = roleKeys.length ? await this.roles.find({ where: { roleKey: In(roleKeys), enabled: true } }) : [];
    const rolePermissions = this.normalizePermissions(roleRows.flatMap(role => role.permissions ?? []));
    const membershipPermissions = this.normalizePermissions(memberships.flatMap(item => item.permissions ?? []));

    return {
      type: 'user',
      userId: user.id,
      username: user.username ?? undefined,
      displayName: user.displayName,
      email: user.email ?? undefined,
      permissions: this.normalizePermissions([...rolePermissions, ...membershipPermissions, ...platformPermissions]),
      hotelIds: memberships.map(item => item.hotelId),
      departments: Object.fromEntries(memberships.map(item => [item.hotelId, item.departmentKeys ?? []])),
    };
  }

  private async issueTokens(user: IdentityUser, actor: IdentityActor) {
    const payload: IdentityJwtPayload = {
      sub: user.id,
      type: 'user',
      username: user.username ?? undefined,
      displayName: user.displayName,
      email: user.email ?? undefined,
      permissions: actor.permissions,
      hotelIds: actor.hotelIds,
      departments: actor.departments,
      tokenVersion: user.tokenVersion,
    };
    const refreshToken = randomBytes(48).toString('base64url');
    await this.refreshTokens.save(this.refreshTokens.create({
      userId: user.id,
      tokenHash: this.hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    }));

    return {
      accessToken: this.jwt.sign(payload, { expiresIn: '30m' }),
      refreshToken,
      user: this.safeUser(user),
      actor,
    };
  }

  private assertHotelPermission(actor: IdentityActor, hotelId: string, permission: string) {
    if (actor.type === 'env_admin') return;
    if (!actor.permissions.includes(permission)) throw new ForbiddenException(`Missing permission: ${permission}`);
    if (!actor.hotelIds.includes(hotelId)) throw new ForbiddenException('Hotel is outside actor scope');
  }

  private async assertAssignable(actor: IdentityActor, hotelId: string, permissions: string[], departmentKeys: string[], roleKeys: string[]) {
    if (actor.type === 'env_admin') return;
    const roleRows = roleKeys.length ? await this.roles.find({ where: { roleKey: In(roleKeys), enabled: true } }) : [];
    const rolePermissions = this.normalizePermissions(roleRows.flatMap(role => role.permissions ?? []));
    const requestedPermissions = this.normalizePermissions([...permissions, ...rolePermissions]);
    const missingPermission = requestedPermissions.find(permission => !actor.permissions.includes(permission));
    if (missingPermission) throw new ForbiddenException(`Cannot assign permission: ${missingPermission}`);
    const manageableDepartments = actor.departments[hotelId] ?? [];
    if (manageableDepartments.includes('all')) return;
    const blockedDepartment = departmentKeys.find(department => !manageableDepartments.includes(department));
    if (blockedDepartment) throw new ForbiddenException(`Cannot assign department: ${blockedDepartment}`);
  }

  private assertPlatformManage(actor: IdentityActor) {
    if (actor.type === 'env_admin') return;
    if (!actor.permissions.includes('platform:manage')) throw new ForbiddenException('Missing permission: platform:manage');
  }

  private async getActorUser(actor: IdentityActor) {
    if (actor.type === 'env_admin') throw new BadRequestException('Env admin does not have editable user profile');
    const userId = actor.userId;
    if (!userId) throw new UnauthorizedException();
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user?.isActive) throw new UnauthorizedException();
    return user;
  }

  private async ensureProfile(userId: string) {
    const existing = await this.profiles.findOne({ where: { userId } });
    if (existing) return existing;
    return this.profiles.save(this.profiles.create({ userId, notificationEnabled: true, metadata: {} }));
  }

  private profilePatchKeys(): Array<keyof UpdateOwnProfileInput> {
    return [
      'avatarUrl',
      'telegramChatId',
      'telegramUsername',
      'zaloUserId',
      'zaloPhone',
      'facebookId',
      'facebookMessengerId',
      'facebookProfileUrl',
      'preferredNotifyChannel',
    ];
  }

  private snapshotProfile(user: IdentityUser, profile: IdentityUserProfile) {
    return {
      displayName: user.displayName,
      email: user.email ?? null,
      phone: user.phone ?? null,
      avatarUrl: profile.avatarUrl ?? null,
      telegramChatId: profile.telegramChatId ?? null,
      telegramUsername: profile.telegramUsername ?? null,
      zaloUserId: profile.zaloUserId ?? null,
      zaloPhone: profile.zaloPhone ?? null,
      facebookId: profile.facebookId ?? null,
      facebookMessengerId: profile.facebookMessengerId ?? null,
      facebookProfileUrl: profile.facebookProfileUrl ?? null,
      preferredNotifyChannel: profile.preferredNotifyChannel ?? null,
      notificationEnabled: profile.notificationEnabled,
      metadata: profile.metadata ?? {},
    };
  }

  private changedFields(before: Record<string, any>, after: Record<string, any>) {
    return Object.keys(after).filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  }

  private async writeProfileEvent(
    userId: string,
    actorUserId: string | undefined,
    eventType: string,
    changedFields: string[],
    before: Record<string, any>,
    after: Record<string, any>,
    meta: { ip?: string; userAgent?: string },
  ) {
    await this.profileEvents.save(this.profileEvents.create({
      userId,
      actorUserId: actorUserId ?? null,
      eventType,
      changedFields,
      before,
      after,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    }));
  }

  private safeUser(user?: IdentityUser) {
    if (!user) return null;
    const { passwordHash, ...safe } = user;
    void passwordHash;
    return safe;
  }

  private async findUserByLoginIdentifier(identifier: string) {
    const value = this.normalizeOptional(identifier, false);
    if (!value) return null;
    const normalized = value.toLowerCase();
    return this.users.findOne({
      where: [
        { username: normalized },
        { email: normalized },
        { phone: value },
      ],
    });
  }

  private async findUserByIdentifiers(identifiers: { username?: string; email?: string; phone?: string }) {
    const users = await this.findUsersByIdentifiers(identifiers);
    const uniqueUserIds = new Set(users.map(user => user.id));
    if (uniqueUserIds.size > 1) throw new BadRequestException('Identifiers belong to different users');
    return users[0] ?? null;
  }

  private async findUsersByIdentifiers(identifiers: { username?: string; email?: string; phone?: string }) {
    const where = [
      ...(identifiers.username ? [{ username: identifiers.username }] : []),
      ...(identifiers.email ? [{ email: identifiers.email }] : []),
      ...(identifiers.phone ? [{ phone: identifiers.phone }] : []),
    ];
    return where.length ? this.users.find({ where }) : [];
  }

  private async assertIdentifiersAvailable(identifiers: { username?: string; email?: string; phone?: string }, currentUserId?: string) {
    const existing = (await this.findUsersByIdentifiers(identifiers)).find(user => user.id !== currentUserId);
    if (existing && existing.id !== currentUserId) throw new BadRequestException('User already exists');
  }

  private assertHasLoginIdentifier(username?: string, email?: string, phone?: string) {
    if (!username && !email && !phone) throw new BadRequestException('Username, email or phone is required');
  }

  private normalizeUsername(username?: string | null) {
    return this.normalizeOptional(username, true);
  }

  private normalizeEmail(email?: string | null) {
    return this.normalizeOptional(email, true);
  }

  private normalizePhone(phone?: string | null) {
    return this.normalizeOptional(phone, false);
  }

  private normalizeOptional(value?: string | null, lowercase = true) {
    const trimmed = `${value ?? ''}`.trim();
    if (!trimmed) return undefined;
    return lowercase ? trimmed.toLowerCase() : trimmed;
  }

  private normalizeNullable(value?: string | null) {
    const trimmed = `${value ?? ''}`.trim();
    return trimmed || undefined;
  }

  private hashRefreshToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private extractMiniAppPermissions(app: MiniAppCatalog): string[] {
    const direct = this.flattenPermissionValues(app.permissions)
      .filter(permission => !this.isLegacyFoodOrderPermission(permission));
    const namespace = app.appKey ? `miniapp:${app.appKey}` : '';
    const generated = namespace ? [`${namespace}:read`, `${namespace}:manage`] : [];
    const foodOrderAliases = app.appKey === 'food_order'
      ? ['miniapp:food_order:create', 'miniapp:food_order:status:update', 'miniapp:food_order:payment:update']
      : [];
    return Array.from(new Set([...direct, ...generated, ...foodOrderAliases]));
  }

  private isLegacyFoodOrderPermission(permission: string): boolean {
    return Object.prototype.hasOwnProperty.call(FOOD_ORDER_PERMISSION_ALIASES, permission);
  }

  private normalizePermissions(permissions?: string[]): string[] {
    return Array.from(new Set((permissions ?? [])
      .map(permission => FOOD_ORDER_PERMISSION_ALIASES[permission] ?? permission)
      .filter(Boolean)));
  }

  private flattenPermissionValues(value: unknown): string[] {
    if (!value) return [];
    if (typeof value === 'string') return [value].filter(Boolean);
    if (Array.isArray(value)) return value.flatMap(item => this.flattenPermissionValues(item));
    if (typeof value === 'object') return Object.values(value).flatMap(item => this.flattenPermissionValues(item));
    return [];
  }
}
