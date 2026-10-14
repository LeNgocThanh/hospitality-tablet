'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { authApi, hotelApi, notificationApi, type AdminActor, type AppNotification } from '@/api/client';
import { Bell, ChevronDown, LogOut, UserRound } from 'lucide-react';
import { Badge, Select } from '@/components/ui';
import { formatDate } from '@/lib/utils';

const TEXT = {
  hello: 'Xin ch\u00e0o',
  account: 'T\u00e0i kho\u1ea3n',
  logout: '\u0110\u0103ng xu\u1ea5t',
  newNotifications: 'Th\u00f4ng b\u00e1o m\u1edbi',
  unread: 'ch\u01b0a \u0111\u1ecdc',
  urgent: 'kh\u1ea9n c\u1ea5p',
  viewAll: 'Xem t\u1ea5t c\u1ea3',
  noUnread: 'Kh\u00f4ng c\u00f3 th\u00f4ng b\u00e1o ch\u01b0a \u0111\u1ecdc.',
};

export function AdminHeader() {
  const [actor, setActor] = useState<AdminActor | null>(null);
  const [hotels, setHotels] = useState<Array<{ slug: string; name: string }>>([]);
  const [hotelId, setHotelId] = useState('');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');

  useEffect(() => { init(); }, []);
  useEffect(() => {
    if (!hotelId) return;
    loadNotifications(hotelId);
    const timer = window.setInterval(() => loadNotifications(hotelId), 45000);
    return () => window.clearInterval(timer);
  }, [hotelId]);

  async function init() {
    try {
      const [meRes, hotelRes, profileRes] = await Promise.all([
        authApi.me().catch(() => ({ data: null })),
        hotelApi.list().catch(() => ({ data: [] })),
        authApi.profile().catch(() => null),
      ]);
      setActor(meRes.data);
      setAvatarUrl(profileRes?.data?.profile?.avatarUrl ?? '');
      const rows = Array.isArray(hotelRes.data) ? hotelRes.data : [];
      setHotels(rows);
      setHotelId(current => current || rows[0]?.slug || '');
    } catch {
      setActor(null);
    }
  }

  async function loadNotifications(nextHotelId: string) {
    try {
      const [countRes, listRes] = await Promise.all([
        notificationApi.unreadCount(nextHotelId),
        notificationApi.list({ hotelId: nextHotelId, status: 'unread', limit: 5 }),
      ]);
      setUnread(countRes.data.count ?? 0);
      setNotifications(listRes.data.items ?? []);
    } catch {
      setUnread(0);
      setNotifications([]);
    }
  }

  function logout() {
    localStorage.removeItem('admin_token');
    localStorage.removeItem('admin_refresh_token');
    window.location.href = '/login';
  }

  const urgentCount = useMemo(() => notifications.filter(item => item.priority === 'urgent').length, [notifications]);

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="flex h-16 items-center justify-between gap-4 px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar avatarUrl={avatarUrl} name={actorName(actor)} />
          <div className="min-w-0">
            <p className="text-sm text-gray-500">{TEXT.hello}</p>
            <h2 className="truncate text-base font-semibold text-gray-900">{actorName(actor)}</h2>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {hotels.length > 0 && (
            <Select value={hotelId} onChange={event => setHotelId(event.target.value)} className="w-56">
              {hotels.map(hotel => <option key={hotel.slug} value={hotel.slug}>{hotel.name}</option>)}
            </Select>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpen(value => !value)}
              className="relative inline-flex h-10 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50"
            >
              <Bell className="h-4 w-4" />
              <span>Notifications</span>
              {unread > 0 && (
                <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              )}
              <ChevronDown className="h-3 w-3 text-gray-400" />
            </button>

            {open && (
              <div className="absolute right-0 mt-2 w-96 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                  <div>
                    <p className="font-semibold text-gray-900">{TEXT.newNotifications}</p>
                    <p className="text-xs text-gray-500">{unread} {TEXT.unread}{urgentCount ? ` · ${urgentCount} ${TEXT.urgent}` : ''}</p>
                  </div>
                  <Link href="/notifications" onClick={() => setOpen(false)} className="text-sm font-medium text-indigo-600 hover:text-indigo-700">
                    {TEXT.viewAll}
                  </Link>
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {!notifications.length ? (
                    <p className="px-4 py-8 text-center text-sm text-gray-500">{TEXT.noUnread}</p>
                  ) : notifications.map(item => (
                    <Link
                      key={item.id}
                      href={item.actionUrl || '/notifications'}
                      onClick={() => setOpen(false)}
                      className="block border-b border-gray-100 px-4 py-3 hover:bg-gray-50"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-medium text-gray-900">{item.title}</p>
                        <Badge variant={item.priority === 'urgent' ? 'danger' : 'info'}>{item.priority}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-gray-600">{item.body}</p>
                      <p className="mt-1 text-[11px] text-gray-400">{formatDate(item.createdAt)}</p>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setAccountOpen(value => !value)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50"
            >
              <UserRound className="h-4 w-4" />
              <span>{TEXT.account}</span>
              <ChevronDown className="h-3 w-3 text-gray-400" />
            </button>
            {accountOpen && (
              <div className="absolute right-0 mt-2 w-48 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl">
                <Link
                  href="/account"
                  onClick={() => setAccountOpen(false)}
                  className="flex items-center gap-2 px-4 py-3 text-sm text-gray-700 hover:bg-gray-50"
                >
                  <UserRound className="h-4 w-4" /> {TEXT.account}
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-red-600 hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" /> {TEXT.logout}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

function actorName(actor: AdminActor | null) {
  if (!actor) return 'Hospitality AI';
  if (actor.type === 'env_admin' || actor.role === 'admin') return 'Env admin';
  return actor.username || actor.email || actor.userId || 'Hotel user';
}

function Avatar({ avatarUrl, name }: { avatarUrl?: string; name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || 'U';
  if (avatarUrl) {
    return <img src={avatarUrl} alt="Avatar" className="h-10 w-10 rounded-xl object-cover ring-2 ring-indigo-100" />;
  }
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-sm font-bold text-indigo-700 ring-2 ring-indigo-100">
      {initial}
    </div>
  );
}
