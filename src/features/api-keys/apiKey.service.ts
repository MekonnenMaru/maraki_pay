import crypto from 'crypto';
import { ApiKeyStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { writeAuditLog } from '../audit/audit.service';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import { decryptApiKeySecret, encryptApiKeySecret } from './api-key-secret.crypto';

const MAX_KEYS_PER_USER = 20;

function keySelect() {
  return {
    id: true,
    name: true,
    keyPrefix: true,
    status: true,
    lastUsedAt: true,
    expiresAt: true,
    createdAt: true,
    updatedAt: true,
    userId: true,
  } as const;
}

/** API keys. Stores only the hash. The full secret is returned once. */
export async function createApiKey(
  userId: string,
  name: string,
  options: { expiresAt?: Date | null; actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.isActive) {
    throw new ForbiddenError('Account is suspended');
  }

  const count = await prisma.apiKey.count({ where: { userId } });
  if (count >= MAX_KEYS_PER_USER) {
    throw new AppError(`Maximum of ${MAX_KEYS_PER_USER} API keys allowed`, 400, 'KEY_LIMIT');
  }

  const rawKey = `mp_${crypto.randomBytes(24).toString('hex')}`;
  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const keyPrefix = rawKey.slice(0, 10);

  const apiKey = await prisma.apiKey.create({
    data: {
      name: name.trim() || 'Default',
      keyHash,
      keyPrefix,
      keySecretEnc: encryptApiKeySecret(rawKey),
      userId,
      expiresAt: options.expiresAt ?? null,
    },
  });

  await writeAuditLog({
    actorUserId: options.actorUserId ?? userId,
    action: 'API_KEY_CREATED',
    targetType: 'ApiKey',
    targetId: apiKey.id,
    description: `Created API key ${apiKey.name}`,
    ipAddress: options.ipAddress,
    userAgent: options.userAgent,
  });

  return {
    id: apiKey.id,
    name: apiKey.name,
    key: rawKey,
    prefix: keyPrefix,
    status: apiKey.status,
    expiresAt: apiKey.expiresAt,
    createdAt: apiKey.createdAt,
  };
}

/** API keys. Keys owned by one account. */
export async function listApiKeys(userId: string) {
  return prisma.apiKey.findMany({
    where: { userId },
    select: keySelect(),
    orderBy: { createdAt: 'desc' },
  });
}

/** API keys. Every account’s keys, for the admin list. */
export async function listPlatformApiKeys(
  query: Record<string, unknown> = {},
  paginationDefaults: { page?: number; limit?: number; maxLimit?: number } = {},
) {
  const { page, limit, skip } = parsePagination(query, { limit: 30, ...paginationDefaults });
  const where: Prisma.ApiKeyWhereInput = {};
  if (typeof query.status === 'string' && query.status.trim()) {
    where.status = query.status.trim() as ApiKeyStatus;
  }
  if (typeof query.user === 'string' && query.user.trim()) {
    where.user = {
      OR: [
        { email: { contains: query.user.trim() } },
        { name: { contains: query.user.trim() } },
      ],
    };
  }

  const [items, total] = await Promise.all([
    prisma.apiKey.findMany({
      where,
      select: {
        ...keySelect(),
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.apiKey.count({ where }),
  ]);

  return { items, pagination: paginationMeta(page, limit, total) };
}

/** Admin. Full API key for copy (stored encrypted at creation). */
export async function revealApiKeySecretForAdmin(
  keyId: string,
  meta: { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const record = await prisma.apiKey.findUnique({
    where: { id: keyId },
    select: { id: true, name: true, keyPrefix: true, keySecretEnc: true },
  });
  if (!record) {
    throw new AppError('API key not found', 404, 'NOT_FOUND');
  }
  if (!record.keySecretEnc) {
    throw new AppError(
      'This key was created before admin copy was enabled. Create a new key to copy the secret.',
      404,
      'NO_STORED_SECRET',
    );
  }
  const key = decryptApiKeySecret(record.keySecretEnc);
  if (!key) {
    throw new AppError('Could not decrypt API key secret', 500, 'DECRYPT_FAILED');
  }

  await writeAuditLog({
    actorUserId: meta.actorUserId,
    action: 'API_KEY_REVEALED',
    targetType: 'ApiKey',
    targetId: record.id,
    description: `Admin revealed API key ${record.name} (${record.keyPrefix}…)`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { key, name: record.name, prefix: record.keyPrefix };
}

async function getOwnedKey(userId: string, keyId: string) {
  const key = await prisma.apiKey.findFirst({ where: { id: keyId, userId } });
  if (!key) throw new AppError('API key not found', 404, 'NOT_FOUND');
  return key;
}

/** API keys. Locks one key. */
export async function lockApiKey(
  userId: string,
  keyId: string,
  meta: { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const key = await getOwnedKey(userId, keyId);
  if (key.status === ApiKeyStatus.DISABLED) {
    throw new AppError('Enable the key before locking it', 400, 'INVALID_STATE');
  }
  await prisma.apiKey.update({
    where: { id: keyId },
    data: { status: ApiKeyStatus.LOCKED },
  });
  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'API_KEY_LOCKED',
    targetType: 'ApiKey',
    targetId: keyId,
    description: `Locked API key ${key.name}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  return { message: 'API key locked' };
}

/** API keys. Enables one key. */
export async function enableApiKey(
  userId: string,
  keyId: string,
  meta: { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const key = await getOwnedKey(userId, keyId);
  await prisma.apiKey.update({
    where: { id: keyId },
    data: { status: ApiKeyStatus.ACTIVE },
  });
  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'USER_UPDATED',
    targetType: 'ApiKey',
    targetId: keyId,
    description: `Enabled API key ${key.name}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  return { message: 'API key enabled' };
}

/** API keys. Disables one key. */
export async function disableApiKey(
  userId: string,
  keyId: string,
  meta: { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const key = await getOwnedKey(userId, keyId);
  await prisma.apiKey.update({
    where: { id: keyId },
    data: { status: ApiKeyStatus.DISABLED },
  });
  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'API_KEY_DISABLED',
    targetType: 'ApiKey',
    targetId: keyId,
    description: `Disabled API key ${key.name}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  return { message: 'API key disabled' };
}

/** API keys. Deletes one key owned by this account. */
export async function deleteApiKey(userId: string, keyId: string) {
  await getOwnedKey(userId, keyId);
  await prisma.apiKey.delete({ where: { id: keyId } });
  return { message: 'API key deleted' };
}

/** @deprecated use disableApiKey */
export async function revokeApiKey(userId: string, keyId: string) {
  return disableApiKey(userId, keyId);
}

/** API keys. Word shown for a key status. */
export function statusLabel(status: ApiKeyStatus): string {
  switch (status) {
    case ApiKeyStatus.ACTIVE:
      return 'Active';
    case ApiKeyStatus.LOCKED:
      return 'Locked';
    case ApiKeyStatus.DISABLED:
      return 'Disabled';
    default:
      return status;
  }
}
