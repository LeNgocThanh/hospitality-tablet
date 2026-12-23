'use client';
import { useEffect, useState } from 'react';
import { hotelApi, roomChargesApi } from '@/api/client';
import type { Hotel } from '@/types';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Select, Spinner, Toast } from '@/components/ui';
import { Receipt, RefreshCw } from 'lucide-react';

type OpenRoomCharge = { targetType: string; targetId: string; targetCode?: string; roomNumber: string; currency: string; amount: number; firstChargedAt: string };
type RoomChargeGroup = { roomNumber: string; currency: string; total: number; items: OpenRoomCharge[] };

const METHODS = [
  { value: 'cash', label: 'Tiền mặt' },
  { value: 'card', label: 'Thẻ' },
  { value: 'bank_transfer', label: 'Chuyển khoản' },
  { value: 'qr', label: 'QR' },
  { value: 'other', label: 'Khác' },
];

const TARGET_LABEL: Record<string, string> = { laundry_order: 'Giặt là', transport_request: 'Đặt xe' };

const ERRORS: Record<string, string> = {
  NO_OPEN_ROOM_CHARGE: 'Phòng này không còn khoản nào.',
  PAYMENT_ALREADY_RECORDED: 'Mã giao dịch này đã được ghi.',
};

function money(value: number, currency = 'VND') {
  return `${Number(value ?? 0).toLocaleString('vi-VN')} ${currency}`;
}

/**
 * Khoản ghi vào phòng còn chờ thu (đợt 2b, Q35). Lễ tân thu một lần cho cả phòng lúc khách checkout.
 * Lượt lưu trú/folio để dành cho PMS: hiện gom theo số phòng.
 */
export default function RoomChargesPage() {
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [roomFilter, setRoomFilter] = useState('');
  const [groups, setGroups] = useState<RoomChargeGroup[]>([]);
  const [method, setMethod] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyRoom, setBusyRoom] = useState('');
  const [toast, setToast] = useState<{ msg: string; type?: 'success' | 'error' } | null>(null);

  useEffect(() => {
    hotelApi.list().then(res => {
      const rows = res.data ?? [];
      setHotels(rows);
      setHotelSlug(rows[0]?.slug ?? '');
    }).catch(() => setHotels([]));
  }, []);

  useEffect(() => {
    if (hotelSlug) load();
  }, [hotelSlug]);

  async function load() {
    if (!hotelSlug) return;
    setLoading(true);
    try {
      const res = await roomChargesApi.list(hotelSlug, roomFilter.trim() ? { roomNumber: roomFilter.trim() } : undefined);
      setGroups(res.data ?? []);
    } catch {
      setToast({ msg: 'Không tải được khoản ghi phòng', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function settle(group: RoomChargeGroup) {
    const chosen = method[group.roomNumber] ?? 'cash';
    const label = METHODS.find(item => item.value === chosen)?.label ?? chosen;
    if (!confirm(`Thu ${money(group.total, group.currency)} của phòng ${group.roomNumber} bằng ${label}?`)) return;
    const reference = chosen === 'cash' ? undefined : prompt('Mã tham chiếu nếu có') ?? undefined;
    setBusyRoom(group.roomNumber);
    try {
      await roomChargesApi.settle(hotelSlug, group.roomNumber, { method: chosen, reference: reference || undefined });
      setToast({ msg: `Đã thu khoản ghi phòng ${group.roomNumber}`, type: 'success' });
    } catch (err: any) {
      const code = err?.response?.data?.message;
      const forbidden = err?.response?.status === 403;
      setToast({ msg: forbidden ? 'Tài khoản chưa có quyền thu khoản ghi phòng.' : ERRORS[code] ?? (typeof code === 'string' ? code : 'Không thu được'), type: 'error' });
    } finally {
      setBusyRoom('');
      await load();
    }
  }

  const grandTotal = groups.reduce((sum, group) => sum + group.total, 0);

  return (
    <div className="space-y-6">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Thu ngân / lễ tân</p>
          <h1 className="text-3xl font-bold text-gray-900">Khoản ghi phòng</h1>
          <p className="mt-1 text-sm text-gray-500">Dịch vụ khách chọn ghi vào phòng, thu một lần lúc checkout.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={hotelSlug} onChange={e => setHotelSlug(e.target.value)} className="w-72">
            {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
          </Select>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Receipt className="h-5 w-5" /> Đang chờ thu: {money(grandTotal)}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Input placeholder="Số phòng" value={roomFilter} onChange={e => setRoomFilter(e.target.value)} className="w-48" />
            <Button variant="outline" onClick={load} disabled={!hotelSlug || loading}><RefreshCw className="h-4 w-4" /> Tìm</Button>
          </div>
          {loading ? <Spinner /> : groups.length === 0 ? <Empty message="Không có khoản ghi phòng nào đang mở" /> : (
            <div className="grid gap-4 lg:grid-cols-2">
              {groups.map(group => (
                <div key={group.roomNumber} className="rounded-2xl border bg-white p-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold text-gray-900">Phòng {group.roomNumber}</h2>
                    <span className="text-lg font-semibold">{money(group.total, group.currency)}</span>
                  </div>
                  <div className="mt-3 divide-y rounded-xl border">
                    {group.items.map(item => (
                      <div key={item.targetId} className="flex items-center justify-between p-2 text-sm">
                        <div>
                          <Badge variant="gray">{TARGET_LABEL[item.targetType] ?? item.targetType}</Badge>
                          <span className="ml-2 font-medium">{item.targetCode ?? item.targetId}</span>
                          <p className="text-xs text-gray-500">Ghi lúc {new Date(item.firstChargedAt).toLocaleString('vi-VN')}</p>
                        </div>
                        <span>{money(item.amount, item.currency)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <Select value={method[group.roomNumber] ?? 'cash'} onChange={e => setMethod(current => ({ ...current, [group.roomNumber]: e.target.value }))} className="w-40">
                      {METHODS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </Select>
                    <Button onClick={() => settle(group)} loading={busyRoom === group.roomNumber}>Thu cả phòng</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
