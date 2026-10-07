import type { Request } from 'express';
import { env } from '../../config/env';

const LOCAL_HOST =
  /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function isLocalHost(host: string): boolean {
  return (
    LOCAL_HOST.test(host) ||
    /^192\.168\.\d+\.\d+(:\d+)?$/i.test(host) ||
    /^10\.\d+\.\d+\.\d+(:\d+)?$/i.test(host)
  );
}

/** Canonical base URL shown in docs and code examples (no trailing slash). */
export function getPublicAppUrl(req: Request): string {
  const configured = env.PUBLIC_APP_URL?.replace(/\/$/, '');
  if (configured) return configured;

  const host = req.get('host') ?? '';
  if (!isLocalHost(host)) {
    const proto = req.get('x-forwarded-proto') || req.protocol;
    return `${proto}://${host}`.replace(/\/$/, '');
  }

  return 'https://your-domain.com';
}

/** True when docs examples use the placeholder instead of the live request host. */
export function isDocsPlaceholderHost(req: Request): boolean {
  if (env.PUBLIC_APP_URL) return false;
  return isLocalHost(req.get('host') ?? '');
}

/** Site URL. Origin of this request, used when `PUBLIC_APP_URL` is not set. */
export function getRequestOrigin(req: Request): string {
  const proto = req.get('x-forwarded-proto') || req.protocol;
  return `${proto}://${req.get('host') ?? 'localhost'}`.replace(/\/$/, '');
}
