import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { writeAuditLog } from '../audit/audit.service';
import { applyCreditChange } from '../credits/credit.service';
import {
  getDefaultPlan,
  getPlanByCode,
  requireActivePlan,
  requireActivePlanTerm,
} from '../catalog/catalog.service';

const MS_PER_DAY = 86_400_000;

/** Subscription. Date a number of days after another date. */
export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * MS_PER_DAY);
}

/** Subscription. True until the plan end date has passed. */
export function isSubscriptionActive(planValidUntil: Date | null | undefined): boolean {
  if (!planValidUntil) return false;
  return planValidUntil.getTime() > Date.now();
}

/** Subscription. True for the free plan. */
export async function isFreePlanCode(planCode: string): Promise<boolean> {
  const def = await getDefaultPlan();
  return planCode.trim().toUpperCase() === def.code;
}

/** Subscription. Plan, end date, and whether it is still active. */
export type SubscriptionSnapshot = {
  plan: string;
  planValidUntil: Date | null;
  active: boolean;
  expired: boolean;
  daysRemaining: number | null;
};

/** Subscription. Current plan for one account. */
export async function getSubscriptionSnapshot(userId: string): Promise<SubscriptionSnapshot> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { plan: true, planValidUntil: true },
  });
  if (!user) throw new AppError('User not found', 404);

  const free = await isFreePlanCode(user.plan);
  if (free) {
    return {
      plan: user.plan,
      planValidUntil: null,
      active: true,
      expired: false,
      daysRemaining: null,
    };
  }

  const active = isSubscriptionActive(user.planValidUntil);
  const expired = !active;
  let daysRemaining: number | null = null;
  if (user.planValidUntil && active) {
    daysRemaining = Math.max(
      0,
      Math.ceil((user.planValidUntil.getTime() - Date.now()) / MS_PER_DAY),
    );
  }

  return {
    plan: user.plan,
    planValidUntil: user.planValidUntil,
    active,
    expired,
    daysRemaining,
  };
}

/** Downgrade expired paid plans to the default free plan, then grant this month's allowance (no throw). */
export async function syncSubscriptionStatus(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, plan: true, planValidUntil: true, monthlyLimit: true, role: true },
  });
  if (!user) return;

  // Admin plans are granted directly and never expire.
  const expired =
    user.role !== 'ADMIN' &&
    !(await isFreePlanCode(user.plan)) &&
    !isSubscriptionActive(user.planValidUntil);
  if (expired) await downgradeToFreePlan(userId, { reason: 'subscription_expired' });

  await ensureMonthlyAllowance(userId);
}

export const MONTHLY_ALLOWANCE_PREFIX = 'Monthly plan allowance';

function startOfThisMonth(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/**
 * Subscription. Once per calendar month, refills credits up to the plan's monthly limit,
 * so a renewed (or yearly, or free) plan can actually use its quota. Unused credits are kept,
 * never stacked: credits = max(credits, monthlyLimit).
 *
 * Granted only before the first verification of the month, and only once (ledger marker),
 * so credits can't be refilled again mid-month. The user row is locked so two concurrent
 * first requests can't both grant it.
 */
export async function ensureMonthlyAllowance(userId: string): Promise<number> {
  const monthStart = startOfThisMonth();
  const monthLabel = monthStart.toLocaleString('en-US', { month: 'short', year: 'numeric' });

  // Cheap pre-check outside the transaction (the common case: nothing to do).
  const [grantedThisMonth, usedThisMonth] = await Promise.all([
    prisma.creditTransaction.count({
      where: { userId, type: 'ADJUSTMENT', createdAt: { gte: monthStart }, description: { startsWith: MONTHLY_ALLOWANCE_PREFIX } },
    }),
    prisma.verification.count({ where: { userId, createdAt: { gte: monthStart } } }),
  ]);
  if (grantedThisMonth > 0 || usedThisMonth > 0) return 0;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} FOR UPDATE`;

    // Re-check under the lock.
    const [granted, used, user] = await Promise.all([
      tx.creditTransaction.count({
        where: { userId, type: 'ADJUSTMENT', createdAt: { gte: monthStart }, description: { startsWith: MONTHLY_ALLOWANCE_PREFIX } },
      }),
      tx.verification.count({ where: { userId, createdAt: { gte: monthStart } } }),
      tx.user.findUnique({ where: { id: userId }, select: { credits: true, monthlyLimit: true, isActive: true, plan: true } }),
    ]);
    if (!user || !user.isActive || granted > 0 || used > 0) return 0;

    const amount = user.monthlyLimit - user.credits;
    if (amount <= 0) return 0;

    await tx.user.update({ where: { id: userId }, data: { credits: user.monthlyLimit } });
    await tx.creditTransaction.create({
      data: {
        userId,
        type: 'ADJUSTMENT',
        amount,
        balanceBefore: user.credits,
        balanceAfter: user.monthlyLimit,
        description: `${MONTHLY_ALLOWANCE_PREFIX} · ${monthLabel} (${user.plan})`,
      },
    });
    return amount;
  });
}

/** Subscription. Rejects a check when the paid plan has expired. */
export async function ensureActiveSubscription(userId: string) {
  await syncSubscriptionStatus(userId);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { plan: true, planValidUntil: true, isActive: true, role: true },
  });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === 'ADMIN') return;

  if (await isFreePlanCode(user.plan)) return;

  if (!isSubscriptionActive(user.planValidUntil)) {
    throw new ForbiddenError(
      'Your subscription has expired. Renew on the Subscription page to continue verifying.',
    );
  }
}

/** Subscription. Moves an expired account back to the free plan. */
export async function downgradeToFreePlan(
  userId: string,
  meta: { reason?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const defaultPlan = await getDefaultPlan();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.plan === defaultPlan.code) return;

  await prisma.user.update({
    where: { id: userId },
    data: {
      plan: defaultPlan.code,
      monthlyLimit: defaultPlan.monthlyLimit,
      planValidUntil: null,
      activePlanTermId: null,
    },
  });

  await writeAuditLog({
    actorUserId: userId,
    action: 'USER_UPDATED',
    targetType: 'User',
    targetId: userId,
    description: `Downgraded to ${defaultPlan.label} (${meta.reason || 'plan change'})`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { previousPlan: user.plan, reason: meta.reason },
  });
}

/** Subscription. Subscriber chooses the free plan. */
export async function switchToFreePlan(
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const target = await getDefaultPlan();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);
  if (user.plan === target.code) throw new AppError('You are already on this plan', 400);

  await prisma.user.update({
    where: { id: userId },
    data: {
      plan: target.code,
      monthlyLimit: target.monthlyLimit,
      planValidUntil: null,
      activePlanTermId: null,
    },
  });

  await writeAuditLog({
    actorUserId: userId,
    action: 'USER_UPDATED',
    targetType: 'User',
    targetId: userId,
    description: `Switched to ${target.label}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { plan: target.code },
  });

  return { plan: target.code, planLabel: target.label, monthlyLimit: target.monthlyLimit };
}

function computeValidUntil(
  currentUntil: Date | null | undefined,
  periodDays: number,
  samePlanRenewal: boolean,
): Date {
  const now = new Date();
  if (samePlanRenewal && currentUntil && currentUntil.getTime() > now.getTime()) {
    return addDays(currentUntil, periodDays);
  }
  return addDays(now, periodDays);
}

/** Subscription. Starts a paid plan after the order is confirmed. */
export async function activatePlanSubscription(
  userId: string,
  planCode: string,
  planTermId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null; actorUserId?: string | null } = {},
) {
  const plan = await requireActivePlan(planCode);
  const term = await requireActivePlanTerm(planTermId);
  if (term.planId !== plan.id) {
    throw new AppError('Billing term does not match plan', 400);
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  const samePlanRenewal = user.plan === plan.code;
  const previousLimit = user.monthlyLimit;
  const validUntil = computeValidUntil(user.planValidUntil, term.periodDays, samePlanRenewal);

  await prisma.user.update({
    where: { id: userId },
    data: {
      plan: plan.code,
      monthlyLimit: plan.monthlyLimit,
      planValidUntil: validUntil,
      activePlanTermId: term.id,
    },
  });

  const creditBoost = Math.max(0, plan.monthlyLimit - previousLimit);
  if (creditBoost > 0 && !samePlanRenewal) {
    await applyCreditChange({
      userId,
      amount: creditBoost,
      type: 'PURCHASE',
      description: `Plan upgrade to ${plan.label} — ${creditBoost} verifications added`,
      actorUserId: meta.actorUserId ?? userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  } else {
    await writeAuditLog({
      actorUserId: meta.actorUserId ?? userId,
      action: 'USER_UPDATED',
      targetType: 'User',
      targetId: userId,
      description: samePlanRenewal
        ? `Renewed ${plan.label} (${term.label}) until ${validUntil.toISOString()}`
        : `Subscribed to ${plan.label} (${term.label}) until ${validUntil.toISOString()}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        plan: plan.code,
        planTermId: term.id,
        planValidUntil: validUntil.toISOString(),
        periodDays: term.periodDays,
      },
    });
  }

  return {
    plan: plan.code,
    planLabel: plan.label,
    termLabel: term.label,
    planValidUntil: validUntil,
    monthlyLimit: plan.monthlyLimit,
    creditBoost: samePlanRenewal ? 0 : creditBoost,
  };
}

/** One-time grace for legacy paid users without planValidUntil after deploy. */
export async function backfillLegacySubscriptions(client = prisma) {
  const defaultPlan = await getDefaultPlan();
  const legacy = await client.user.findMany({
    where: {
      plan: { not: defaultPlan.code },
      planValidUntil: null,
    },
    select: { id: true, plan: true },
  });
  if (!legacy.length) return;

  const until = addDays(new Date(), 30);
  for (const row of legacy) {
    const plan = await getPlanByCode(row.plan);
    if (!plan) continue;
    await client.user.update({
      where: { id: row.id },
      data: { planValidUntil: until },
    });
  }
}
