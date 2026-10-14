import { Check, X, ShieldAlert, AlertCircle } from 'lucide-react';
import { Card, Button, Badge } from '@hospitality/ui';
import { type StaffAvailability } from '../api/client';
import { TEXT } from '../lib/constants';

interface OffworkApprovalCardProps {
  items: StaffAvailability[];
  onApprove: (item: StaffAvailability) => void;
  onReject: (item: StaffAvailability) => void;
}

export function OffworkApprovalCard({
  items,
  onApprove,
  onReject,
}: OffworkApprovalCardProps) {
  function staffAvailabilityUserName(item: StaffAvailability) {
    const user = item.user ?? {};
    return String(
      user.displayName || user.username || user.email || user.phone || item.userId || TEXT.staff
    );
  }

  return (
    <Card
      className={
        items.length
          ? 'premium-card border-amber-250 bg-amber-50/60 p-5 shadow-lg shadow-amber-50/20'
          : 'premium-card glass-panel p-5 shadow-lg'
      }
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <p className="font-extrabold text-slate-900">{TEXT.offworkApprovals}</p>
            <p className="text-xs text-slate-500">
              Các yêu cầu Offwork pending vẫn hiện ở đây dù notification đã đọc.
            </p>
          </div>
        </div>
        <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-amber-600 px-1.5 text-xs font-black text-white">
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl bg-white/70 p-6 text-center text-sm font-semibold text-slate-400">
          {TEXT.noOffworkApprovals}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map(item => (
            <div
              key={String(item.pendingOverride?.id ?? item.userId)}
              className="group relative overflow-hidden rounded-2xl border border-amber-200/50 bg-white p-4.5 shadow-sm transition hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold text-slate-900 group-hover:text-indigo-650 transition-colors">
                    {staffAvailabilityUserName(item)}
                  </p>
                  <p className="mt-1 text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Bộ phận: {item.pendingOverride?.departmentKey ?? item.departmentKey ?? 'all'}
                  </p>
                </div>
                <Badge tone="amber" className="px-2 py-0.5 text-[10px] font-black uppercase">
                  Chờ duyệt
                </Badge>
              </div>

              {item.pendingOverride?.reason && (
                <div className="mt-3.5 flex items-start gap-1.5 rounded-xl bg-amber-50/60 p-3 text-xs text-amber-800 border border-amber-100/50">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <p className="leading-relaxed">
                    <span className="font-extrabold">Lý do:</span> {String(item.pendingOverride.reason)}
                  </p>
                </div>
              )}

              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  onClick={() => onApprove(item)}
                  className="cursor-pointer rounded-xl bg-indigo-650 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-750 hover:shadow-md shadow-indigo-600/10"
                >
                  <Check className="mr-1 h-3.5 w-3.5" /> {TEXT.approve}
                </Button>
                <Button
                  onClick={() => onReject(item)}
                  className="cursor-pointer rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50/50"
                >
                  <X className="mr-1 h-3.5 w-3.5" /> {TEXT.reject}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
