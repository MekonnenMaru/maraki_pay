import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../shared/utils/errors';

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

export function formatPlanPrice(priceEtb: number) {
  if (priceEtb <= 0) return '0 ETB';
  return `${priceEtb.toLocaleString()} ETB/mo`;
}

export async function listPlans(opts: { activeOnly?: boolean } = {}) {
  return prisma.plan.findMany({
    where: opts.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
  });
}

export async function getPlanByCode(code: string) {
  return prisma.plan.findUnique({ where: { code: code.trim().toUpperCase() } });
}

export async function getPlanById(id: string) {
  return prisma.plan.findUnique({ where: { id } });
}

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

export async function requireActivePlan(code: string) {
  const plan = await getPlanByCode(code);
  if (!plan || !plan.isActive) throw new AppError('Plan not found or inactive', 404);
  return plan;
}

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

export async function listCreditPacks(opts: { activeOnly?: boolean } = {}) {
  return prisma.creditPack.findMany({
    where: opts.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { credits: 'asc' }],
  });
}

export async function getCreditPackById(id: string) {
  return prisma.creditPack.findUnique({ where: { id } });
}

export async function requireActiveCreditPack(id: string) {
  const pack = await getCreditPackById(id);
  if (!pack || !pack.isActive) throw new AppError('Credit pack not found or inactive', 404);
  return pack;
}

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

export function planRankValue(sortOrder: number) {
  return sortOrder;
}

export type { Prisma };
