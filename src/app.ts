import express from 'express';
import path from 'path';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './config/swagger';
import { errorHandler } from './shared/middleware/error.middleware';
import { notFoundHandler } from './shared/middleware/notFound.middleware';
import { apiLimiter } from './shared/middleware/rateLimiter';
import apiRoutes from './routes/index';
import webRoutes from './features/web/web.routes';
import directRoutes from './features/direct/direct.routes';
import { optionalAuth } from './features/auth/auth.middleware';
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

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(
  express.static(path.join(process.cwd(), 'public'), {
    maxAge: env.NODE_ENV === 'production' ? '7d' : 0,
  }),
);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use(optionalAuth);
app.use(webRoutes);
app.use(apiLimiter, directRoutes);
app.use('/api/v1', apiLimiter, apiRoutes);
app.use('/api', apiLimiter, apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

/** HTTP app. Pages, direct verify routes, and the v1 API. */
export default app;
