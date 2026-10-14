'use client';

import { useEffect, useMemo, useState } from 'react';
import { platformApi } from '@/api/client';
import type { PermissionItem } from '@/types';
import { Badge, Card, CardContent, CardHeader, CardTitle, Spinner } from '@/components/ui';

const LEGACY_PERMISSION_ALIASES: Record<string, string> = {
  'order:create': 'miniapp:food_order:create',
  'order:read': 'miniapp:food_order:read',
  'order:status:update': 'miniapp:food_order:status:update',
  'order:payment:update': 'miniapp:food_order:payment:update',
};

function normalizePermissionKey(key: string) {
  return LEGACY_PERMISSION_ALIASES[key] ?? key;
}

function normalizePermission(item: PermissionItem): PermissionItem {
  const key = normalizePermissionKey(item.key);
  return {
    ...item,
    key,
    group: key.split(':')[0],
    action: key.split(':').slice(1).join(':'),
  };
}

export default function PermissionsPage() {
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  const grouped = useMemo(() => {
    return permissions.reduce<Record<string, PermissionItem[]>>((acc, item) => {
      acc[item.group] = [...(acc[item.group] ?? []), item];
      return acc;
    }, {});
  }, [permissions]);

  async function load() {
    setLoading(true);
    try {
      const res = await platformApi.permissions();
      const unique = new Map<string, PermissionItem>();
      for (const item of (res.data ?? []) as PermissionItem[]) {
        const normalized = normalizePermission(item);
        unique.set(normalized.key, normalized);
      }
      setPermissions([...unique.values()].sort((a, b) => a.key.localeCompare(b.key)));
    } finally {
      setLoading(false);
    }
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-950">Permission catalog</h1>
        <p className="mt-2 text-slate-500">Danh sách quyền backend đang hiểu. Role chỉ nên chọn từ danh sách này.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(grouped).map(([group, items]) => (
          <Card key={group}>
            <CardHeader><CardTitle>{group}</CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {items.map(item => <Badge key={item.key} variant="info">{item.key}</Badge>)}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
