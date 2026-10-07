import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../../config/database';
import { UnauthorizedError } from '../../shared/utils/errors';
import { verifyToken } from './auth.service';

/** Auth. API routes. Requires a session token or an API key. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const apiKey = req.headers['x-api-key'] as string | undefined;

  if (apiKey) {
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const record = await prisma.apiKey.findFirst({
      where: { keyHash, status: 'ACTIVE' },
      include: { user: true },
    });

    if (!record || !record.user.isActive) {
      return next(new UnauthorizedError('Invalid API key'));
    }
    if (record.expiresAt && record.expiresAt < new Date()) {
      return next(new UnauthorizedError('API key expired'));
    }

    await prisma.apiKey.update({
      where: { id: record.id },
      data: { lastUsedAt: new Date() },
    });

    req.user = record.user;
    req.apiKeyId = record.id;
    req.authType = 'apiKey';
    return next();
  }

  if (!authHeader?.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Authentication required'));
  }

  const token = authHeader.slice(7);
  const payload = verifyToken(token);
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });

  if (!user || !user.isActive) {
    return next(new UnauthorizedError('User not found'));
  }

  req.user = user;
  req.authType = 'jwt';
  next();
}

/** Auth. API routes. Requires an admin. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.isActive || req.user.role !== 'ADMIN') {
    return next(new UnauthorizedError('Admin access required'));
  }
  next();
}

/** Auth. API routes. Requires a subscriber account. */
export function requireSubscriber(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(new UnauthorizedError('Authentication required'));
  }
  if (!req.user.isActive) {
    return next(new UnauthorizedError('Account is suspended'));
  }
  next();
}

/** Auth. Attaches the user when a session exists, and continues either way. */
export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.token;
  if (!token) return next();

  try {
    const payload = verifyToken(token);
    prisma.user
      .findUnique({ where: { id: payload.sub } })
      .then((user) => {
        if (user) req.user = user;
        next();
      })
      .catch(() => next());
  } catch {
    next();
  }
}

/** Auth. Pages. Sends guests to the login page. */
export function requireWebAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.redirect('/login');
  if (!req.user.isActive) {
    res.clearCookie('token');
    return res.redirect('/login');
  }
  next();
}

/** Auth. Pages. Sends non-admins away from the admin area. */
export function requireWebAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.redirect('/login');
  if (!req.user.isActive || req.user.role !== 'ADMIN') {
    return res.redirect('/dashboard');
  }
  next();
}
