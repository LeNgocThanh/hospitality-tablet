import { Sidebar } from '@/components/Sidebar';
import { AdminHeader } from '@/components/AdminHeader';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50">
      <Sidebar />
      <main className="ml-60 min-h-screen">
        <AdminHeader />
        {children}
      </main>
    </div>
  );
}
