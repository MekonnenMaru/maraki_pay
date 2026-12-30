import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { renderLogin } from './auth.pages';

function typedEmail(req: Request): string {
  return typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
}

function sendApiLimit(res: Response, message: string) {
  return res.status(429).json({ success: false, error: { message, code: 'RATE_LIMIT' } });
}

const isApi = (req: Request) => req.originalUrl.startsWith('/api/');

function loginLimiter(max: number, keyGenerator: (req: Request) => string) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    keyGenerator,
    // Only wrong passwords count.
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const error = 'Too many wrong passwords. Wait 15 minutes and try again.';
      if (isApi(req)) return sendApiLimit(res, error);
      return renderLogin(res, { status: 429, error, values: { email: typedEmail(req) } });
    },
  });
}

/**
 * Auth. Slows password guessing: 10 wrong tries for one account, 50 for all accounts, per address.
 * The second is higher because many people on mobile data share one address.
 */
export const loginLimiters = [
  loginLimiter(50, (req) => req.ip ?? ''),
  loginLimiter(10, (req) => `${req.ip}|${typedEmail(req)}`),
];

/** Auth. Limits how many emails one address can make us send. */
export const emailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    const message = 'Too many requests from your network. Try again in an hour.';
    if (isApi(req)) return sendApiLimit(res, message);
    return res.status(429).render('pages/error', { title: 'Try again later', user: req.user ?? null, message });
  },
});
