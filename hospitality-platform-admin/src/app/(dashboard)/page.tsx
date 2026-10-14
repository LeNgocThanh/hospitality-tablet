'use client';

import { useEffect, useState } from 'react';
import { platformApi } from '@/api/client';
import type { DepartmentCatalog, Hotel, MiniAppCatalog, PermissionItem, PlatformRole } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, Spinner } from '@/components/ui';

export default function PlatformHomePage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [roles, setRoles] = useState<PlatformRole[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [departments, setDepartments] = useState<DepartmentCatalog[]>([]);
  const [miniApps, setMiniApps] = useState<MiniAppCatalog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const [hotelRes, roleRes, permissionRes, departmentRes, miniAppRes] = await Promise.all([
        platformApi.hotels(),
        platformApi.roles(),
        platformApi.permissions(),
        platformApi.departments(),
        platformApi.miniApps(),
      ]);
      setHotels(hotelRes.data ?? []);
      setRoles(roleRes.data ?? []);
      setPermissions(permissionRes.data ?? []);
      setDepartments(departmentRes.data ?? []);
      setMiniApps(miniAppRes.data ?? []);
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div>
        <p className="text-sm font-medium text-indigo-600">Platform overview</p>
        <h1 className="mt-1 text-3xl font-bold text-slate-950">Quản trị nền tảng</h1>
        <p className="mt-2 text-slate-500">Quản lý user, role, permission và ranh giới cấp hệ thống.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-5">
        <Card><CardContent><p className="text-sm text-slate-500">Khách sạn</p><p className="mt-2 text-3xl font-bold">{hotels.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-slate-500">Roles</p><p className="mt-2 text-3xl font-bold">{roles.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-slate-500">Permissions</p><p className="mt-2 text-3xl font-bold">{permissions.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-slate-500">Departments</p><p className="mt-2 text-3xl font-bold">{departments.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-slate-500">Mini Apps</p><p className="mt-2 text-3xl font-bold">{miniApps.length}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Nguyên tắc phân quyền</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm text-slate-600">
          <p><b>RBAC:</b> role quyết định user được làm hành động gì.</p>
          <p><b>ABAC:</b> hotel membership và department quyết định user được làm trên dữ liệu nào.</p>
          <p><b>Safety:</b> hotel admin không được cấp quyền, role hoặc department lớn hơn phạm vi mình đang có.</p>
        </CardContent>
      </Card>
    </div>
  );
}
