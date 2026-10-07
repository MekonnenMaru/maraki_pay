import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../shared/utils/errors';

/** Catalog. Fields for creating or editing a plan. */
export type PlanInput = {
  code?: string;
  label?: string;
  monthlyLimit?: number | string;
  priceEtb?: number | string;
  description?: string | null;
  sortOrder?: number | string;
  isActive?: string | boolean | null;
  isDefault?: string | boolean | null;
};

/** Catalog. Fields for a credit pack. */
export type CreditPackInput = {
  label?: string;
  credits?: number | string;
  priceEtb?: number | string;
  sortOrder?: number | string;
  isActive?: string | boolean | null;
};

function asBool(value: unknown, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === true || value === 'true' || value === 'on' || value === '1';
}

function asInt(value: unknown, label: string, min = 0) {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n) || n < min) throw new AppError(`${label} must be a number ≥ ${min}`, 400);
  return Math.floor(n);
}

function slugCode(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/** Catalog. Price text for a plan. */
export function formatPlanPrice(priceEtb: number) {
  if (priceEtb <= 0) return '0 ETB';
  return `${priceEtb.toLocaleString()} ETB/mo`;
}

/** Catalog. Price text for a monthly or yearly term. */
export function formatTermPrice(term: { priceEtb: number; label: string; periodDays: number }) {
  if (term.priceEtb <= 0) return '0 ETB';
  const suffix =
    term.periodDays >= 360
      ? '/yr'
      : term.periodDays >= 85
        ? '/qtr'
        : term.periodDays >= 28
          ? '/mo'
          : ` / ${term.periodDays}d`;
  return `${term.priceEtb.toLocaleString()} ETB${suffix}`;
}

/** Catalog. Plans, optionally with their prices. */
export async function listPlans(opts: { activeOnly?: boolean; withTerms?: boolean } = {}) {
  return prisma.plan.findMany({
    where: opts.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    include: opts.withTerms
      ? { terms: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { periodDays: 'asc' }] } }
      : undefined,
  });
}

/** Catalog. Prices for one plan. */
export async function listPlanTerms(planId: string, opts: { activeOnly?: boolean } = {}) {
  return prisma.planTerm.findMany({
    where: {
      planId,
      ...(opts.activeOnly ? { isActive: true } : {}),
    },
    orderBy: [{ sortOrder: 'asc' }, { periodDays: 'asc' }],
  });
}

/** Catalog. Every plan price. */
export async function listAllPlanTerms() {
  return prisma.planTerm.findMany({
    include: { plan: { select: { id: true, code: true, label: true } } },
    orderBy: [{ plan: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
  });
}

/** Catalog. One monthly or yearly price. */
export async function getPlanTermById(id: string) {
  return prisma.planTerm.findUnique({ where: { id }, include: { plan: true } });
}

/** Catalog. One price that customers can still buy. */
export async function requireActivePlanTerm(termId: string) {
  const term = await getPlanTermById(termId);
  if (!term || !term.isActive || !term.plan.isActive) {
    throw new AppError('Subscription term not found or inactive', 404);
  }
  return term;
}

/** Catalog. The price selected by default for a plan. */
export async function getDefaultPlanTerm(planId: string) {
  const preferred = await prisma.planTerm.findFirst({
    where: { planId, isActive: true, isDefault: true },
    orderBy: { sortOrder: 'asc' },
  });
  if (preferred) return preferred;
  return prisma.planTerm.findFirst({
    where: { planId, isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { periodDays: 'asc' }],
  });
}

/** Catalog. Fields for a monthly or yearly price. */
export type PlanTermInput = {
  code?: string;
  label?: string;
  priceEtb?: number | string;
  periodDays?: number | string;
  sortOrder?: number | string;
  isActive?: string | boolean | null;
  isDefault?: string | boolean | null;
};

/** Catalog. Adds a price to a plan. */
export async function createPlanTerm(planId: string, input: PlanTermInput) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } });
  if (!plan) throw new AppError('Plan not found', 404);

  const code = slugCode(String(input.code || input.label || 'TERM'));
  const label = String(input.label || '').trim();
  if (label.length < 2) throw new AppError('Term label is required', 400);

  const existing = await prisma.planTerm.findUnique({
    where: { planId_code: { planId, code } },
  });
  if (existing) throw new AppError('Term code already exists for this plan', 409);

  const priceEtb = asInt(input.priceEtb ?? 0, 'Price', 0);
  const periodDays = asInt(input.periodDays ?? 30, 'Period days', 1);
  const sortOrder = asInt(input.sortOrder ?? 0, 'Sort order', 0);
  const isActive = asBool(input.isActive, true);
  const isDefault = asBool(input.isDefault, false);

  return prisma.$transaction(async (tx) => {
    if (isDefault) {
      await tx.planTerm.updateMany({ where: { planId }, data: { isDefault: false } });
    }
    return tx.planTerm.create({
      data: { planId, code, label, priceEtb, periodDays, sortOrder, isActive, isDefault },
    });
  });
}

/** Catalog. Saves a plan price. */
export async function updatePlanTerm(termId: string, input: PlanTermInput) {
  const term = await prisma.planTerm.findUnique({ where: { id: termId } });
  if (!term) throw new AppError('Term not found', 404);

  const label = input.label !== undefined ? String(input.label).trim() : term.label;
  if (label.length < 2) throw new AppError('Term label is required', 400);

  const priceEtb = input.priceEtb !== undefined ? asInt(input.priceEtb, 'Price', 0) : term.priceEtb;
  const periodDays =
    input.periodDays !== undefined ? asInt(input.periodDays, 'Period days', 1) : term.periodDays;
  const sortOrder = input.sortOrder !== undefined ? asInt(input.sortOrder, 'Sort order', 0) : term.sortOrder;
  const isActive = input.isActive !== undefined ? asBool(input.isActive, term.isActive) : term.isActive;
  const isDefault = input.isDefault !== undefined ? asBool(input.isDefault, term.isDefault) : term.isDefault;

  return prisma.$transaction(async (tx) => {
    if (isDefault && !term.isDefault) {
      await tx.planTerm.updateMany({ where: { planId: term.planId }, data: { isDefault: false } });
    }
    return tx.planTerm.update({
      where: { id: termId },
      data: { label, priceEtb, periodDays, sortOrder, isActive, isDefault },
    });
  });
}

/** Catalog. Deletes a plan price. */
export async function deletePlanTerm(termId: string) {
  const term = await prisma.planTerm.findUnique({ where: { id: termId } });
  if (!term) throw new AppError('Term not found', 404);

  const orders = await prisma.paymentOrder.count({ where: { planTermId: termId } });
  if (orders > 0) {
    throw new AppError('Cannot delete a term linked to payment orders — deactivate it instead.', 400);
  }

  await prisma.planTerm.delete({ where: { id: termId } });
  return { ok: true };
}

/** Catalog. Price shown on a plan card. */
export function planDisplayFromTerms(plan: { priceEtb: number; terms?: { priceEtb: number; label: string; periodDays: number; isDefault?: boolean }[] }) {
  const terms = plan.terms ?? [];
  const pick = terms.find((t) => t.isDefault) ?? terms[0];
  if (pick) return formatTermPrice(pick);
  return formatPlanPrice(plan.priceEtb);
}

/** Catalog. Enough of a price to compare monthly and yearly. */
export type PlanTermLike = {
  id: string;
  code: string;
  priceEtb: number;
  label: string;
  periodDays: number;
  isDefault?: boolean;
};

/** Catalog. Monthly or yearly price on a plan. */
export function pickPlanTermForPeriod(
  terms: PlanTermLike[] | undefined,
  period: 'monthly' | 'yearly',
): PlanTermLike | null {
  if (!terms?.length) return null;
  const wantYearly = period === 'yearly';
  const byCode = terms.find((t) => t.code.toUpperCase() === (wantYearly ? 'YEARLY' : 'MONTHLY'));
  if (byCode) return byCode;
  const byDays = terms.find((t) =>
    wantYearly ? t.periodDays >= 360 : t.periodDays >= 20 && t.periodDays <= 35,
  );
  return byDays ?? null;
}

/** Catalog. Percent and birr saved by paying yearly. */
export type YearlySavingsBreakdown = { percent: number; etbSaved: number };

/** Compare 12× monthly vs yearly term price. */
export function yearlySavingsBreakdown(
  monthly: PlanTermLike | null,
  yearly: PlanTermLike | null,
): YearlySavingsBreakdown | null {
  if (!monthly || !yearly || monthly.priceEtb <= 0 || yearly.priceEtb <= 0) return null;
  if (monthly.id === yearly.id) return null;
  if (monthly.periodDays > 35 || yearly.periodDays < 360) return null;
  // Same ETB on both terms usually means yearly price was entered as a monthly amount
  if (yearly.priceEtb === monthly.priceEtb) return null;

  const fullYear = monthly.priceEtb * 12;
  if (fullYear <= yearly.priceEtb) return null;

  const etbSaved = fullYear - yearly.priceEtb;
  const percent = Math.round((etbSaved / fullYear) * 100);
  if (percent < 1 || etbSaved < 1) return null;

  return { percent, etbSaved };
}

/** e.g. 17 when yearly is ~2 months cheaper than 12× monthly */
export function yearlySavingsPercent(monthly: PlanTermLike | null, yearly: PlanTermLike | null): number | null {
  return yearlySavingsBreakdown(monthly, yearly)?.percent ?? null;
}

/** Catalog. Sentence for the yearly savings on the pricing page. */
export function formatYearlySavingsOffer(monthly: PlanTermLike | null, yearly: PlanTermLike | null): string | null {
  const savings = yearlySavingsBreakdown(monthly, yearly);
  if (!savings) return null;
  return `Save ${savings.percent}% (${savings.etbSaved.toLocaleString()} ETB) with yearly billing`;
}

/** Catalog. One plan by its code. */
export async function getPlanByCode(code: string) {
  return prisma.plan.findUnique({ where: { code: code.trim().toUpperCase() } });
}

/** Catalog. One plan by id. */
export async function getPlanById(id: string) {
  return prisma.plan.findUnique({ where: { id } });
}

/** Catalog. Plan assigned to a new account. */
export async function getDefaultPlan() {
  const preferred = await prisma.plan.findFirst({
    where: { isDefault: true, isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
  if (preferred) return preferred;
  const fallback = await prisma.plan.findFirst({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
  });
  if (!fallback) throw new AppError('No active subscription plans configured', 500);
  return fallback;
}

/** Catalog. Plan that customers can still buy. */
export async function requireActivePlan(code: string) {
  const plan = await getPlanByCode(code);
  if (!plan || !plan.isActive) throw new AppError('Plan not found or inactive', 404);
  return plan;
}

/** Catalog. Adds a plan. */
export async function createPlan(input: PlanInput) {
  const label = String(input.label || '').trim();
  if (label.length < 2) throw new AppError('Plan name is required', 400);
  const code = slugCode(String(input.code || label));
  if (!code) throw new AppError('Plan code is required', 400);

  const existing = await prisma.plan.findUnique({ where: { code } });
  if (existing) throw new AppError('Plan code already exists', 409);

  const monthlyLimit = asInt(input.monthlyLimit, 'Monthly limit', 1);
  const priceEtb = asInt(input.priceEtb ?? 0, 'Price', 0);
  const sortOrder = asInt(input.sortOrder ?? 0, 'Sort order', 0);
  const isActive = asBool(input.isActive, true);
  const isDefault = asBool(input.isDefault, false);

  return prisma.$transaction(async (tx) => {
    if (isDefault) {
      await tx.plan.updateMany({ data: { isDefault: false } });
    }
    return tx.plan.create({
      data: {
        code,
        label,
        monthlyLimit,
        priceEtb,
        description: input.description ? String(input.description).trim() : null,
        sortOrder,
        isActive,
        isDefault,
      },
    });
  });
}

/** Catalog. Saves a plan. */
export async function updatePlan(id: string, input: PlanInput) {
  const plan = await prisma.plan.findUnique({ where: { id } });
  if (!plan) throw new AppError('Plan not found', 404);

  const label = input.label !== undefined ? String(input.label).trim() : plan.label;
  if (label.length < 2) throw new AppError('Plan name is required', 400);

  const monthlyLimit =
    input.monthlyLimit !== undefined ? asInt(input.monthlyLimit, 'Monthly limit', 1) : plan.monthlyLimit;
  const priceEtb = input.priceEtb !== undefined ? asInt(input.priceEtb, 'Price', 0) : plan.priceEtb;
  const sortOrder = input.sortOrder !== undefined ? asInt(input.sortOrder, 'Sort order', 0) : plan.sortOrder;
  const isActive = input.isActive !== undefined ? asBool(input.isActive, plan.isActive) : plan.isActive;
  const isDefault = input.isDefault !== undefined ? asBool(input.isDefault, plan.isDefault) : plan.isDefault;

  if (!isActive && plan.isDefault) {
    throw new AppError('Disable another plan as default before deactivating the default plan', 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (isDefault && !plan.isDefault) {
      await tx.plan.updateMany({ data: { isDefault: false } });
    }
    const row = await tx.plan.update({
      where: { id },
      data: {
        label,
        monthlyLimit,
        priceEtb,
        description:
          input.description !== undefined
            ? String(input.description || '').trim() || null
            : plan.description,
        sortOrder,
        isActive,
        isDefault: isDefault || plan.isDefault,
      },
    });

    // Keep subscriber entitlements in sync with catalog edits
    if (monthlyLimit !== plan.monthlyLimit) {
      await tx.user.updateMany({
        where: { plan: plan.code, role: 'USER' },
        data: { monthlyLimit },
      });
    }

    return row;
  });

  return updated;
}

/** Catalog. Deletes a plan that nobody is using. */
export async function deletePlan(id: string) {
  const plan = await prisma.plan.findUnique({ where: { id } });
  if (!plan) throw new AppError('Plan not found', 404);
  if (plan.isDefault) throw new AppError('Cannot delete the default plan', 400);

  const users = await prisma.user.count({ where: { plan: plan.code } });
  if (users > 0) {
    throw new AppError(`Cannot delete — ${users} user(s) are on this plan. Reassign them first.`, 400);
  }

  await prisma.plan.delete({ where: { id } });
  return { ok: true };
}

/** Catalog. Credit packs. */
export async function listCreditPacks(opts: { activeOnly?: boolean } = {}) {
  return prisma.creditPack.findMany({
    where: opts.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { credits: 'asc' }],
  });
}

/** Catalog. One credit pack. */
export async function getCreditPackById(id: string) {
  return prisma.creditPack.findUnique({ where: { id } });
}

/** Catalog. Pack that customers can still buy. */
export async function requireActiveCreditPack(id: string) {
  const pack = await getCreditPackById(id);
  if (!pack || !pack.isActive) throw new AppError('Credit pack not found or inactive', 404);
  return pack;
}

/** Catalog. Adds a credit pack. */
export async function createCreditPack(input: CreditPackInput) {
  const label = String(input.label || '').trim();
  if (label.length < 2) throw new AppError('Pack label is required', 400);
  const credits = asInt(input.credits, 'Credits', 1);
  const priceEtb = asInt(input.priceEtb ?? 0, 'Price', 0);
  const sortOrder = asInt(input.sortOrder ?? 0, 'Sort order', 0);
  const isActive = asBool(input.isActive, true);

  return prisma.creditPack.create({
    data: { label, credits, priceEtb, sortOrder, isActive },
  });
}

/** Catalog. Saves a credit pack. */
export async function updateCreditPack(id: string, input: CreditPackInput) {
  const pack = await prisma.creditPack.findUnique({ where: { id } });
  if (!pack) throw new AppError('Credit pack not found', 404);

  return prisma.creditPack.update({
    where: { id },
    data: {
      label: input.label !== undefined ? String(input.label).trim() : pack.label,
      credits: input.credits !== undefined ? asInt(input.credits, 'Credits', 1) : pack.credits,
      priceEtb: input.priceEtb !== undefined ? asInt(input.priceEtb, 'Price', 0) : pack.priceEtb,
      sortOrder: input.sortOrder !== undefined ? asInt(input.sortOrder, 'Sort order', 0) : pack.sortOrder,
      isActive: input.isActive !== undefined ? asBool(input.isActive, pack.isActive) : pack.isActive,
    },
  });
}

/** Catalog. Deletes a credit pack. */
export async function deleteCreditPack(id: string) {
  const pack = await prisma.creditPack.findUnique({ where: { id } });
  if (!pack) throw new AppError('Credit pack not found', 404);
  await prisma.creditPack.delete({ where: { id } });
  return { ok: true };
}

/** Seed / bootstrap defaults if catalog is empty */
export async function ensureCatalogDefaults(client = prisma) {
  const planCount = await client.plan.count();
  if (planCount === 0) {
    await client.plan.createMany({
      data: [
        {
          code: 'FREE',
          label: 'Free',
          monthlyLimit: 100,
          priceEtb: 0,
          sortOrder: 0,
          isActive: true,
          isDefault: true,
          description: 'Starter plan for evaluation',
        },
        {
          code: 'PRO',
          label: 'Pro',
          monthlyLimit: 2000,
          priceEtb: 199,
          sortOrder: 1,
          isActive: true,
          isDefault: false,
          description: 'For growing products',
        },
        {
          code: 'BUSINESS',
          label: 'Business',
          monthlyLimit: 50000,
          priceEtb: 499,
          sortOrder: 2,
          isActive: true,
          isDefault: false,
          description: 'High-volume production',
        },
      ],
    });
  }

  await ensurePlanTermsDefaults(client);

  const packCount = await client.creditPack.count();
  if (packCount === 0) {
    await client.creditPack.createMany({
      data: [
        { label: '100 verifications', credits: 100, priceEtb: 49, sortOrder: 0, isActive: true },
        { label: '500 verifications', credits: 500, priceEtb: 199, sortOrder: 1, isActive: true },
        { label: '2,000 verifications', credits: 2000, priceEtb: 699, sortOrder: 2, isActive: true },
        { label: '10,000 verifications', credits: 10000, priceEtb: 2499, sortOrder: 3, isActive: true },
      ],
    });
  }
}

/** Catalog. Sort position used to tell a higher plan from a lower one. */
export function planRankValue(sortOrder: number) {
  return sortOrder;
}

/** Create billing terms for paid plans; backfill from legacy priceEtb when missing. */
export async function ensurePlanTermsDefaults(client: Prisma.TransactionClient | typeof prisma = prisma) {
  const paidPlans = await client.plan.findMany({
    where: { OR: [{ priceEtb: { gt: 0 } }, { code: { in: ['PRO', 'BUSINESS'] } }] },
  });

  for (const plan of paidPlans) {
    const count = await client.planTerm.count({ where: { planId: plan.id } });
    if (count > 0) continue;

    const monthlyPrice = plan.priceEtb > 0 ? plan.priceEtb : plan.code === 'BUSINESS' ? 499 : 199;
    await client.planTerm.createMany({
      data: [
        {
          planId: plan.id,
          code: 'MONTHLY',
          label: 'Monthly',
          priceEtb: monthlyPrice,
          periodDays: 30,
          sortOrder: 0,
          isActive: true,
          isDefault: true,
        },
        {
          planId: plan.id,
          code: 'YEARLY',
          label: 'Yearly',
          priceEtb: Math.round(monthlyPrice * 10),
          periodDays: 365,
          sortOrder: 10,
          isActive: true,
          isDefault: false,
        },
      ],
    });
  }
}

export type { Prisma };
