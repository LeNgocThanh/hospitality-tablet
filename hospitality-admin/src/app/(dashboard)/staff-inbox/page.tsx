'use client';

import { useEffect, useMemo, useState } from 'react';
import { hotelApi, staffApi } from '@/api/client';
import type { Hotel, HotelDepartment, LocalizedText } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { RefreshCw, UserCog } from 'lucide-react';

function pickLocalizedText(value: LocalizedText | undefined, lang = 'vi') {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

const SERVICE_STATUSES = ['submitted', 'acknowledged', 'processing', 'sent', 'completed', 'cancelled', 'failed'];
const ORDER_STATUSES = ['submitted', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'];

function formatTime(value?: string) {
  return value ? new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—';
}

function statusVariant(statusGroup?: string, slaState?: string) {
  if (slaState === 'overdue') return 'danger';
  if (slaState === 'warning') return 'warning';
  if (statusGroup === 'ended') return 'gray';
  return 'info';
}

export default function StaffInboxPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [departments, setDepartments] = useState<HotelDepartment[]>([]);
  const [allowedDepartments, setAllowedDepartments] = useState<string[]>(['all']);
  const [department, setDepartment] = useState('all');
  const [statusGroup, setStatusGroup] = useState<'active' | 'ended' | 'all'>('active');
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [statusDraft, setStatusDraft] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { init(); }, []);

  useEffect(() => {
    if (!hotelSlug) return;
    loadHotelContext(hotelSlug);
  }, [hotelSlug]);

  async function init() {
    setLoading(true);
    try {
      const res = await hotelApi.list();
      const rows = Array.isArray(res.data) ? res.data : [];
      setHotels(rows);
      if (rows[0]?.slug) setHotelSlug(rows[0].slug);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được khách sạn', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadHotelContext(slug: string) {
    setLoading(true);
    try {
      const departmentRes = await hotelApi.listHotelDepartments(slug);
      setDepartments(Array.isArray(departmentRes.data) ? departmentRes.data : []);
      setDepartment('all');
      await loadInbox(slug, 'all', statusGroup);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được dữ liệu staff inbox', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function loadInbox(selectedHotelSlug = hotelSlug, selectedDepartment = department, selectedStatusGroup = statusGroup) {
    if (!selectedHotelSlug) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const res = await staffApi.meInbox({ hotelSlug: selectedHotelSlug, department: selectedDepartment, statusGroup: selectedStatusGroup, limit: 80 });
      const rows = Array.isArray(res.data?.items) ? res.data.items : [];
      setItems(rows);
      setStatusDraft(Object.fromEntries(rows.map((item: any) => [item.id, item.status])));
      setAllowedDepartments(Array.isArray(res.data?.filters?.allowedDepartments) ? res.data.filters.allowedDepartments : ['all']);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được staff inbox', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function updateStatus(item: any) {
    const nextStatus = statusDraft[item.id] || item.status;
    const note = noteDraft[item.id]?.trim();
    setUpdatingId(item.id);
    try {
      if (item.type === 'service_submission') {
        await staffApi.meUpdateServiceStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      } else {
        await staffApi.meUpdateFoodOrderStatus(item.sourceId, { hotelSlug, status: nextStatus, note: note || undefined });
      }
      setToast({ msg: 'Đã cập nhật trạng thái', type: 'success' });
      setNoteDraft(prev => ({ ...prev, [item.id]: '' }));
      await loadInbox();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Lỗi cập nhật trạng thái', type: 'error' });
    } finally {
      setUpdatingId(null);
    }
  }

  const counts = useMemo(() => {
    return items.reduce<Record<string, number>>((acc, item) => {
      acc[item.type] = (acc[item.type] ?? 0) + 1;
      if (item.sla?.state === 'overdue') acc.overdue = (acc.overdue ?? 0) + 1;
      if (item.sla?.state === 'warning') acc.warning = (acc.warning ?? 0) + 1;
      return acc;
    }, {});
  }, [items]);
  const departmentOptions = useMemo(() => {
    const canSeeAll = allowedDepartments.includes('all');
    const seen = new Set(['all']);
    const rows = departments
      .filter(item => item.enabled)
      .filter(item => canSeeAll || allowedDepartments.includes(item.departmentKey))
      .map(item => ({ value: item.departmentKey, label: `${item.icon ? `${item.icon} ` : ''}${pickLocalizedText(item.name) || item.departmentKey}` }))
      .filter(item => {
        if (!item.value || seen.has(item.value)) return false;
        seen.add(item.value);
        return true;
      });
    return [{ value: 'all', label: 'Tất cả bộ phận' }, ...rows];
  }, [allowedDepartments, departments]);

  if (loading && hotels.length === 0) return <div className="flex h-96 items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <UserCog className="h-6 w-6 text-indigo-600" />
            Staff Inbox
          </h1>
          <p className="mt-1 text-gray-500">Màn hình xử lý nhẹ cho nhân viên bằng user login, quyền và bộ phận trong membership.</p>
        </div>
        <Button type="button" variant="outline" onClick={() => loadInbox()} disabled={!hotelSlug}>
          <RefreshCw className="h-4 w-4" /> Làm mới
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div>
            <Label>Khách sạn</Label>
            <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)}>
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
          </div>
          <div>
            <Label>Bộ phận</Label>
            <Select value={department} onChange={e => setDepartment(e.target.value)}>
              {departmentOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </div>
          <div>
            <Label>Nhóm trạng thái</Label>
            <div className="flex gap-2">
              <Select value={statusGroup} onChange={e => setStatusGroup(e.target.value as any)}>
                <option value="active">Đang xử lý</option>
                <option value="ended">Đã kết thúc</option>
                <option value="all">Tất cả</option>
              </Select>
              <Button type="button" onClick={() => loadInbox()} disabled={!hotelSlug}>Lọc</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-4">
        <Card><CardContent><p className="text-sm text-gray-500">Tổng việc</p><p className="mt-1 text-2xl font-bold">{items.length}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Dịch vụ</p><p className="mt-1 text-2xl font-bold">{counts.service_submission ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Đặt món</p><p className="mt-1 text-2xl font-bold">{counts.food_order ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-sm text-gray-500">Sắp/quá hạn</p><p className="mt-1 text-2xl font-bold text-amber-600">{(counts.warning ?? 0) + (counts.overdue ?? 0)}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Danh sách việc cần xử lý</CardTitle></CardHeader>
        <CardContent>
          {loading ? <div className="flex justify-center py-10"><Spinner /></div> : items.length === 0 ? <Empty message="Không có việc phù hợp" /> : (
            <div className="space-y-3">
              {items.map(item => {
                // `draft`: order đầu của bàn chưa mở (T2); chọn `submitted` để xác nhận.
                const statuses = item.type === 'food_order' ? (item.status === 'draft' ? ['draft', ...ORDER_STATUSES] : ORDER_STATUSES) : SERVICE_STATUSES;
                const terminal = ['completed', 'cancelled'].includes(item.status);
                const itemDepartments = Array.from(new Set<string>((Array.isArray(item.departments) && item.departments.length ? item.departments : [item.department].filter(Boolean)).map(String)));
                return (
                  <div key={item.id} className="rounded-xl border border-gray-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-gray-900">{item.title}</p>
                          <Badge variant={item.type === 'food_order' ? 'success' : 'info'}>{item.type === 'food_order' ? 'Đặt món' : 'Dịch vụ'}</Badge>
                          {itemDepartments.map((departmentKey: string) => (
                            <Badge key={`department-${departmentKey}`} variant="gray">
                              {departmentOptions.find(row => row.value === departmentKey)?.label ?? departmentKey}
                            </Badge>
                          ))}
                          <Badge variant={statusVariant(item.statusGroup, item.sla?.state) as any}>
                            {item.sla?.state === 'overdue' ? 'Quá hạn' : item.sla?.state === 'warning' ? 'Sắp tới hạn' : item.type === 'food_order' && item.status === 'draft' ? 'Chờ xác nhận bàn' : item.status}
                          </Badge>
                        </div>
                        <p className="mt-1 text-sm text-gray-600">{item.summary || '—'}</p>
                        <p className="mt-1 text-xs text-gray-400">
                          {formatTime(item.createdAt)} · Nguồn: {item.sourceApiKeyLabel ?? '—'} · Session: {item.sessionId ?? '—'}
                        </p>
                        {item.sla?.dueAt && (
                          <p className="mt-1 text-xs text-amber-600">Hạn xử lý: {formatTime(item.sla.dueAt)} · còn {item.sla.minutesLeft} phút</p>
                        )}
                      </div>
                      <div className="grid min-w-[360px] grid-cols-[150px_minmax(0,1fr)_auto] gap-2">
                        <Select
                          value={statusDraft[item.id] ?? item.status}
                          onChange={e => setStatusDraft(prev => ({ ...prev, [item.id]: e.target.value }))}
                          disabled={terminal}
                        >
                          {statuses.map(status => <option key={status} value={status}>{status}</option>)}
                        </Select>
                        <Input
                          placeholder="Ghi chú xử lý..."
                          value={noteDraft[item.id] ?? ''}
                          onChange={e => setNoteDraft(prev => ({ ...prev, [item.id]: e.target.value }))}
                          disabled={terminal}
                        />
                        <Button
                          size="sm"
                          onClick={() => updateStatus(item)}
                          loading={updatingId === item.id}
                          disabled={terminal || !hotelSlug}
                        >
                          Cập nhật
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
