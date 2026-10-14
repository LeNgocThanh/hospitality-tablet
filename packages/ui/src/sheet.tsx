import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './utils';

type SheetProps = HTMLAttributes<HTMLDivElement> & {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function Sheet({ open, onClose, children, className, ...props }: SheetProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 bg-slate-950/45 p-0 backdrop-blur-[2px]" onClick={onClose}>
      <section
        className={cn('absolute inset-x-0 bottom-0 mx-auto max-h-[88vh] max-w-xl overflow-hidden rounded-t-[2rem] border border-white/70 bg-white shadow-2xl', className)}
        onClick={event => event.stopPropagation()}
        {...props}
      >
        {children}
      </section>
    </div>
  );
}

export function SheetHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('sticky top-0 z-10 border-b border-slate-100 bg-white px-4 py-3', className)} {...props} />;
}

export function SheetContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('max-h-[calc(88vh-84px)] overflow-y-auto px-4 pb-32 pt-4', className)} {...props} />;
}

export function SheetFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('absolute inset-x-0 bottom-0 border-t border-slate-100 bg-white/95 p-4 backdrop-blur', className)} {...props} />;
}
