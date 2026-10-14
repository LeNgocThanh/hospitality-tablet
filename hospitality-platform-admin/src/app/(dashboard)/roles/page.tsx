'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi } from '@/api/client';
import type { PermissionItem, PlatformRole } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Spinner, Toast } from '@/components/ui';

type RoleForm = {
  roleKey: string;
  nameVi: string;
  nameEn: string;
  enabled: boolean;
  permissions: string[];
};

const emptyForm: RoleForm = {
  roleKey: '',
  nameVi: '',
  nameEn: '',
  enabled: true,
  permissions: [],
};

const LEGACY_PERMISSION_ALIASES: Record<string, string> = {
  'order:create': 'miniapp:food_order:create',
  'order:read': 'miniapp:food_order:read',
  'order:status:update': 'miniapp:food_order:status:update',
  'order:payment:update': 'miniapp:food_order:payment:update',
};

function pickText(value: any, lang?: string) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (lang) return value[lang] ?? '';
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function normalizePermissionKey(key: string) {
  return LEGACY_PERMISSION_ALIASES[key] ?? key;
}

function normalizePermissions(values?: string[]) {
  return Array.from(new Set((values ?? []).map(normalizePermissionKey).filter(Boolean)));
}

function normalizePermissionItem(item: PermissionItem): PermissionItem {
  const key = normalizePermissionKey(item.key);
  return {
    ...item,
    key,
    group: key.split(':')[0],
    action: key.split(':').slice(1).join(':'),
  };
}

function normalizeRole(role: PlatformRole): PlatformRole {
  return { ...role, permissions: normalizePermissions(role.permissions) };
}

export default function RolesPage() {
  const [roles, setRoles] = useState<PlatformRole[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RoleForm>(emptyForm);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { load(); }, []);

  const groupedPermissions = useMemo(() => {
    return permissions.reduce<Record<string, PermissionItem[]>>((acc, item) => {
      acc[item.group] = [...(acc[item.group] ?? []), item];
      return acc;
    }, {});
  }, [permissions]);

  async function load() {
    setLoading(true);
    try {
      const [roleRes, permissionRes] = await Promise.all([platformApi.roles(), platformApi.permissions()]);
      const uniquePermissions = new Map<string, PermissionItem>();
      for (const item of (permissionRes.data ?? []) as PermissionItem[]) {
        const normalized = normalizePermissionItem(item);
        uniquePermissions.set(normalized.key, normalized);
      }
      setRoles(((roleRes.data ?? []) as PlatformRole[]).map(normalizeRole));
      setPermissions([...uniquePermissions.values()].sort((a, b) => a.key.localeCompare(b.key)));
    } finally {
      setLoading(false);
    }
  }

  function resetForm() {
    setEditingId(null);
    setForm(emptyForm);
  }

  function openCreateForm() {
    resetForm();
    setShowForm(true);
  }

  function openEditForm(role: PlatformRole) {
    const normalized = normalizeRole(role);
    setEditingId(normalized.id);
    setForm({
      roleKey: normalized.roleKey,
      nameVi: pickText(normalized.name, 'vi') || pickText(normalized.name),
      nameEn: pickText(normalized.name, 'en') || pickText(normalized.name),
      enabled: normalized.enabled,
      permissions: normalized.permissions ?? [],
    });
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    resetForm();
  }

  function togglePermission(key: string) {
    setForm(current => ({
      ...current,
      permissions: current.permissions.includes(key)
        ? current.permissions.filter(item => item !== key)
        : [...current.permissions, key],
    }));
  }

  async function saveRole(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        roleKey: form.roleKey.trim(),
        name: { vi: form.nameVi || form.roleKey, en: form.nameEn || form.roleKey },
        enabled: form.enabled,
        permissions: normalizePermissions(form.permissions),
      };
      if (editingId) {
        await platformApi.updateRole(editingId, payload);
        setToast({ msg: 'Đã cập nhật role', type: 'success' });
      } else {
        await platformApi.createRole(payload);
        setToast({ msg: 'Đã tạo role', type: 'success' });
      }
      closeForm();
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không lưu được role', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function toggleRoleEnabled(role: PlatformRole) {
    try {
      await platformApi.updateRole(role.id, { enabled: !role.enabled });
      setToast({ msg: role.enabled ? 'Đã tắt role' : 'Đã bật role', type: 'success' });
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không đổi được trạng thái role', type: 'error' });
    }
  }

  async function deleteRole(id: string) {
    if (!confirm('Xóa role này? User đang dùng role này có thể bị mất quyền sau lần đăng nhập/token mới.')) return;
    try {
      await platformApi.deleteRole(id);
      setToast({ msg: 'Đã xóa role', type: 'success' });
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không xóa được role', type: 'error' });
    }
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-950">Roles & quyền</h1>
          <p className="mt-2 text-slate-500">CRUD role template cấp platform, gán permission bằng checkbox.</p>
        </div>
        <Button type="button" onClick={showForm ? closeForm : openCreateForm}>
          {showForm ? 'Ẩn form' : 'Tạo role'}
        </Button>
      </div>

      {showForm && (
        <Card>
          <CardHeader><CardTitle>{editingId ? 'Sửa role' : 'Tạo role'}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={saveRole} className="space-y-5">
              <div className="grid gap-3 md:grid-cols-4">
                <Input
                  value={form.roleKey}
                  onChange={e => setForm({ ...form, roleKey: e.target.value })}
                  placeholder="role_key"
                  required
                />
                <Input
                  value={form.nameVi}
                  onChange={e => setForm({ ...form, nameVi: e.target.value })}
                  placeholder="Tên VI"
                />
                <Input
                  value={form.nameEn}
                  onChange={e => setForm({ ...form, nameEn: e.target.value })}
                  placeholder="Tên EN"
                />
                <label className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={e => setForm({ ...form, enabled: e.target.checked })}
                  />
                  Đang bật
                </label>
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {Object.entries(groupedPermissions).map(([group, items]) => (
                  <div key={group} className="rounded-xl border border-slate-200 p-4">
                    <p className="mb-3 font-semibold text-slate-900">{group}</p>
                    <div className="space-y-2">
                      {items.map(item => (
                        <label key={item.key} className="flex items-center gap-2 text-sm text-slate-600">
                          <input type="checkbox" checked={form.permissions.includes(item.key)} onChange={() => togglePermission(item.key)} />
                          {item.key}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={closeForm}>Hủy</Button>
                <Button type="submit" loading={saving}>{editingId ? 'Lưu thay đổi' : 'Tạo role'}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Danh sách roles</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {roles.map(role => (
            <div key={role.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-950">{pickText(role.name)}</p>
                  <p className="text-sm text-slate-500">{role.roleKey}{role.hotelId ? ` · ${role.hotelId}` : ' · global'}</p>
                </div>
                <div className="flex gap-2">
                  <Badge variant={role.enabled ? 'success' : 'gray'}>{role.enabled ? 'enabled' : 'disabled'}</Badge>
                  <Button variant="outline" size="sm" onClick={() => toggleRoleEnabled(role)}>
                    {role.enabled ? 'Tắt' : 'Bật'}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => openEditForm(role)}>Sửa</Button>
                  <Button variant="destructive" size="sm" onClick={() => deleteRole(role.id)}>Xóa</Button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {normalizePermissions(role.permissions).map(permission => <Badge key={permission} variant="gray">{permission}</Badge>)}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
