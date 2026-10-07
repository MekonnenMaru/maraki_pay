import { AuditAction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import { parseOptionalDate } from '../../shared/utils/requestMeta';

/** Audit. Records who changed what. */
export async function writeAuditLog(input: {
  actorUserId?: string | null;
  action: AuditAction;
  targetType?: string | null;
  targetId?: string | null;
  description?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Prisma.InputJsonValue;
}) {
  return prisma.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      description: input.description ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      metadata: input.metadata ?? undefined,
    },
  });
}

/** Audit. Paged audit rows. */
export async function listAuditLogs(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, { limit: 30 });
  const from = parseOptionalDate(query.from);
  const to = parseOptionalDate(query.to);

  const where: Prisma.AuditLogWhereInput = {};
  const or: Prisma.AuditLogWhereInput[] = [];
  if (typeof query.user === 'string' && query.user.trim()) {
    or.push(
      { actor: { email: { contains: query.user.trim() } } },
      { actor: { name: { contains: query.user.trim() } } },
      { actorUserId: query.user.trim() },
    );
  }
  if (typeof query.action === 'string' && query.action.trim()) {
    where.action = query.action.trim() as AuditAction;
  }
  if (typeof query.target === 'string' && query.target.trim()) {
    or.push(
      { targetType: { contains: query.target.trim() } },
      { targetId: query.target.trim() },
      { description: { contains: query.target.trim() } },
    );
  }
  if (or.length) where.OR = or;
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = from;
    if (to) where.createdAt.lte = to;
  }

  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return { items, pagination: paginationMeta(page, limit, total) };
}
