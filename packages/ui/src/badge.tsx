import type { HTMLAttributes } from 'react';
import { cn } from './utils';

type BadgeVariant = 'default' | 'success' | 'warning' | 'danger' | 'muted';
type BadgeTone = 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'violet';

const variantClass: Record<BadgeVariant, string> = {
  default: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  warning: 'border-amber-200 bg-amber-50 text-amber-700',
  danger: 'border-red-200 bg-red-50 text-red-700',
  muted: 'border-slate-200 bg-slate-100 text-slate-700',
};

const toneClass: Record<BadgeTone, string> = {
  slate: 'border-slate-200 bg-slate-100 text-slate-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  violet: 'border-violet-200 bg-violet-50 text-violet-700',
};

export function Badge({ className, variant = 'default', tone, ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant; tone?: BadgeTone }) {
  return <span className={cn('inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold', tone ? toneClass[tone] : variantClass[variant], className)} {...props} />;
}
