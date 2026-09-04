import { Request } from 'express';

export function getRequestMeta(req: Request) {
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  return {
    ipAddress: forwardedIp?.trim() || req.ip || null,
    userAgent: req.get('user-agent') || null,
  };
}

export function parseOptionalDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function startOfDay(date = new Date()) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

export function startOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function daysAgo(days: number) {
  const date = startOfDay();
  date.setDate(date.getDate() - days);
  return date;
}

export function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function lastNDays(days: number): string[] {
  const labels: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    labels.push(dateKey(d));
  }
  return labels;
}
