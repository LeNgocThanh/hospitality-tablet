import { Card, cn } from '@hospitality/ui';

interface MetricProps {
  title: string;
  value: number;
  danger?: boolean;
}

export function Metric({ title, value, danger }: MetricProps) {
  return (
    <Card
      className={cn(
        'premium-card glass-panel group relative overflow-hidden p-5 transition-all duration-300',
        danger && 'border-rose-200 bg-rose-50/70 hover:bg-rose-50'
      )}
    >
      {/* Dynamic side indicator line */}
      <div
        className={cn(
          'absolute inset-y-0 left-0 w-1.5 transition-all duration-300 group-hover:w-2',
          danger ? 'bg-rose-500' : 'bg-indigo-500'
        )}
      />

      <p className="pl-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
        {title}
      </p>

      <p
        className={cn(
          'mt-2 pl-2 text-3xl font-extrabold tracking-tight transition-transform duration-300 group-hover:scale-105 origin-left',
          danger ? 'text-rose-600' : 'text-slate-900'
        )}
      >
        {value}
      </p>
    </Card>
  );
}
