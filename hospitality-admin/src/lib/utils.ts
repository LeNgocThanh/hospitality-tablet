import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(ms?: number): string {
  if (!ms) return 'â€”';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function parseApiDate(date: string | Date): Date | null {
  const raw = date instanceof Date ? date.toISOString() : `${date}`;
  const normalized = /[zZ]|[+-]\d{2}:\d{2}$/.test(raw) ? raw : `${raw}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDate(date: string | Date): string {
  const raw = date instanceof Date ? date.toISOString() : `${date}`;
  const parsed = parseApiDate(date);
  if (!parsed) return raw;

  const vnTime = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(vnTime.getUTCHours())}:${pad(vnTime.getUTCMinutes())} ${pad(vnTime.getUTCDate())}/${pad(vnTime.getUTCMonth() + 1)}/${vnTime.getUTCFullYear()}`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(n ?? 0);
}

export function pct(a: number, b: number): string {
  if (!b) return '0%';
  return `${Math.round((a / b) * 100)}%`;
}

