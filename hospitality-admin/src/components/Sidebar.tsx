'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { authApi, hotelApi, notificationApi, type AdminActor } from '@/api/client';
import { cn } from '@/lib/utils';
import {
  Hotel, BarChart3, Webhook, Clapperboard, BookOpen, MessageSquare, Settings,
  LogOut, Activity, ChevronRight, ClipboardList, Utensils, History, BookMarked, UserCog, Route, FlaskConical, Inbox, UserRound, Bell, WashingMachine, CreditCard, CarFront,
  Wrench, Search, Receipt,
} from 'lucide-react';

const NAV = [
  {
    label: 'Khách & hội thoại',
    items: [
      { href: '/conversations', icon: MessageSquare, label: 'Hội thoại', permissions: ['analytics:read'] },
      { href: '/guest-inbox', icon: Inbox, label: 'Guest Inbox', permissions: ['hotel:read', 'service:read', 'miniapp:food_order:read'] },
      { href: '/guest-journeys', icon: Route, label: 'Guest Journey', permissions: ['analytics:read', 'service:read'] },
    ],
  },
  {
    label: 'Tri thức & tự động hóa',
    items: [
      { href: '/knowledge', icon: BookOpen, label: 'Guest RAG', permissions: ['knowledge:read'] },
      { href: '/internal-knowledge', icon: BookMarked, label: 'Internal RAG', permissions: ['internal_knowledge:read'] },
      { href: '/internal-wiki', icon: BookOpen, label: 'Wiki nội bộ', permissions: ['internal_knowledge:read'] },
      { href: '/wiki-quality', icon: BookMarked, label: 'Wiki Quality', permissions: ['internal_knowledge:read'] },
      { href: '/scenarios', icon: Clapperboard, label: 'Kịch bản', permissions: ['scenario:read'] },
      { href: '/signage', icon: Clapperboard, label: 'Màn hình chờ', permissions: ['hotel:read'] },
      { href: '/routing-tests', icon: FlaskConical, label: 'Routing Tests', permissions: ['scenario:read'] },
      { href: '/bot-quality', icon: FlaskConical, label: 'Bot Quality', permissions: ['analytics:read'] },
      { href: '/live-apis', icon: Settings, label: 'Live APIs', permissions: ['live_api:read'] },
    ],
  },
  {
    label: 'Vận hành',
    items: [
      { href: '/service-submissions', icon: ClipboardList, label: 'Đăng ký dịch vụ', permissions: ['service:read'] },
      { href: '/service-audit', icon: History, label: 'Audit dịch vụ', permissions: ['service:read'] },
      { href: '/supervisor', icon: Activity, label: 'Supervisor', permissions: ['service:read'] },
      { href: '/staff-inbox', icon: UserCog, label: 'Staff Inbox', permissions: ['service:read', 'miniapp:food_order:read'] },
      { href: '/operations-reports', icon: BarChart3, label: 'Báo cáo vận hành', permissions: ['analytics:read', 'service:read'] },
      { href: '/expense-approvals', icon: CreditCard, label: 'Duyệt chi phí', permissions: ['expense_approval:read'] },
      { href: '/notifications', icon: Bell, label: 'Notifications', permissions: ['notification:read'] },
    ],
  },
  {
    label: 'Mini app',
    items: [
      { href: '/restaurant', icon: Utensils, label: 'Nhà hàng', permissions: ['miniapp:food_order:read', 'miniapp:food_order:manage'] },
      { href: '/laundry', icon: WashingMachine, label: 'Giặt là', permissions: ['miniapp:laundry:read', 'miniapp:laundry:manage'] },
      { href: '/room-charges', icon: Receipt, label: 'Khoản ghi phòng', permissions: ['billing:read'] },
      { href: '/transport', icon: CarFront, label: 'Đặt xe', permissions: ['miniapp:transport:read', 'miniapp:transport:manage'] },
      { href: '/maintenance', icon: Wrench, label: 'Bảo trì', permissions: ['miniapp:maintenance:read', 'miniapp:maintenance:manage'] },
      { href: '/lost-found', icon: Search, label: 'Lost & Found', permissions: ['miniapp:lost_found:read', 'miniapp:lost_found:manage'] },
    ],
  },
  {
    label: 'Cấu hình',
    items: [
      { href: '/hotels', icon: Hotel, label: 'Khách sạn' },
      { href: '/catalogs', icon: BookMarked, label: 'Catalog gốc', permissions: ['catalog:manage', 'platform:manage'] },
      { href: '/webhooks', icon: Webhook, label: 'Webhooks', permissions: ['webhook:read'] },
      { href: '/analytics', icon: BarChart3, label: 'Thống kê', permissions: ['analytics:read'] },
    ],
  },
];

export function Sidebar() {
  const path = usePathname();
  const [actor, setActor] = useState<AdminActor | null>(null);
  const [unread, setUnread] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState('');

  useEffect(() => {
    authApi.me()
      .then(res => {
        setActor(res.data);
        loadUnreadCount().then(count => setUnread(count));
        authApi.profile()
          .then(profileRes => setAvatarUrl(profileRes.data.profile?.avatarUrl ?? ''))
          .catch(() => setAvatarUrl(''));
      })
      .catch(() => setActor(null));
  }, []);

  const visibleGroups = useMemo(() => NAV
    .map(group => ({ ...group, items: group.items.filter(item => canSee(item.permissions, actor)) }))
    .filter(group => group.items.length > 0), [actor]);

  function logout() {
    localStorage.removeItem('admin_token');
    localStorage.removeItem('admin_refresh_token');
    window.location.href = '/login';
  }

  return (
    <aside className="fixed inset-y-0 left-0 w-60 bg-gray-900 flex max-h-screen flex-col overflow-hidden">
      {/* Logo */}
      <div className="shrink-0 px-6 py-5 border-b border-gray-800">
        <div className="flex items-center gap-3">
          <Avatar avatarUrl={avatarUrl} name={actorLabel(actor)} fallbackIcon={<Activity className="w-4 h-4 text-white" />} />
          <div>
            <p className="text-white font-semibold text-sm">VBot Admin</p>
            <p className="text-gray-500 text-xs">{actorLabel(actor)}</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="scrollbar-hidden min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {visibleGroups.map(group => (
          <div key={group.label} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{group.label}</p>
            {group.items.map(({ href, icon: Icon, label }) => {
              const active = path.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors',
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-gray-400 hover:bg-gray-800 hover:text-white',
                  )}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{label}</span>
                  {href === '/notifications' && unread > 0 && (
                    <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>
                  )}
                  {active && <ChevronRight className="w-3 h-3 opacity-60" />}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="relative shrink-0 px-3 py-4 border-t border-gray-800">
        {accountOpen && (
          <div className="absolute bottom-full left-3 right-3 mb-2 overflow-hidden rounded-xl border border-gray-700 bg-gray-900 shadow-xl">
            <Link
              href="/account"
              onClick={() => setAccountOpen(false)}
              className="flex items-center gap-3 px-3 py-2.5 text-sm text-gray-300 hover:bg-gray-800 hover:text-white"
            >
              <UserRound className="w-4 h-4" />
              Tài khoản
            </Link>
            <button
              onClick={logout}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-red-300 hover:bg-red-950/40 hover:text-red-100"
            >
              <LogOut className="w-4 h-4" />
              Đăng xuất
            </button>
          </div>
        )}
        <button
          onClick={() => setAccountOpen(value => !value)}
          className={cn(
            'flex w-full items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors',
            path.startsWith('/account')
              ? 'bg-indigo-600 text-white'
              : 'text-gray-400 hover:bg-gray-800 hover:text-white',
          )}
        >
          <Avatar avatarUrl={avatarUrl} name={actorLabel(actor)} small />
          <span className="flex-1 text-left">Tài khoản</span>
          <ChevronRight className={cn('w-3 h-3 opacity-60 transition-transform', accountOpen && '-rotate-90')} />
        </button>
      </div>
    </aside>
  );
}

async function loadUnreadCount() {
  try {
    const hotels = await hotelApi.list();
    const hotelId = hotels.data?.[0]?.slug;
    if (!hotelId) return 0;
    const res = await notificationApi.unreadCount(hotelId);
    return res.data.count;
  } catch {
    return 0;
  }
}

function canSee(permissions: string[] | undefined, actor: AdminActor | null) {
  if (!permissions?.length) return true;
  if (!actor) return false;
  if (actor.type === 'env_admin' || actor.role === 'admin') return true;
  const granted = actor.permissions ?? [];
  return permissions.some(permission => granted.includes(permission));
}

function actorLabel(actor: AdminActor | null) {
  if (!actor) return 'Hospitality AI';
  if (actor.type === 'env_admin' || actor.role === 'admin') return 'Env admin';
  return actor.username || actor.email || 'Hotel user';
}

function Avatar({ avatarUrl, name, small, fallbackIcon }: { avatarUrl?: string; name: string; small?: boolean; fallbackIcon?: ReactNode }) {
  const size = small ? 'w-4 h-4 rounded-full text-[10px]' : 'w-8 h-8 rounded-lg text-xs';
  const initial = name.trim().charAt(0).toUpperCase() || 'U';
  if (avatarUrl) {
    return <img src={avatarUrl} alt="Avatar" className={`${size} shrink-0 object-cover`} />;
  }
  return (
    <div className={`${size} flex shrink-0 items-center justify-center bg-indigo-500 font-bold text-white`}>
      {fallbackIcon ?? initial}
    </div>
  );
}

