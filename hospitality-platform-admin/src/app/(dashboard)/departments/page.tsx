'use client';

import { useEffect, useState } from 'react';
import { platformApi } from '@/api/client';
import type { DepartmentCatalog } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Spinner } from '@/components/ui';

const EMPTY = {
  departmentKey: '',
  nameVi: '',
  nameEn: '',
  descriptionVi: '',
  descriptionEn: '',
  icon: '',
  color: '#4f46e5',
  priority: 0,
  enabled: true,
};

function pickText(value: any) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

export default function PlatformDepartmentsPage() {
  const [rows, setRows] = useState<DepartmentCatalog[]>([]);
  const [form, setForm] = useState({ ...EMPTY });
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const res = await platformApi.departments();
      setRows(res.data ?? []);
    } finally {
      setLoading(false);
    }
  }

  function edit(item: DepartmentCatalog) {
    setEditingId(item.id);
    setForm({
      departmentKey: item.departmentKey,
      nameVi: typeof item.name === 'object' ? item.name.vi ?? '' : item.name ?? '',
      nameEn: typeof item.name === 'object' ? item.name.en ?? '' : '',
      descriptionVi: typeof item.description === 'object' ? item.description.vi ?? '' : item.description ?? '',
      descriptionEn: typeof item.description === 'object' ? item.description.en ?? '' : '',
      icon: item.icon ?? '',
      color: item.color ?? '#4f46e5',
      priority: item.priority ?? 0,
      enabled: item.enabled !== false,
    });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const payload = {
      departmentKey: form.departmentKey,
      name: { vi: form.nameVi, en: form.nameEn },
      description: { vi: form.descriptionVi, en: form.descriptionEn },
      icon: form.icon,
      color: form.color,
      priority: Number(form.priority ?? 0),
      enabled: form.enabled,
    };
    if (editingId) await platformApi.updateDepartment(editingId, payload);
    else await platformApi.createDepartment(payload);
    setEditingId('');
    setForm({ ...EMPTY });
    await load();
  }

  async function remove(id: string) {
    await platformApi.deleteDepartment(id);
    await load();
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-950">Department Catalog</h1>
        <p className="mt-2 text-slate-500">Bộ phận gốc cấp platform. Hotel admin chỉ áp dụng/override theo khách sạn.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>{editingId ? 'Sửa department' : 'Tạo department'}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={save} className="grid gap-3 md:grid-cols-3">
            <Input value={form.departmentKey} onChange={e => setForm({ ...form, departmentKey: e.target.value })} placeholder="departmentKey" required />
            <Input value={form.nameVi} onChange={e => setForm({ ...form, nameVi: e.target.value })} placeholder="Tên VI" required />
            <Input value={form.nameEn} onChange={e => setForm({ ...form, nameEn: e.target.value })} placeholder="Tên EN" />
            <Input value={form.descriptionVi} onChange={e => setForm({ ...form, descriptionVi: e.target.value })} placeholder="Mô tả VI" />
            <Input value={form.descriptionEn} onChange={e => setForm({ ...form, descriptionEn: e.target.value })} placeholder="Mô tả EN" />
            <Input value={form.icon} onChange={e => setForm({ ...form, icon: e.target.value })} placeholder="Icon" />
            <Input value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} placeholder="Màu" />
            <Input type="number" value={form.priority} onChange={e => setForm({ ...form, priority: Number(e.target.value) })} placeholder="Priority" />
            <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /> Đang bật</label>
            <div className="flex gap-2 md:col-span-3">
              <Button type="submit">{editingId ? 'Lưu thay đổi' : 'Tạo department'}</Button>
              {editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setForm({ ...EMPTY }); }}>Hủy</Button>}
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map(item => (
          <Card key={item.id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-950">{item.icon} {pickText(item.name)}</p>
                  <p className="text-sm text-slate-500">{item.departmentKey} · priority {item.priority}</p>
                  <p className="mt-2 text-sm text-slate-600">{pickText(item.description)}</p>
                </div>
                <Badge variant={item.enabled ? 'success' : 'gray'}>{item.enabled ? 'enabled' : 'disabled'}</Badge>
              </div>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => edit(item)}>Sửa</Button>
                <Button size="sm" variant="outline" onClick={() => remove(item.id)}>Xóa</Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
