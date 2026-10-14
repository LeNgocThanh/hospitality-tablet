import React from 'react';
import { Button, cn } from '@hospitality/ui';

interface ViewButtonProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

export function ViewButton({ active, onClick, children }: ViewButtonProps) {
  return (
    <Button
      type="button"
      onClick={onClick}
      variant={active ? 'default' : 'ghost'}
      size="sm"
      className={cn(
        'shrink-0 cursor-pointer rounded-xl px-4 py-2 text-xs font-bold tracking-wide transition-all duration-200',
        active
          ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/10 hover:bg-indigo-700'
          : 'bg-white/60 text-slate-600 ring-1 ring-slate-100 hover:bg-white hover:text-slate-900 hover:shadow-sm'
      )}
    >
      {children}
    </Button>
  );
}
