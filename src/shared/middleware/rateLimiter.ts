import rateLimit from 'express-rate-limit';
import { env } from '../../config/env';

/** HTTP. Slows callers who hit the API too often. */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Too many requests', code: 'RATE_LIMIT' } },
});
