import { Request } from 'express';

/** Request. IP address and User-Agent for audit and usage rows. */
export function getRequestMeta(req: Request) {
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  return {
    ipAddress: forwardedIp?.trim() || req.ip || null,
    userAgent: req.get('user-agent') || null,
  };
}

/** Request. Date query value, or undefined when it is empty or invalid. */
export function parseOptionalDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Dates. Midnight at the start of this day. */
export function startOfDay(date = new Date()) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

/** Dates. Midnight at the start of this month. */
export function startOfMonth(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Dates. Midnight a number of days before today. */
export function daysAgo(days: number) {
  const date = startOfDay();
  date.setDate(date.getDate() - days);
  return date;
}

/** Dates. Local `YYYY-MM-DD` for charts (matches startOfDay / lastNDays). */
export function dateKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Dates. Date keys for the last N days, oldest first. */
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
