import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDateTime(value?: string) {
  if (!value) return '—';
  return new Date(value).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

export function formatMoney(value?: string | number, currency = 'VND') {
  const amount = Number(value ?? 0);
  return new Intl.NumberFormat('vi-VN').format(amount) + ' ' + currency;
}

export function priorityTone(priority?: string): 'red' | 'amber' | 'blue' | 'slate' {
  if (priority === 'urgent') return 'red';
  if (priority === 'high') return 'amber';
  if (priority === 'normal') return 'blue';
  return 'slate';
}

export function slaTone(state?: string): 'red' | 'amber' | 'slate' {
  if (state === 'overdue') return 'red';
  if (state === 'warning') return 'amber';
  return 'slate';
}

export function slaLabel(state: string | undefined, status: string, overdueText = 'Quá hạn', warningText = 'Sắp tới hạn') {
  if (state === 'overdue') return overdueText;
  if (state === 'warning') return warningText;
  return status;
}

export function availabilityTone(status: string): 'red' | 'amber' | 'green' | 'blue' {
  if (status === 'offwork') return 'red';
  if (status === 'off_soon' || status === 'busy') return 'amber';
  if (status === 'idle' || status === 'available') return 'green';
  return 'blue';
}

export function availabilityLabel(status: string, texts: Record<string, string>) {
  return texts[status] ?? status;
}
