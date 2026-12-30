// Must come first: Express 4 lets an error in an async handler crash the server. This sends it to errorHandler.
import 'express-async-errors';
import express from 'express';
import path from 'path';
import cookieParser from 'cookie-parser';
import { errorHandler } from './shared/middleware/error.middleware';
import { notFoundHandler } from './shared/middleware/notFound.middleware';
import { apiLimiter } from './shared/middleware/rateLimiter';
import apiRoutes from './routes/index';
import webRoutes from './features/web/web.routes';
import directRoutes from './features/direct/direct.routes';
import { optionalAuth } from './features/auth/auth.middleware';
import { assignCspNonce, securityHeaders } from './shared/middleware/security';
import { env } from './config/env';

const app = express();

app.set('trust proxy', env.trustProxy);

app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));

app.locals.badgeClass = function badgeClass(status: string) {
  const value = String(status || '').toUpperCase();
  if (['VERIFIED', 'ACTIVE', 'SUCCESS', 'OK', 'TRUE'].includes(value)) return 'ok';
  if (['PENDING', 'LOCKED', 'DUPLICATE', 'TIMEOUT', 'WARN'].includes(value)) return 'warn';
  if (['FAILED', 'DISABLED', 'NOT_FOUND', 'OFF', 'SUSPENDED', 'FALSE'].includes(value)) return 'off';
  return 'muted';
};

app.locals.formatDate = function formatDate(value: Date | string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString();
};

app.locals.formatNumber = function formatNumber(value: number | null | undefined) {
  if (value == null || Number.isNaN(Number(value))) return '0';
  return Number(value).toLocaleString();
};

app.locals.timeAgo = function timeAgo(value: Date | string | null | undefined) {
  if (!value) return '—';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
};

/** Views. Percent change vs a previous value: { pct, dir } or null when there is no baseline. */
app.locals.trendDelta = function trendDelta(current: number, previous: number) {
  if (!previous) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return { pct: Math.abs(pct), dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' };
};

/** Views. `NOT_FOUND` → `Not found`, `VERIFICATION_DELETED` → `Verification deleted`. */
app.locals.humanize = function humanize(value: string | null | undefined) {
  if (!value) return '—';
  const text = String(value).replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

app.locals.qs = function qs(query: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const params = new URLSearchParams();
  const merged = { ...query, ...extra };
  Object.entries(merged).forEach(([key, val]) => {
    if (val == null || val === '') return;
    params.set(key, String(val));
  });
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
};

app.use(assignCspNonce);
app.use(securityHeaders);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(
  express.static(path.join(process.cwd(), 'public'), {
    maxAge: env.NODE_ENV === 'production' ? '7d' : 0,
  }),
);

app.use(optionalAuth);
// Pages requested by the in-app modal (X-Modal: 1) render without the app shell.
app.use((req, res, next) => {
  res.locals.isModal = req.get('X-Modal') === '1';
  res.vary('X-Modal');
  next();
});
app.use(webRoutes);
app.use(apiLimiter, directRoutes);
app.use('/api/v1', apiLimiter, apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

/** HTTP app. Pages, direct verify routes, and the v1 API. */
export default app;
