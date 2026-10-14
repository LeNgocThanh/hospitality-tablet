'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi } from '@/api/client';
import type { DepartmentCatalog, Hotel, PermissionItem, PlatformRole, PlatformUserWithMemberships } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Spinner, Toast } from '@/components/ui';

type UserForm = {
  username: string;
  email: string;
  password: string;
  displayName: string;
  phone: string;
  platformRoleKeys: string[];
  platformPermissions: string[];
  isActive: boolean;
};

type MembershipForm = {
  userId: string;
  hotelId: string;
  roleKeys: string[];
  departmentKeys: string[];
  permissions: string[];
  isActive: boolean;
};

const emptyUserForm: UserForm = {
  username: '',
  email: '',
  password: '',
  displayName: '',
  phone: '',
  platformRoleKeys: [],
  platformPermissions: [],
  isActive: true,
};

function pickText(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function toggleValue(values: string[], value: string) {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value];
}

function toggleDepartment(values: string[], value: string) {
  if (value === 'all') return values.includes('all') ? [] : ['all'];
  const withoutAll = values.filter(item => item !== 'all');
  return toggleValue(withoutAll, value);
}

function normalizeDepartments(values: string[]) {
  return values.includes('all') ? ['all'] : values;
}

function isPlatformPermission(permission: string) {
  return permission.startsWith('platform:');
}

function groupPermissions(items: PermissionItem[]) {
  return items.reduce<Record<string, PermissionItem[]>>((acc, item) => {
    acc[item.group] = [...(acc[item.group] ?? []), item];
    return acc;
  }, {});
}

export default function PlatformUsersPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [users, setUsers] = useState<PlatformUserWithMemberships[]>([]);
  const [roles, setRoles] = useState<PlatformRole[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingUser, setSavingUser] = useState(false);
  const [savingMembership, setSavingMembership] = useState(false);
  const [showUserForm, setShowUserForm] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState<UserForm>(emptyUserForm);
  const [membershipForm, setMembershipForm] = useState<MembershipForm>({
    userId: '',
    hotelId: '',
    roleKeys: ['frontdesk_staff'],
    departmentKeys: ['frontdesk'],
    permissions: [],
    isActive: true,
  });
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { load(); }, []);

  const hotelBySlug = useMemo(() => new Map(hotels.map(hotel => [hotel.slug, hotel])), [hotels]);
  const platformPermissions = useMemo(() => permissions.filter(item => isPlatformPermission(item.key)), [permissions]);
  const membershipPermissions = useMemo(() => permissions.filter(item => !isPlatformPermission(item.key)), [permissions]);
  const platformPermissionGroups = useMemo(() => groupPermissions(platformPermissions), [platformPermissions]);
  const membershipPermissionGroups = useMemo(() => groupPermissions(membershipPermissions), [membershipPermissions]);
  const platformRoles = useMemo(() => roles.filter(role => role.permissions?.some(isPlatformPermission)), [roles]);
  const membershipRoles = useMemo(() => roles.filter(role => !role.permissions?.some(isPlatformPermission)), [roles]);
  const selectedUser = useMemo(() => users.find(user => user.id === membershipForm.userId), [users, membershipForm.userId]);
  const selectedMembership = useMemo(() => {
    return selectedUser?.memberships?.find(item => item.hotelId === membershipForm.hotelId) ?? null;
  }, [selectedUser, membershipForm.hotelId]);

  useEffect(() => {
    if (!membershipForm.userId || !membershipForm.hotelId) return;
    setMembershipForm(current => ({
      ...current,
      roleKeys: selectedMembership?.roleKeys?.length ? selectedMembership.roleKeys : ['frontdesk_staff'],
      departmentKeys: selectedMembership?.departmentKeys?.length ? normalizeDepartments(selectedMembership.departmentKeys) : ['frontdesk'],
      permissions: selectedMembership?.permissions ?? [],
      isActive: selectedMembership?.isActive ?? true,
    }));
  }, [membershipForm.userId, membershipForm.hotelId, selectedMembership]);

  async function load() {
    setLoading(true);
    try {
      const [hotelRes, userRes, roleRes, departmentRes, permissionRes] = await Promise.all([
        platformApi.hotels(),
        platformApi.users(),
        platformApi.roles(),
        platformApi.departments(),
        platformApi.permissions(),
      ]);
      const nextHotels = hotelRes.data ?? [];
      const nextUsers = userRes.data ?? [];
      setHotels(nextHotels);
      setUsers(nextUsers);
      setRoles(roleRes.data ?? []);
      setDepartments(departmentRes.data ?? []);
      setPermissions(permissionRes.data ?? []);
      setMembershipForm(current => ({
        ...current,
        userId: current.userId || nextUsers[0]?.id || '',
        hotelId: current.hotelId || nextHotels[0]?.slug || '',
      }));
    } finally {
      setLoading(false);
    }
  }

  function openCreateUserForm() {
    setEditingUserId(null);
    setUserForm(emptyUserForm);
    setShowUserForm(true);
  }

  function openEditUserForm(user: PlatformUserWithMemberships) {
    setEditingUserId(user.id);
    setUserForm({
      username: user.username ?? '',
      email: user.email ?? '',
      password: '',
      displayName: user.displayName,
      phone: user.phone ?? '',
      platformRoleKeys: user.metadata?.platformRoleKeys ?? [],
      platformPermissions: user.metadata?.platformPermissions ?? [],
      isActive: user.isActive,
    });
    setShowUserForm(true);
  }

  function closeUserForm() {
    setShowUserForm(false);
    setEditingUserId(null);
    setUserForm(emptyUserForm);
  }

  async function saveUser(event: React.FormEvent) {
    event.preventDefault();
    setSavingUser(true);
    try {
      const payload = {
        username: userForm.username.trim(),
        email: userForm.email.trim() || null,
        password: userForm.password || undefined,
        displayName: userForm.displayName,
        phone: userForm.phone.trim() || null,
        platformRoleKeys: userForm.platformRoleKeys,
        platformPermissions: userForm.platformPermissions.filter(isPlatformPermission),
        isActive: userForm.isActive,
      };
      if (editingUserId) {
        await platformApi.updateUser(editingUserId, payload);
        setToast({ msg: 'Đã cập nhật user', type: 'success' });
      } else {
        await platformApi.createUser(payload);
        setToast({ msg: 'Đã tạo user platform', type: 'success' });
      }
      closeUserForm();
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không lưu được user', type: 'error' });
    } finally {
      setSavingUser(false);
    }
  }

  async function saveMembership(event: React.FormEvent) {
    event.preventDefault();
    setSavingMembership(true);
    try {
      const payload = {
        hotelId: membershipForm.hotelId,
        roleKeys: membershipForm.roleKeys,
        departmentKeys: normalizeDepartments(membershipForm.departmentKeys),
        permissions: membershipForm.permissions.filter(permission => !isPlatformPermission(permission)),
        isActive: membershipForm.isActive,
      };
      if (selectedMembership) {
        await platformApi.updateUserMembership(membershipForm.userId, membershipForm.hotelId, payload);
        setToast({ msg: 'Đã cập nhật membership', type: 'success' });
      } else {
        await platformApi.createUserMembership(membershipForm.userId, payload);
        setToast({ msg: 'Đã gán user vào khách sạn', type: 'success' });
      }
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không lưu được membership', type: 'error' });
    } finally {
      setSavingMembership(false);
    }
  }

  async function disableMembership(hotelId: string, userId: string) {
    await platformApi.disableUserMembership(userId, hotelId);
    await load();
  }

  async function enableMembership(hotelId: string, userId: string) {
    await platformApi.updateUserMembership(userId, hotelId, { isActive: true });
    await load();
  }

  async function toggleUserActive(user: PlatformUserWithMemberships) {
    await platformApi.updateUser(user.id, { isActive: !user.isActive });
    await load();
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-950">Users toàn platform</h1>
          <p className="mt-2 text-slate-500">User là identity toàn cục. User platform có thể không thuộc khách sạn nào hoặc có membership ở nhiều khách sạn.</p>
        </div>
        <Button type="button" onClick={showUserForm ? closeUserForm : openCreateUserForm}>
          {showUserForm ? 'Ẩn form user' : 'Tạo user'}
        </Button>
      </div>

      {showUserForm && (
        <Card>
          <CardHeader><CardTitle>{editingUserId ? 'Sửa user platform' : 'Tạo user platform'}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={saveUser} className="space-y-5">
              <div className="grid gap-3 md:grid-cols-3">
                <Input value={userForm.username} onChange={e => setUserForm({ ...userForm, username: e.target.value })} placeholder="Username" required />
                <Input value={userForm.email} onChange={e => setUserForm({ ...userForm, email: e.target.value })} placeholder="Email user (không bắt buộc)" type="email" />
                <Input value={userForm.password} onChange={e => setUserForm({ ...userForm, password: e.target.value })} placeholder={editingUserId ? 'Không đổi mật khẩu ở đây' : 'Mật khẩu'} type="password" required={!editingUserId} disabled={!!editingUserId} />
                <Input value={userForm.displayName} onChange={e => setUserForm({ ...userForm, displayName: e.target.value })} placeholder="Tên hiển thị" required />
                <Input value={userForm.phone} onChange={e => setUserForm({ ...userForm, phone: e.target.value })} placeholder="Số điện thoại (không bắt buộc)" />
                <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm text-slate-700">
                  <input type="checkbox" checked={userForm.isActive} onChange={e => setUserForm({ ...userForm, isActive: e.target.checked })} />
                  User đang hoạt động
                </label>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChoiceBox title="Platform roles" items={platformRoles.map(role => ({ key: role.roleKey, label: `${pickText(role.name) || role.roleKey} (${role.roleKey})` }))} values={userForm.platformRoleKeys} onToggle={key => setUserForm({ ...userForm, platformRoleKeys: toggleValue(userForm.platformRoleKeys, key) })} />
                <PermissionBox title="Quyền cấp platform" groups={platformPermissionGroups} values={userForm.platformPermissions} onToggle={key => setUserForm({ ...userForm, platformPermissions: toggleValue(userForm.platformPermissions, key) })} />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={closeUserForm}>Hủy</Button>
                <Button type="submit" loading={savingUser}>{editingUserId ? 'Lưu user' : 'Tạo user'}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Gán user vào khách sạn</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={saveMembership} className="space-y-5">
            <div className="grid gap-3 md:grid-cols-2">
              <select value={membershipForm.userId} onChange={e => setMembershipForm({ ...membershipForm, userId: e.target.value })} className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm" required>
                {users.map(user => <option key={user.id} value={user.id}>{user.displayName} · {user.username || user.email || user.phone || user.id}</option>)}
              </select>
              <select value={membershipForm.hotelId} onChange={e => setMembershipForm({ ...membershipForm, hotelId: e.target.value })} className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm" required>
                {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
              </select>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
              {selectedMembership
                ? `Đang sửa membership hiện có (${selectedMembership.isActive ? 'đang hoạt động' : 'đã disable'}).`
                : 'Chưa có membership cho cặp user/khách sạn này, lưu sẽ tạo mới.'}
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <ChoiceBox title="Roles trong khách sạn" items={membershipRoles.map(role => ({ key: role.roleKey, label: `${pickText(role.name) || role.roleKey} (${role.roleKey})` }))} values={membershipForm.roleKeys} onToggle={key => setMembershipForm({ ...membershipForm, roleKeys: toggleValue(membershipForm.roleKeys, key) })} />
              <ChoiceBox title="Departments" note="Chọn all nghĩa là toàn bộ bộ phận, không cần tick thêm bộ phận lẻ." items={departments.map(dept => ({ key: dept.departmentKey, label: `${pickText(dept.name) || dept.departmentKey} (${dept.departmentKey})` }))} values={membershipForm.departmentKeys} onToggle={key => setMembershipForm({ ...membershipForm, departmentKeys: toggleDepartment(membershipForm.departmentKeys, key) })} />
              <PermissionBox title="Quyền theo membership khách sạn" groups={membershipPermissionGroups} values={membershipForm.permissions} onToggle={key => setMembershipForm({ ...membershipForm, permissions: toggleValue(membershipForm.permissions, key) })} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm text-slate-700">
                <input type="checkbox" checked={membershipForm.isActive} onChange={e => setMembershipForm({ ...membershipForm, isActive: e.target.checked })} />
                Membership đang hoạt động
              </label>
              <div className="flex gap-2">
                {selectedMembership?.isActive && <Button type="button" variant="outline" onClick={() => disableMembership(membershipForm.hotelId, membershipForm.userId)}>Gỡ/disable membership</Button>}
                {selectedMembership && !selectedMembership.isActive && <Button type="button" variant="outline" onClick={() => enableMembership(membershipForm.hotelId, membershipForm.userId)}>Kích hoạt lại</Button>}
                <Button type="submit" loading={savingMembership}>{selectedMembership ? 'Cập nhật membership' : 'Gán membership'}</Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Danh sách users và memberships</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {users.map(user => (
            <div key={user.id} className="rounded-2xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-950">{user.displayName}</p>
                  <p className="text-sm text-slate-500">{[user.username, user.email, user.phone].filter(Boolean).join(' · ')}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(user.metadata?.platformRoleKeys ?? []).map(item => <Badge key={item} variant="info">{item}</Badge>)}
                    {(user.metadata?.platformPermissions ?? []).map(item => <Badge key={item} variant="gray">{item}</Badge>)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={user.isActive ? 'success' : 'danger'}>{user.isActive ? 'active' : 'disabled'}</Badge>
                  <Button variant="outline" size="sm" onClick={() => openEditUserForm(user)}>Sửa user</Button>
                  <Button variant="outline" size="sm" onClick={() => toggleUserActive(user)}>{user.isActive ? 'Disable user' : 'Enable user'}</Button>
                </div>
              </div>
              <div className="mt-4 space-y-3">
                {user.memberships?.map(membership => (
                  <div key={membership.id} className="rounded-xl bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900">{hotelBySlug.get(membership.hotelId)?.name ?? membership.hotelId}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {membership.roleKeys?.map(item => <Badge key={item} variant="info">{item}</Badge>)}
                          {membership.departmentKeys?.map(item => <Badge key={item} variant="gray">{item}</Badge>)}
                          {membership.permissions?.map(item => <Badge key={item} variant="gray">{item}</Badge>)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={membership.isActive ? 'success' : 'danger'}>{membership.isActive ? 'active' : 'disabled'}</Badge>
                        <Button variant="outline" size="sm" onClick={() => setMembershipForm({
                          userId: user.id,
                          hotelId: membership.hotelId,
                          roleKeys: membership.roleKeys ?? [],
                          departmentKeys: membership.departmentKeys ?? [],
                          permissions: membership.permissions ?? [],
                          isActive: membership.isActive,
                        })}>Sửa quyền</Button>
                        {membership.isActive
                          ? <Button variant="outline" size="sm" onClick={() => disableMembership(membership.hotelId, user.id)}>Disable</Button>
                          : <Button variant="outline" size="sm" onClick={() => enableMembership(membership.hotelId, user.id)}>Enable</Button>}
                      </div>
                    </div>
                  </div>
                ))}
                {!user.memberships?.length && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">User chưa có membership khách sạn nào.</p>}
              </div>
            </div>
          ))}
          {!users.length && <p className="py-8 text-center text-slate-500">Chưa có user.</p>}
        </CardContent>
      </Card>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

function ChoiceBox({
  title,
  note,
  items,
  values,
  onToggle,
}: {
  title: string;
  note?: string;
  items: Array<{ key: string; label: string }>;
  values: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="mb-3 font-semibold text-slate-900">{title}</p>
      {note && <p className="mb-3 text-xs text-slate-500">{note}</p>}
      <div className="max-h-72 space-y-2 overflow-auto pr-1">
        {items.map(item => (
          <label key={item.key} className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={values.includes(item.key)} onChange={() => onToggle(item.key)} />
            {item.label}
          </label>
        ))}
      </div>
    </div>
  );
}

function PermissionBox({
  title,
  groups,
  values,
  onToggle,
}: {
  title: string;
  groups: Record<string, PermissionItem[]>;
  values: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="mb-3 font-semibold text-slate-900">{title}</p>
      <div className="max-h-72 space-y-4 overflow-auto pr-1">
        {Object.entries(groups).map(([group, rows]) => (
          <div key={group}>
            <p className="mb-2 text-xs font-semibold uppercase text-slate-400">{group}</p>
            <div className="space-y-2">
              {rows.map(item => (
                <label key={item.key} className="flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" checked={values.includes(item.key)} onChange={() => onToggle(item.key)} />
                  {item.key}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
