import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../shared/utils/errors';
import { writeAuditLog } from '../audit/audit.service';
import { normalizeProviderCode } from './registry/registry';

export { normalizeProviderCode };

/** Providers. Banks created in the database on startup. */
export const DEFAULT_PROVIDERS = [
  { code: 'CBE', name: 'Commercial Bank of Ethiopia', priority: 10 },
  { code: 'TELEBIRR', name: 'Telebirr', priority: 20 },
  { code: 'CBE_BIRR', name: 'CBE Birr', priority: 30 },
  { code: 'DASHEN', name: 'Dashen Bank', priority: 40 },
  { code: 'BOA', name: 'Bank of Abyssinia', priority: 50 },
  { code: 'AWASH', name: 'Awash Bank', priority: 60 },
  { code: 'MPESA', name: 'M-Pesa', priority: 70 },
];

/** Providers. Inserts the built-in banks if they are missing. */
export async function ensureDefaultProviders() {
  for (const provider of DEFAULT_PROVIDERS) {
    await prisma.provider.upsert({
      where: { code: provider.code },
      update: { name: provider.name },
      create: provider,
    });
  }
}

/** Providers. Banks stored in the database, for admin and the public site. */
export async function listProvidersFromDb(options: { activeOnly?: boolean } = {}) {
  return prisma.provider.findMany({
    where: options.activeOnly ? { isActive: true } : undefined,
    include: {
      _count: { select: { verifications: true } },
      verifications: { select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: [{ priority: 'asc' }, { name: 'asc' }],
  });
}

/** Providers. One database bank. Accepts aliases such as `abyssinia`. */
export async function getProviderByCode(code: string) {
  const normalized = normalizeProviderCode(code);
  const provider = await prisma.provider.findUnique({ where: { code: normalized } });
  if (!provider) throw new AppError(`Unknown provider: ${code}`, 400, 'UNKNOWN_PROVIDER');
  return provider;
}

/** Providers. Database bank, and rejects it when that bank is turned off. */
export async function getActiveProviderByCode(code: string) {
  const provider = await getProviderByCode(code);
  if (!provider.isActive) {
    throw new AppError(`${provider.name} is currently disabled`, 400, 'PROVIDER_DISABLED');
  }
  return provider;
}

/** Providers. One database bank by id. */
export async function getProviderById(id: string) {
  const provider = await prisma.provider.findUnique({
    where: { id },
    include: { _count: { select: { verifications: true, attempts: true } } },
  });
  if (!provider) throw new AppError('Provider not found', 404);
  return provider;
}

type ActorMeta = {
  actorUserId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
};

/** Providers. Adds a bank row. Does not add a receipt adapter. */
export async function createProvider(
  input: { code: string; name: string; priority?: number; timeoutMs?: number; isActive?: boolean },
  actor?: ActorMeta,
) {
  const code = normalizeProviderCode(input.code);
  const existing = await prisma.provider.findUnique({ where: { code } });
  if (existing) throw new AppError('A provider with this code already exists', 409);

  const provider = await prisma.provider.create({
    data: {
      code,
      name: input.name.trim(),
      priority: input.priority ?? 100,
      timeoutMs: input.timeoutMs ?? 10000,
      isActive: input.isActive ?? true,
    },
  });

  if (actor?.actorUserId) {
    await writeAuditLog({
      actorUserId: actor.actorUserId,
      action: 'PROVIDER_CREATED',
      targetType: 'Provider',
      targetId: provider.id,
      description: `Created provider ${provider.name} (${provider.code})`,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }

  return provider;
}

/** Providers. Changes a bank’s name, priority, timeout, or on/off state. */
export async function updateProvider(
  id: string,
  input: { name?: string; priority?: number; timeoutMs?: number; isActive?: boolean },
  actor?: ActorMeta,
) {
  const current = await getProviderById(id);
  const data: Prisma.ProviderUpdateInput = {};
  if (typeof input.name === 'string' && input.name.trim()) data.name = input.name.trim();
  if (Number.isFinite(input.priority)) data.priority = Number(input.priority);
  if (Number.isFinite(input.timeoutMs)) data.timeoutMs = Number(input.timeoutMs);
  if (typeof input.isActive === 'boolean') data.isActive = input.isActive;

  const provider = await prisma.provider.update({ where: { id }, data });

  if (actor?.actorUserId) {
    const action =
      typeof input.isActive === 'boolean'
        ? (input.isActive ? 'PROVIDER_ENABLED' : 'PROVIDER_DISABLED')
        : 'PROVIDER_UPDATED';
    await writeAuditLog({
      actorUserId: actor.actorUserId,
      action,
      targetType: 'Provider',
      targetId: id,
      description: `Updated provider ${current.name}`,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      metadata: input as Prisma.InputJsonValue,
    });
  }

  return provider;
}
