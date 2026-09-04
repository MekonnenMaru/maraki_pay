import { CreditTransactionType, Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { writeAuditLog } from '../audit/audit.service';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import { parseOptionalDate, startOfMonth } from '../../shared/utils/requestMeta';
import { requireActiveCreditPack, requireActivePlan } from '../catalog/catalog.service';

type CreditChangeInput = {
  userId: string;
  amount: number;
  type: CreditTransactionType;
  description?: string;
  verificationId?: string;
  actorUserId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export async function applyCreditChange(input: CreditChangeInput) {
  if (!Number.isInteger(input.amount) || input.amount === 0) {
    throw new AppError('Amount must be a non-zero integer', 400);
  }

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: input.userId } });
    if (!user) throw new AppError('User not found', 404);
    if (user.role === UserRole.ADMIN && input.type !== CreditTransactionType.VERIFICATION) {
      throw new ForbiddenError('Cannot adjust admin credits');
    }

    const balanceBefore = user.credits;
    const balanceAfter = balanceBefore + input.amount;
    if (balanceAfter < 0) {
      throw new AppError('Insufficient credits', 402, 'INSUFFICIENT_CREDITS');
    }

    await tx.user.update({
      where: { id: input.userId },
      data: { credits: balanceAfter },
    });

    return tx.creditTransaction.create({
      data: {
        userId: input.userId,
        type: input.type,
        amount: input.amount,
        balanceBefore,
        balanceAfter,
        description: input.description ?? null,
        verificationId: input.verificationId ?? null,
      },
    });
  });

  if (input.actorUserId) {
    await writeAuditLog({
      actorUserId: input.actorUserId,
      action: input.amount > 0
        ? (input.type === CreditTransactionType.REFUND ? 'CREDITS_REFUNDED' : 'CREDITS_ADDED')
        : 'CREDITS_DEDUCTED',
      targetType: 'User',
      targetId: input.userId,
      description: input.description || `Credits ${input.amount > 0 ? 'added' : 'removed'}: ${Math.abs(input.amount)}`,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      metadata: {
        amount: input.amount,
        type: input.type,
        transactionId: result.id,
      },
    });
  }

  return result;
}

export async function addCredits(
  userId: string,
  amount: number,
  opts: Omit<CreditChangeInput, 'userId' | 'amount'> & { type?: CreditTransactionType },
) {
  const value = Math.abs(Math.floor(amount));
  if (value < 1) throw new AppError('Amount must be at least 1', 400);
  return applyCreditChange({
    ...opts,
    userId,
    amount: value,
    type: opts.type ?? CreditTransactionType.BONUS,
  });
}

export async function removeCredits(
  userId: string,
  amount: number,
  opts: Omit<CreditChangeInput, 'userId' | 'amount'> & { type?: CreditTransactionType },
) {
  const value = Math.abs(Math.floor(amount));
  if (value < 1) throw new AppError('Amount must be at least 1', 400);
  return applyCreditChange({
    ...opts,
    userId,
    amount: -value,
    type: opts.type ?? CreditTransactionType.ADJUSTMENT,
  });
}

export async function listCreditTransactions(
  query: Record<string, unknown>,
  options: { userId?: string } = {},
) {
  const { page, limit, skip } = parsePagination(query, { limit: 30 });
  const from = parseOptionalDate(query.from);
  const to = parseOptionalDate(query.to);

  const where: Prisma.CreditTransactionWhereInput = {};
  if (options.userId) where.userId = options.userId;
  if (typeof query.user === 'string' && query.user.trim()) {
    where.user = {
      OR: [
        { email: { contains: query.user.trim() } },
        { name: { contains: query.user.trim() } },
      ],
    };
  }
  if (typeof query.type === 'string' && query.type.trim()) {
    where.type = query.type.trim() as CreditTransactionType;
  }
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = from;
    if (to) where.createdAt.lte = to;
  }

  const [items, total, totals] = await Promise.all([
    prisma.creditTransaction.findMany({
      where,
      include: {
        user: { select: { id: true, name: true, email: true } },
        verification: { select: { id: true, requestId: true, reference: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.creditTransaction.count({ where }),
    prisma.creditTransaction.groupBy({
      by: ['type'],
      where,
      _sum: { amount: true },
    }),
  ]);

  const byType = Object.fromEntries(totals.map((row) => [row.type, row._sum.amount ?? 0]));

  return {
    items,
    pagination: paginationMeta(page, limit, total),
    summary: {
      purchased: byType.PURCHASE ?? 0,
      used: Math.abs(byType.VERIFICATION ?? 0),
      refunded: byType.REFUND ?? 0,
      bonus: byType.BONUS ?? 0,
      adjustment: byType.ADJUSTMENT ?? 0,
    },
  };
}

/** Credits bought this calendar month — they raise the effective monthly verification quota. */
export async function getPurchasedTopUpThisMonth(userId: string) {
  const result = await prisma.creditTransaction.aggregate({
    where: {
      userId,
      type: CreditTransactionType.PURCHASE,
      amount: { gt: 0 },
      createdAt: { gte: startOfMonth() },
    },
    _sum: { amount: true },
  });
  return result._sum.amount ?? 0;
}

export async function getQuotaStatus(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      plan: true,
      credits: true,
      monthlyLimit: true,
      isActive: true,
    },
  });
  if (!user) throw new AppError('User not found', 404);

  const [usedThisMonth, topUpThisMonth] = await Promise.all([
    prisma.verification.count({
      where: { userId, createdAt: { gte: startOfMonth() } },
    }),
    getPurchasedTopUpThisMonth(userId),
  ]);

  const planLimit = user.monthlyLimit;
  const effectiveLimit = planLimit + topUpThisMonth;
  const remaining = Math.max(0, effectiveLimit - usedThisMonth);

  return {
    plan: user.plan,
    credits: user.credits,
    usedThisMonth,
    planLimit,
    topUpThisMonth,
    effectiveLimit,
    remaining,
    outOfCredits: user.credits < 1,
    outOfQuota: usedThisMonth >= effectiveLimit,
    needsTopUp: user.credits < 1 || usedThisMonth >= effectiveLimit,
  };
}

export async function purchaseVerificationPack(
  userId: string,
  packId: string,
  meta: { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const pack = await requireActiveCreditPack(packId);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === UserRole.ADMIN) throw new ForbiddenError('Admin accounts do not purchase packs');

  // Demo checkout — no payment gateway. Credits are applied immediately via the ledger.
  return applyCreditChange({
    userId,
    amount: pack.credits,
    type: CreditTransactionType.PURCHASE,
    description: `Purchased ${pack.label} (${pack.priceEtb} ETB) for this month`,
    actorUserId: meta.actorUserId ?? userId,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
}

export async function changeOwnPlan(
  userId: string,
  planCode: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const planConfig = await requireActivePlan(planCode);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === UserRole.ADMIN) throw new ForbiddenError('Admin accounts do not change subscriber plans');
  if (user.plan === planConfig.code) throw new AppError('You are already on this plan', 400);

  const previousLimit = user.monthlyLimit;
  const creditBoost = Math.max(0, planConfig.monthlyLimit - previousLimit);

  await prisma.user.update({
    where: { id: userId },
    data: {
      plan: planConfig.code,
      monthlyLimit: planConfig.monthlyLimit,
    },
  });

  if (creditBoost > 0) {
    await applyCreditChange({
      userId,
      amount: creditBoost,
      type: CreditTransactionType.PURCHASE,
      description: `Plan upgrade to ${planConfig.label} — ${creditBoost} verifications added`,
      actorUserId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  } else {
    await writeAuditLog({
      actorUserId: userId,
      action: 'USER_UPDATED',
      targetType: 'User',
      targetId: userId,
      description: `Changed plan to ${planConfig.label}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { plan: planConfig.code, monthlyLimit: planConfig.monthlyLimit },
    });
  }

  return {
    plan: planConfig.code,
    planLabel: planConfig.label,
    monthlyLimit: planConfig.monthlyLimit,
    creditBoost,
  };
}
