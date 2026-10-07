import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { startOfDay, startOfMonth, lastNDays, dateKey, parseOptionalDate } from '../../shared/utils/requestMeta';

/** Usage. Stores one API call for the usage charts. */
export async function recordApiUsage(input: {
  userId: string;
  apiKeyId?: string | null;
  requestId?: string | null;
  endpoint: string;
  method: string;
  providerId?: string | null;
  statusCode: number;
  responseTimeMs?: number | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  return prisma.apiUsage.create({
    data: {
      userId: input.userId,
      apiKeyId: input.apiKeyId ?? null,
      requestId: input.requestId ?? null,
      endpoint: input.endpoint,
      method: input.method,
      providerId: input.providerId ?? null,
      statusCode: input.statusCode,
      responseTimeMs: input.responseTimeMs ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
  });
}

function usageWhere(query: Record<string, unknown>, userId?: string): Prisma.ApiUsageWhereInput {
  const from = parseOptionalDate(query.from) ?? (query.from === undefined && query.to === undefined ? undefined : parseOptionalDate(query.from));
  const to = parseOptionalDate(query.to);
  const where: Prisma.ApiUsageWhereInput = {};
  if (userId) where.userId = userId;
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = from;
    if (to) where.createdAt.lte = to;
  }
  return where;
}

/** Usage. Counts and timing for the usage page. */
export async function getUsageAnalytics(query: Record<string, unknown>, userId?: string) {
  const where = usageWhere(query, userId);
  const today = startOfDay();
  const monthStart = startOfMonth();
  const dayLabels = lastNDays(14);

  const scopedUser = userId ? { userId } : {};

  const [
    total,
    todayCount,
    monthCount,
    successCount,
    failedCount,
    avg,
    byProvider,
    byUser,
    byEndpoint,
    recent,
  ] = await Promise.all([
    prisma.apiUsage.count({ where }),
    prisma.apiUsage.count({ where: { ...scopedUser, createdAt: { gte: today } } }),
    prisma.apiUsage.count({ where: { ...scopedUser, createdAt: { gte: monthStart } } }),
    prisma.apiUsage.count({ where: { ...where, statusCode: { lt: 400 } } }),
    prisma.apiUsage.count({ where: { ...where, statusCode: { gte: 400 } } }),
    prisma.apiUsage.aggregate({ where, _avg: { responseTimeMs: true } }),
    prisma.apiUsage.groupBy({
      by: ['providerId'],
      where,
      _count: { _all: true },
      orderBy: { _count: { providerId: 'desc' } },
      take: 12,
    }),
    prisma.apiUsage.groupBy({
      by: ['userId'],
      where,
      _count: { _all: true },
      orderBy: { _count: { userId: 'desc' } },
      take: 12,
    }),
    prisma.apiUsage.groupBy({
      by: ['endpoint'],
      where,
      _count: { _all: true },
      orderBy: { _count: { endpoint: 'desc' } },
      take: 12,
    }),
    prisma.apiUsage.findMany({
      where: scopedUser,
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { createdAt: true, statusCode: true, endpoint: true },
    }),
  ]);

  const providerIds = byProvider.map((row) => row.providerId).filter((id): id is string => Boolean(id));
  const userIds = byUser.map((row) => row.userId);
  const [providers, users] = await Promise.all([
    providerIds.length
      ? prisma.provider.findMany({ where: { id: { in: providerIds } }, select: { id: true, name: true, code: true } })
      : Promise.resolve([]),
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } })
      : Promise.resolve([]),
  ]);
  const providerMap = Object.fromEntries(providers.map((p) => [p.id, p]));
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]));

  const perDay: Record<string, { total: number; success: number; failed: number }> = {};
  for (const label of dayLabels) perDay[label] = { total: 0, success: 0, failed: 0 };
  for (const row of recent) {
    const key = dateKey(row.createdAt);
    if (!perDay[key]) continue;
    perDay[key].total += 1;
    if (row.statusCode >= 400) perDay[key].failed += 1;
    else perDay[key].success += 1;
  }

  return {
    total,
    todayCount,
    monthCount,
    successCount,
    failedCount,
    avgResponseTime: Math.round(avg._avg.responseTimeMs ?? 0),
    byProvider: byProvider.map((row) => ({
      providerId: row.providerId,
      name: row.providerId ? providerMap[row.providerId]?.name ?? 'Unknown' : 'None',
      code: row.providerId ? providerMap[row.providerId]?.code ?? '' : '',
      count: row._count._all,
    })),
    byUser: byUser.map((row) => ({
      userId: row.userId,
      name: userMap[row.userId]?.name ?? 'Unknown',
      email: userMap[row.userId]?.email ?? '',
      count: row._count._all,
    })),
    byEndpoint: byEndpoint.map((row) => ({ endpoint: row.endpoint, count: row._count._all })),
    charts: {
      labels: dayLabels,
      requests: dayLabels.map((d) => perDay[d].total),
      success: dayLabels.map((d) => perDay[d].success),
      failed: dayLabels.map((d) => perDay[d].failed),
    },
  };
}
