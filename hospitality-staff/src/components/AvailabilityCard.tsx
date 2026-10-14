import { Clock, Check, Loader2, AlertCircle } from 'lucide-react';
import { Card, Input, Label, Button, Badge } from '@hospitality/ui';
import { type StaffAvailability, type StaffAvailabilityStatus } from '../api/client';
import { TEXT } from '../lib/constants';
import { availabilityTone, availabilityLabel } from '../lib/utils';

interface AvailabilityCardProps {
  availability: StaffAvailability | null;
  form: { defaultOnTime: string; defaultOffTime: string; reason: string };
  onFormChange: (form: { defaultOnTime: string; defaultOffTime: string; reason: string }) => void;
  onStatus: (status: StaffAvailabilityStatus) => void;
  onCancelOffwork: () => void;
  onSaveSchedule: () => void;
}

export function AvailabilityCard({
  availability,
  form,
  onFormChange,
  onStatus,
  onCancelOffwork,
  onSaveSchedule,
}: AvailabilityCardProps) {
  const status = availability?.status ?? 'available';
  const hasPendingOffwork = availability?.pendingOverride?.approvalStatus === 'pending';

  return (
    <Card className="premium-card glass-panel p-5 shadow-lg">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        {/* Availability status selectors */}
        <div className="flex-1 space-y-4">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-slate-400">
              {TEXT.availability}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              <Badge
                tone={availabilityTone(status)}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-extrabold"
              >
                <span className={`h-2 w-2 rounded-full bg-current ${status === 'available' || status === 'idle' ? 'animate-pulse' : ''}`} />
                {availabilityLabel(status, {
                  upcoming_on: TEXT.upcomingOn,
                  idle: TEXT.idle,
                  available: TEXT.available,
                  busy: TEXT.busy,
                  off_soon: TEXT.offSoon,
                  offwork: TEXT.offwork,
                })}
              </Badge>
              {hasPendingOffwork && (
                <Badge tone="amber" className="inline-flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Chờ duyệt Offwork
                </Badge>
              )}
              <span className="text-xs font-semibold text-slate-500">
                {TEXT.defaultOn}: {availability?.effective?.onTime ?? TEXT.dash} · {TEXT.defaultOff}: {availability?.effective?.offTime ?? TEXT.dash}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <Input
              value={form.reason}
              onChange={event => onFormChange({ ...form, reason: event.target.value })}
              placeholder={TEXT.reason + ' (nhập lý do khi offwork...)'}
              className="max-w-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white focus:ring-indigo-500/20"
            />

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onStatus('idle')}
                className="cursor-pointer rounded-xl bg-emerald-50 px-4 py-2 text-xs font-extrabold text-emerald-700 transition duration-200 hover:bg-emerald-100/80 active:scale-[0.98]"
              >
                {TEXT.idle}
              </button>
              <button
                type="button"
                onClick={() => onStatus('available')}
                className="cursor-pointer rounded-xl bg-indigo-650 px-4 py-2 text-xs font-extrabold text-white transition duration-200 hover:bg-indigo-700 hover:shadow-md active:scale-[0.98]"
              >
                {TEXT.available}
              </button>
              <button
                type="button"
                onClick={() => onStatus('busy')}
                className="cursor-pointer rounded-xl bg-amber-50 px-4 py-2 text-xs font-extrabold text-amber-700 transition duration-200 hover:bg-amber-100 active:scale-[0.98]"
              >
                {TEXT.busy}
              </button>
              <button
                type="button"
                onClick={() => onStatus('off_soon')}
                className="cursor-pointer rounded-xl bg-orange-50 px-4 py-2 text-xs font-extrabold text-orange-700 transition duration-200 hover:bg-orange-100 active:scale-[0.98]"
              >
                {TEXT.offSoon}
              </button>
              <button
                type="button"
                onClick={() => onStatus('offwork')}
                className="cursor-pointer rounded-xl bg-rose-50 px-4 py-2 text-xs font-extrabold text-rose-700 transition duration-200 hover:bg-rose-100 active:scale-[0.98]"
              >
                {TEXT.offwork}
              </button>
              {hasPendingOffwork && (
                <Button
                  onClick={onCancelOffwork}
                  className="cursor-pointer rounded-xl bg-white px-4 py-2 text-xs font-bold text-rose-600 ring-1 ring-rose-250 hover:bg-rose-50/50"
                >
                  {TEXT.cancelOffworkRequest}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Schedule settings form */}
        <div className="w-full shrink-0 border-t border-slate-100 pt-5 lg:w-fit lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
          <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">
            Cài đặt ca trực mặc định
          </p>
          <div className="grid gap-3 sm:grid-cols-[120px_120px_auto] lg:grid-cols-1">
            <div className="space-y-1">
              <Label className="text-[10px] font-bold text-slate-400">{TEXT.defaultOn}</Label>
              <Input
                type="time"
                value={form.defaultOnTime}
                onChange={event => onFormChange({ ...form, defaultOnTime: event.target.value })}
                className="rounded-xl border-slate-200 bg-slate-50/50"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] font-bold text-slate-400">{TEXT.defaultOff}</Label>
              <Input
                type="time"
                value={form.defaultOffTime}
                onChange={event => onFormChange({ ...form, defaultOffTime: event.target.value })}
                className="rounded-xl border-slate-200 bg-slate-50/50"
              />
            </div>
            <div className="flex items-end">
              <Button
                onClick={onSaveSchedule}
                className="w-full cursor-pointer rounded-xl bg-slate-100 py-5.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200 hover:text-slate-900"
              >
                <Clock className="mr-1.5 h-4 w-4" /> {TEXT.saveSchedule}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
