import bcrypt from 'bcryptjs';
import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import { dateKey, lastNDays, startOfDay, startOfMonth } from '../../shared/utils/requestMeta';
import { writeAuditLog } from '../audit/audit.service';
import { lockApiKey, enableApiKey, disableApiKey, deleteApiKey } from '../api-keys/apiKey.service';
import { getPurchasedTopUpThisMonth } from '../credits/credit.service';
import { getDefaultPlan, requireActivePlan } from '../catalog/catalog.service';
import { addDays, syncSubscriptionStatus } from '../subscription/subscription.service';

type ActorMeta = {
  actorUserId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
};

/** Admin. Counts for the admin home. */
export async function getAdminOverview() {
  const today = startOfDay();
  const monthStart = startOfMonth();
  const dayLabels = lastNDays(14);

  const [
    users,
    activeUsers,
    subscribers,
    verifications,
    verifiedCount,
    failedCount,
    todayVerifications,
    apiRequests,
    todayRequests,
    creditsUsedAgg,
    activeProviders,
    activeKeys,
    recentVerifications,
    recentUsers,
    recentKeys,
    recentCredits,
    recentProviderAudits,
    chartVerifications,
    chartUsage,
    chartCredits,
    providerUsage,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: true } }),
    prisma.user.count({ where: { role: UserRole.USER } }),
    prisma.verification.count(),
    prisma.verification.count({ where: { status: 'VERIFIED' } }),
    prisma.verification.count({ where: { status: { in: ['FAILED', 'NOT_FOUND'] } } }),
    prisma.verification.count({ where: { createdAt: { gte: today } } }),
    prisma.apiUsage.count(),
    prisma.apiUsage.count({ where: { createdAt: { gte: today } } }),
    prisma.creditTransaction.aggregate({
      where: { type: 'VERIFICATION' },
      _sum: { amount: true },
    }),
    prisma.provider.count({ where: { isActive: true } }),
    prisma.apiKey.count({ where: { status: 'ACTIVE' } }),
    prisma.verification.findMany({
      include: {
        user: { select: { name: true, email: true } },
        provider: { select: { name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
    prisma.user.findMany({
      where: { role: UserRole.USER },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, name: true, email: true, createdAt: true, plan: true },
    }),
    prisma.apiKey.findMany({
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
    prisma.creditTransaction.findMany({
      include: { user: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
    prisma.auditLog.findMany({
      where: { action: { in: ['PROVIDER_CREATED', 'PROVIDER_UPDATED', 'PROVIDER_ENABLED', 'PROVIDER_DISABLED'] } },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
    prisma.verification.findMany({
      where: { createdAt: { gte: new Date(dayLabels[0]) } },
      select: { createdAt: true, status: true, providerId: true },
    }),
    prisma.apiUsage.findMany({
      where: { createdAt: { gte: new Date(dayLabels[0]) } },
      select: { createdAt: true },
    }),
    prisma.creditTransaction.findMany({
      where: { type: 'VERIFICATION', createdAt: { gte: new Date(dayLabels[0]) } },
      select: { createdAt: true, amount: true },
    }),
    prisma.verification.groupBy({
      by: ['providerId'],
      _count: { _all: true },
      orderBy: { _count: { providerId: 'desc' } },
    }),
  ]);

  const perDay: Record<string, { total: number; verified: number; failed: number; usage: number; credits: number }> = {};
  for (const label of dayLabels) {
    perDay[label] = { total: 0, verified: 0, failed: 0, usage: 0, credits: 0 };
  }
  for (const row of chartVerifications) {
    const key = dateKey(row.createdAt);
    if (!perDay[key]) continue;
    perDay[key].total += 1;
    if (row.status === 'VERIFIED') perDay[key].verified += 1;
    if (row.status === 'FAILED' || row.status === 'NOT_FOUND') perDay[key].failed += 1;
  }
  for (const row of chartUsage) {
    const key = dateKey(row.createdAt);
    if (perDay[key]) perDay[key].usage += 1;
  }
  for (const row of chartCredits) {
    const key = dateKey(row.createdAt);
    if (perDay[key]) perDay[key].credits += Math.abs(row.amount);
  }

  const providerIds = providerUsage.map((p) => p.providerId);
  const providers = providerIds.length
    ? await prisma.provider.findMany({ where: { id: { in: providerIds } }, select: { id: true, name: true, code: true } })
    : [];
  const providerMap = Object.fromEntries(providers.map((p) => [p.id, p]));

  return {
    stats: {
      users,
      activeUsers,
      subscribers,
      verifications,
      verifiedCount,
      failedCount,
      apiRequests,
      creditsUsed: Math.abs(creditsUsedAgg._sum.amount ?? 0),
      activeProviders,
      activeKeys,
      todayRequests,
      todayVerifications,
      monthStart,
    },
    charts: {
      labels: dayLabels,
      verifications: dayLabels.map((d) => perDay[d].total),
      verified: dayLabels.map((d) => perDay[d].verified),
      failed: dayLabels.map((d) => perDay[d].failed),
      usage: dayLabels.map((d) => perDay[d].usage),
      credits: dayLabels.map((d) => perDay[d].credits),
      providers: providerUsage.map((row) => ({
        name: providerMap[row.providerId]?.name ?? 'Unknown',
        count: row._count._all,
      })),
    },
    recent: {
      verifications: recentVerifications,
      users: recentUsers,
      apiKeys: recentKeys,
      credits: recentCredits,
      providers: recentProviderAudits,
    },
  };
}

/** @deprecated use getAdminOverview */
export async function getAdminStats() {
  const overview = await getAdminOverview();
  return overview.stats;
}

/** Admin. Subscribers, with search and paging. */
export async function listUsers(query: Record<string, unknown> = {}) {
  const { page, limit, skip } = parsePagination(query, { limit: 25 });
  const where: Prisma.UserWhereInput = { role: UserRole.USER };
  if (typeof query.q === 'string' && query.q.trim()) {
    where.OR = [
      { name: { contains: query.q.trim() } },
      { email: { contains: query.q.trim() } },
    ];
  }
  if (typeof query.status === 'string' && query.status === 'active') where.isActive = true;
  if (typeof query.status === 'string' && query.status === 'suspended') where.isActive = false;
  if (typeof query.plan === 'string' && query.plan.trim()) {
    where.plan = query.plan.trim().toUpperCase();
  }

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        plan: true,
        monthlyLimit: true,
        credits: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { apiKeys: true, verifications: true } },
        verifications: { select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
        apiUsages: { select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items: items.map((user) => ({
      ...user,
      lastActivity: user.apiUsages[0]?.createdAt || user.verifications[0]?.createdAt || user.updatedAt,
    })),
    pagination: paginationMeta(page, limit, total),
  };
}

/** Admin. Every subscriber, for pickers. */
export async function listAllUsers() {
  const result = await listUsers({ limit: 100 });
  return result.items;
}

/** Admin. One subscriber, with plan, credits, and recent checks. */
export async function getUserDetail(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      plan: true,
      monthlyLimit: true,
      credits: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { apiKeys: true, verifications: true, creditTransactions: true, apiUsages: true } },
      apiKeys: {
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          status: true,
          lastUsedAt: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });
  if (!user) throw new AppError('User not found', 404);

  const monthStart = startOfMonth();
  const [verified, failed, monthCount, credits, usage, recentVerifications] = await Promise.all([
    prisma.verification.count({ where: { userId, status: 'VERIFIED' } }),
    prisma.verification.count({ where: { userId, status: { in: ['FAILED', 'NOT_FOUND'] } } }),
    prisma.verification.count({ where: { userId, createdAt: { gte: monthStart } } }),
    prisma.creditTransaction.findMany({
      where: { userId },
      include: { verification: { select: { requestId: true, reference: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    prisma.apiUsage.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    prisma.verification.findMany({
      where: { userId },
      include: { provider: { select: { name: true, code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ]);

  return {
    user,
    stats: {
      verified,
      failed,
      monthCount,
      total: user._count.verifications,
    },
    credits,
    usage,
    recentVerifications,
  };
}

/** Admin. Saves a subscriber name, email, or role. */
export async function adminUpdateUser(
  userId: string,
  input: { name?: string; email?: string; isActive?: boolean },
  actor?: ActorMeta,
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (input.isActive === false && actor?.actorUserId === userId) {
    throw new ForbiddenError('You cannot suspend your own account');
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      name: input.name?.trim() || user.name,
      email: input.email?.trim() || user.email,
      isActive: typeof input.isActive === 'boolean' ? input.isActive : user.isActive,
    },
  });

  await writeAuditLog({
    actorUserId: actor?.actorUserId,
    action: 'USER_UPDATED',
    targetType: 'User',
    targetId: userId,
    description: `Updated user ${updated.email}`,
    ipAddress: actor?.ipAddress,
    userAgent: actor?.userAgent,
  });

  return updated;
}

/** Admin. Sets a new password for any account, admins included. */
export async function adminSetUserPassword(
  userId: string,
  input: { password?: string; confirmPassword?: string },
  actor?: ActorMeta,
) {
  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 8) throw new AppError('Password must be at least 8 characters', 400);
  if (password.length > 128) throw new AppError('Password must be at most 128 characters', 400);
  if (password !== input.confirmPassword) throw new AppError('Passwords do not match', 400);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await bcrypt.hash(password, 12) },
  });

  await writeAuditLog({
    actorUserId: actor?.actorUserId,
    action: 'USER_UPDATED',
    targetType: 'User',
    targetId: userId,
    description: `Reset password for ${user.email}`,
    ipAddress: actor?.ipAddress,
    userAgent: actor?.userAgent,
  });
}

/** Admin. Every API key. */
export async function listAllApiKeys() {
  return prisma.apiKey.findMany({
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      status: true,
      lastUsedAt: true,
      expiresAt: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
}

/** Admin. Moves a subscriber onto a plan. */
export async function updateUserPlan(userId: string, planCode: string, actor?: ActorMeta) {
  const planConfig = await requireActivePlan(planCode);
  const defaultPlan = await getDefaultPlan();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  const isAdminTarget = user.role === UserRole.ADMIN;

  const planValidUntil =
    isAdminTarget || planConfig.code === defaultPlan.code ? null : addDays(new Date(), 30);

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      plan: planConfig.code,
      monthlyLimit: planConfig.monthlyLimit,
      planValidUntil,
      activePlanTermId: null,
    },
  });

  await writeAuditLog({
    actorUserId: actor?.actorUserId,
    action: 'USER_UPDATED',
    targetType: 'User',
    targetId: userId,
    description: `Changed plan for ${user.email} to ${planConfig.code}`,
    ipAddress: actor?.ipAddress,
    userAgent: actor?.userAgent,
    metadata: { plan: planConfig.code, monthlyLimit: planConfig.monthlyLimit },
  });

  return updated;
}

/** Admin. Pauses or restores a subscriber. */
export async function toggleUserActive(userId: string, actor?: ActorMeta) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (user.role === UserRole.ADMIN) {
    throw new ForbiddenError('Cannot suspend admin accounts');
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { isActive: !user.isActive },
  });

  await writeAuditLog({
    actorUserId: actor?.actorUserId,
    action: updated.isActive ? 'USER_UPDATED' : 'USER_DISABLED',
    targetType: 'User',
    targetId: userId,
    description: `${updated.isActive ? 'Activated' : 'Suspended'} user ${user.email}`,
    ipAddress: actor?.ipAddress,
    userAgent: actor?.userAgent,
  });

  return updated;
}

/** Admin. Locks an API key. */
export async function adminLockKey(keyId: string, actor?: ActorMeta) {
  const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
  if (!key) throw new AppError('API key not found', 404);
  return lockApiKey(key.userId, keyId, actor);
}

/** Admin. Enables an API key. */
export async function adminEnableKey(keyId: string, actor?: ActorMeta) {
  const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
  if (!key) throw new AppError('API key not found', 404);
  return enableApiKey(key.userId, keyId, actor);
}

/** Admin. Disables an API key. */
export async function adminDisableKey(keyId: string, actor?: ActorMeta) {
  const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
  if (!key) throw new AppError('API key not found', 404);
  return disableApiKey(key.userId, keyId, actor);
}

/** Admin. Deletes an API key. */
export async function adminDeleteKey(keyId: string) {
  const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
  if (!key) throw new AppError('API key not found', 404);
  return deleteApiKey(key.userId, keyId);
}

/** Account. Profile for the signed-in user. */
export async function getSubscriberProfile(userId: string) {
  await syncSubscriptionStatus(userId);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      plan: true,
      planValidUntil: true,
      monthlyLimit: true,
      credits: true,
      radarDailyLimit: true,
      radarMonthlyLimit: true,
      radarWarnPercent: true,
      verificationsPaused: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { apiKeys: true, verifications: true } },
    },
  });
  if (!user) throw new AppError('User not found', 404);
  return user;
}

/** Account. Dashboard counts for the signed-in user. */
export async function getSubscriberOverview(userId: string) {
  const profile = await getSubscriberProfile(userId);
  const today = startOfDay();
  const monthStart = startOfMonth();
  const dayLabels = lastNDays(14);

  const [verified, failed, monthCount, todayRequests, recent, chartRows, usageRows, topUpThisMonth] = await Promise.all([
    prisma.verification.count({ where: { userId, status: 'VERIFIED' } }),
    prisma.verification.count({ where: { userId, status: { in: ['FAILED', 'NOT_FOUND'] } } }),
    prisma.verification.count({ where: { userId, createdAt: { gte: monthStart } } }),
    prisma.apiUsage.count({ where: { userId, createdAt: { gte: today } } }),
    prisma.verification.findMany({
      where: { userId },
      include: { provider: { select: { name: true, code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
    prisma.verification.findMany({
      where: { userId, createdAt: { gte: new Date(dayLabels[0]) } },
      select: { createdAt: true, status: true },
    }),
    prisma.apiUsage.findMany({
      where: { userId, createdAt: { gte: new Date(dayLabels[0]) } },
      select: { createdAt: true },
    }),
    getPurchasedTopUpThisMonth(userId),
  ]);

  const perDay: Record<string, { verifications: number; requests: number }> = {};
  for (const label of dayLabels) perDay[label] = { verifications: 0, requests: 0 };
  for (const row of chartRows) {
    const key = dateKey(row.createdAt);
    if (perDay[key]) perDay[key].verifications += 1;
  }
  for (const row of usageRows) {
    const key = dateKey(row.createdAt);
    if (perDay[key]) perDay[key].requests += 1;
  }

  return {
    profile,
    stats: {
      verified,
      failed,
      monthCount,
      todayRequests,
      topUpThisMonth,
      remainingLimit: Math.max(0, profile.monthlyLimit + topUpThisMonth - monthCount),
    },
    recent,
    charts: {
      labels: dayLabels,
      verifications: dayLabels.map((d) => perDay[d].verifications),
      requests: dayLabels.map((d) => perDay[d].requests),
    },
  };
}

/** Account. Saves the signed-in user name, email, or password. */
export async function updateOwnAccount(
  userId: string,
  input: { name?: string; email?: string; password?: string; currentPassword?: string },
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  const data: { name?: string; email?: string; passwordHash?: string } = {};
  if (typeof input.name === 'string' && input.name.trim().length >= 2) {
    data.name = input.name.trim();
  }
  if (typeof input.email === 'string' && input.email.includes('@')) {
    const taken = await prisma.user.findFirst({
      where: { email: input.email.trim(), NOT: { id: userId } },
    });
    if (taken) throw new AppError('Email already in use', 409);
    data.email = input.email.trim();
  }
  if (typeof input.password === 'string' && input.password.length > 0) {
    if (input.password.length < 8) throw new AppError('Password must be at least 8 characters', 400);
    if (typeof input.currentPassword !== 'string' || !input.currentPassword) {
      throw new AppError('Current password is required', 400);
    }
    const ok = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!ok) throw new AppError('Current password is incorrect', 400);
    data.passwordHash = await bcrypt.hash(input.password, 12);
  }

  if (Object.keys(data).length === 0) {
    throw new AppError('Nothing to update', 400);
  }

  return prisma.user.update({
    where: { id: userId },
    data,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      plan: true,
      monthlyLimit: true,
      credits: true,
    },
  });
}
