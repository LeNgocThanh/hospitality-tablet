'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import { Building2, GitBranch, Grid2X2, KeyRound, LayoutDashboard, LogOut, Puzzle, ShieldCheck, UsersRound } from 'lucide-react';

const items = [
  { href: '/', label: 'Tổng quan', icon: LayoutDashboard },
  { href: '/users', label: 'Users', icon: UsersRound },
  { href: '/roles', label: 'Roles & quyền', icon: ShieldCheck },
  { href: '/departments', label: 'Departments', icon: Grid2X2 },
  { href: '/statuses', label: 'Statuses', icon: GitBranch },
  { href: '/mini-apps', label: 'Mini Apps', icon: Puzzle },
  { href: '/hotels', label: 'Khách sạn', icon: Building2 },
  { href: '/permissions', label: 'Permission catalog', icon: KeyRound },
];

export function PlatformSidebar() {
  const pathname = usePathname();
  const router = useRouter();

  function logout() {
    Cookies.remove('platform_access_token');
    Cookies.remove('platform_refresh_token');
    Cookies.remove('admin_token');
    router.push('/login');
  }

  return (
    <aside className="flex h-screen w-72 flex-col border-r border-slate-200 bg-slate-950 text-white">
      <div className="border-b border-white/10 p-6">
        <p className="text-xs uppercase tracking-[0.28em] text-indigo-300">Hospitality</p>
        <h1 className="mt-2 text-xl font-bold">Platform Admin</h1>
        <p className="mt-1 text-sm text-slate-400">Identity, RBAC, catalogs</p>
      </div>
      <nav className="flex-1 space-y-1 p-4">
        {items.map(item => {
          const Icon = item.icon;
          const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm transition ${active ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-white/10 p-4">
        <button onClick={logout} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm text-slate-300 hover:bg-white/10 hover:text-white">
          <LogOut className="h-4 w-4" />
          Đăng xuất
        </button>
      </div>
    </aside>
  );
}
