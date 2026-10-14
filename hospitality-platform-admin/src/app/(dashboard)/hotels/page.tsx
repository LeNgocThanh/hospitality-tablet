'use client';

import { useEffect, useState } from 'react';
import { platformApi } from '@/api/client';
import type { Hotel } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Spinner, Toast } from '@/components/ui';

type HotelForm = {
  slug: string;
  name: string;
  address: string;
  phone: string;
  email: string;
};

const emptyForm: HotelForm = {
  slug: '',
  name: '',
  address: '',
  phone: '',
  email: '',
};

export default function PlatformHotelsPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [form, setForm] = useState<HotelForm>(emptyForm);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    try {
      const res = await platformApi.hotels();
      setHotels(res.data ?? []);
    } finally {
      setLoading(false);
    }
  }

  function resetForm() {
    setEditingSlug(null);
    setForm(emptyForm);
  }

  function editHotel(hotel: Hotel) {
    setEditingSlug(hotel.slug);
    setForm({
      slug: hotel.slug,
      name: hotel.name ?? '',
      address: hotel.address ?? '',
      phone: hotel.phone ?? '',
      email: hotel.email ?? '',
    });
  }

  async function saveHotel(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        address: form.address.trim() || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
      };
      if (editingSlug) {
        await platformApi.updateHotel(editingSlug, payload);
        setToast({ msg: 'Đã cập nhật khách sạn', type: 'success' });
      } else {
        await platformApi.createHotel({ ...payload, slug: form.slug.trim() });
        setToast({ msg: 'Đã tạo khách sạn', type: 'success' });
      }
      resetForm();
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không lưu được khách sạn', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function softDeleteHotel(slug: string) {
    if (!confirm('Ẩn khách sạn này? Dữ liệu vẫn được giữ lại và có thể khôi phục.')) return;
    try {
      await platformApi.deleteHotel(slug);
      setToast({ msg: 'Đã ẩn khách sạn', type: 'success' });
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không ẩn được khách sạn', type: 'error' });
    }
  }

  async function restoreHotel(slug: string) {
    try {
      await platformApi.updateHotel(slug, { isActive: true });
      setToast({ msg: 'Đã khôi phục khách sạn', type: 'success' });
      await load();
    } catch (err: any) {
      setToast({ msg: err.response?.data?.message ?? 'Không khôi phục được khách sạn', type: 'error' });
    }
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-950">Khách sạn</h1>
        <p className="mt-2 text-slate-500">Platform App quản lý tạo, sửa và ẩn khách sạn. Hospitality Admin chỉ còn cấu hình vận hành và API key.</p>
      </div>

      <Card>
        <CardHeader><CardTitle>{editingSlug ? 'Sửa khách sạn' : 'Tạo khách sạn mới'}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={saveHotel} className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Slug *</Label>
              <Input
                value={form.slug}
                onChange={e => setForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/\s/g, '-') }))}
                placeholder="grand-palace-hanoi"
                disabled={!!editingSlug}
                required
              />
              <p className="text-xs text-slate-400">Slug là hotelId, không đổi sau khi tạo.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Tên khách sạn *</Label>
              <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label>Địa chỉ</Label>
              <Input value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label>Điện thoại</Label>
              <Input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
            </div>
            <div className="space-y-1.5 md:col-span-2">
              <Label>Email</Label>
              <Input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
            </div>
            <div className="flex justify-end gap-2 md:col-span-2">
              {editingSlug && <Button type="button" variant="outline" onClick={resetForm}>Hủy</Button>}
              <Button type="submit" loading={saving}>{editingSlug ? 'Lưu thay đổi' : 'Tạo khách sạn'}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Danh sách khách sạn</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          {hotels.length === 0 ? <Empty message="Chưa có khách sạn nào" /> : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-3">Tên</th>
                  <th>Slug</th>
                  <th>Liên hệ</th>
                  <th>Trạng thái</th>
                  <th className="text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {hotels.map(hotel => (
                  <tr key={hotel.slug} className="border-b last:border-0">
                    <td className="py-3 font-medium text-slate-950">
                      <div>{hotel.name}</div>
                      {hotel.address && <div className="mt-1 text-xs font-normal text-slate-500">{hotel.address}</div>}
                    </td>
                    <td className="font-mono text-xs text-slate-500">{hotel.slug}</td>
                    <td className="text-slate-500">
                      <div>{hotel.phone || '—'}</div>
                      <div className="text-xs">{hotel.email || '—'}</div>
                    </td>
                    <td><Badge variant={hotel.isActive ? 'success' : 'gray'}>{hotel.isActive ? 'Đang hoạt động' : 'Đã ẩn'}</Badge></td>
                    <td>
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => editHotel(hotel)}>Sửa</Button>
                        {hotel.isActive ? (
                          <Button type="button" variant="destructive" size="sm" onClick={() => softDeleteHotel(hotel.slug)}>Ẩn</Button>
                        ) : (
                          <Button type="button" variant="success" size="sm" onClick={() => restoreHotel(hotel.slug)}>Khôi phục</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
