import { useState, useRef, useEffect } from 'react';
import { Bell, CheckCheck, Archive, Check } from 'lucide-react';
import { Badge } from '@hospitality/ui';
import { type AppNotification } from '../api/client';
import { TEXT } from '../lib/constants';
import { formatDateTime, priorityTone } from '../lib/utils';

interface NotificationPillProps {
  count: number;
  notifications: AppNotification[];
  onOpen: (notification: AppNotification) => void;
  onArchive: (notification: AppNotification) => void;
  onMarkAllRead: () => void;
  onRequestPermission: () => void;
}

export function NotificationPill({
  count,
  notifications,
  onOpen,
  onArchive,
  onMarkAllRead,
  onRequestPermission,
}: NotificationPillProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setOpen(value => !value)}
        className="relative flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4.5 text-sm font-bold text-slate-700 transition-all duration-200 hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
      >
        <Bell className={`h-4.5 w-4.5 ${count > 0 ? 'text-indigo-600 animate-pulse' : 'text-slate-500'}`} />
        <span className="hidden sm:inline">{TEXT.notifications}</span>
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2.5 w-85 origin-top-right overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-2xl ring-1 ring-black/5 animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="flex items-center justify-between border-b border-slate-50 bg-slate-50/50 px-4 py-3">
            <p className="text-sm font-extrabold text-slate-950">{TEXT.notifications}</p>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onMarkAllRead();
                  setOpen(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-indigo-600 transition hover:text-indigo-800"
              >
                <CheckCheck className="h-4 w-4" />
                {TEXT.markAllRead}
              </button>
            )}
          </div>

          {typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'default' && (
            <div className="border-b border-slate-50 px-4 py-2.5">
              <button
                type="button"
                onClick={onRequestPermission}
                className="w-full cursor-pointer rounded-xl bg-indigo-50/70 px-3 py-2 text-center text-xs font-bold text-indigo-700 transition hover:bg-indigo-50"
              >
                {TEXT.notifyPermission}
              </button>
            </div>
          )}

          <div className="max-h-[360px] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 px-5 text-center">
                <Bell className="h-10 w-10 text-slate-300 stroke-[1.5]" />
                <p className="mt-3 text-sm font-medium text-slate-400">{TEXT.noUnread}</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-50">
                {notifications.map(item => (
                  <div key={item.id} className="group p-4 transition duration-200 hover:bg-slate-50/80">
                    <button
                      type="button"
                      onClick={() => {
                        onOpen(item);
                        setOpen(false);
                      }}
                      className="w-full text-left focus:outline-none"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-bold leading-snug text-slate-900 group-hover:text-indigo-600 transition-colors">
                          {item.title}
                        </p>
                        <Badge tone={priorityTone(item.priority)} className="shrink-0 scale-90 origin-right">
                          {item.priority}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        {item.body}
                      </p>
                      <p className="mt-2 text-[10px] font-semibold text-slate-400">
                        {formatDateTime(item.createdAt)}
                      </p>
                    </button>

                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => onOpen(item)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-indigo-50/70 px-2.5 py-1 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {TEXT.markRead}
                      </button>
                      <button
                        type="button"
                        onClick={() => onArchive(item)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        {TEXT.archive}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
