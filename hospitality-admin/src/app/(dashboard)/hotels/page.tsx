'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { hotelApi } from '@/api/client';
import type { Hotel } from '@/types';
import {
  Card, CardContent,
  Badge, Empty, Spinner,
} from '@/components/ui';
import { Building2, ChevronRight } from 'lucide-react';
import { formatDate } from '@/lib/utils';

export default function HotelsPage() {
  const router = useRouter();
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { load(); }, []);

  async function load() {
    try {
      const res = await hotelApi.list();
      setHotels(res.data);
    } catch {
      router.push('/login');
    } finally {
      setLoading(false);
    }
  }

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Spinner />
    </div>
  );

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Khách sạn</h1>
          <p className="text-gray-500 text-sm mt-0.5">
            {hotels.length} khách sạn đang hoạt động. Tạo, sửa và ẩn khách sạn được quản lý trong Platform App.
          </p>
        </div>
      </div>

      {hotels.length === 0 ? (
        <Card><CardContent><Empty message="Chưa có khách sạn nào" /></CardContent></Card>
      ) : (
        <div className="grid gap-4">
          {hotels.map(hotel => (
            <Card
              key={hotel.id}
              className="hover:border-indigo-200 transition-colors cursor-pointer"
              onClick={() => router.push(`/hotels/${hotel.slug}`)}
            >
              <CardContent className="flex items-center gap-4 py-4">
                <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5 text-indigo-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-gray-900">{hotel.name}</p>
                    <Badge variant={hotel.isActive ? 'success' : 'gray'}>
                      {hotel.isActive ? 'Hoạt động' : 'Tắt'}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 mt-1">
                    <span className="text-xs text-gray-400 font-mono">{hotel.slug}</span>
                    {hotel.address && <span className="text-xs text-gray-400">📍 {hotel.address}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-400 shrink-0">
                  <span className="flex items-center gap-1">
                    {hotel.supportedLangs?.join(', ') || 'vi, en'}
                  </span>
                  <span className="text-gray-200">|</span>
                  <span>{formatDate(hotel.createdAt)}</span>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
