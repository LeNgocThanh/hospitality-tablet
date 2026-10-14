'use client';

import { PlatformSidebar } from '@/components/PlatformSidebar';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex">
        <PlatformSidebar />
        <main className="min-h-screen flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
