import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { prisma } from '../../config/database';

/** Direct routes. Requires `x-api-key` and attaches the key owner to the request. */
export async function requireDirectApiKey(req: Request, res: Response, next: NextFunction) {
  const apiKey =
    (req.headers['x-api-key'] as string | undefined) ||
    (typeof req.query.apiKey === 'string' ? req.query.apiKey : undefined);

  if (!apiKey) {
    return res.status(401).json({
      success: false,
      error: 'API key is required',
    });
  }

  const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
  const record = await prisma.apiKey.findFirst({
    where: { keyHash },
    include: { user: true },
  });

  if (!record || !record.user.isActive || record.status !== 'ACTIVE') {
    return res.status(401).json({
      success: false,
      error: record?.status === 'LOCKED' ? 'API key is locked' : 'Invalid API key',
    });
  }

  if (record.expiresAt && record.expiresAt < new Date()) {
    return res.status(401).json({
      success: false,
      error: 'API key expired',
    });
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
