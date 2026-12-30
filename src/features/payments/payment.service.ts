import {
  PaymentOrderKind,
  PaymentOrderStatus,
  PaymentVerificationMode,
  Prisma,
  PrismaClient,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { writeAuditLog } from '../audit/audit.service';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import {
  getDefaultPlan,
  getDefaultPlanTerm,
  requireActiveCreditPack,
  requireActivePlan,
  requireActivePlanTerm,
  listPlans,
} from '../catalog/catalog.service';
import { changeOwnPlan, purchaseVerificationPack } from '../credits/credit.service';
import { activatePlanSubscription, switchToFreePlan } from '../subscription/subscription.service';
import {
  assertBillingReferenceAvailable,
  billingReceiverHints,
  isUnresolvedCbeLink,
  registerBillingReceipt,
  resolveBillingReference,
  verifyPaymentForBilling,
} from './billing-verify.service';
import { lockPaymentOrderForUpdate } from './payment-order.lock';

const OPEN_PAYMENT_STATUSES: PaymentOrderStatus[] = [
  PaymentOrderStatus.AWAITING_PAYMENT,
  PaymentOrderStatus.SUBMITTED,
];

/** Payments. Fields for a Telebirr, bank, or wallet method shown at checkout. */
export type PaymentMethodInput = {
  code?: string;
  label?: string;
  instructions?: string;
  accountName?: string | null;
  accountNumber?: string | null;
  qrImageUrl?: string | null;
  providerCode?: string | null;
  verificationMode?: string | null;
  sortOrder?: number | string;
  isActive?: string | boolean | null;
};

const DEFAULT_METHODS = [
  {
    code: 'TELEBIRR',
    label: 'Telebirr',
    instructions:
      'Send the exact amount to the Telebirr number below. Use your order ID as the remark if possible, then paste the transaction reference here.',
    accountName: 'Maraki Pay',
    accountNumber: '0911 000 000',
    providerCode: 'TELEBIRR',
    verificationMode: PaymentVerificationMode.AUTO,
    sortOrder: 10,
  },
  {
    code: 'CBE_BIRR',
    label: 'CBE Birr',
    instructions:
      'Transfer the exact amount via CBE Birr to the account below, then submit the payment reference for review.',
    accountName: 'Maraki Pay',
    accountNumber: '1000 0000 0000',
    providerCode: 'CBE_BIRR',
    verificationMode: PaymentVerificationMode.AUTO,
    sortOrder: 20,
  },
  {
    code: 'BANK_TRANSFER',
    label: 'Bank transfer',
    instructions:
      'Transfer the exact amount to our CBE account. Keep the FT reference and submit it after payment.',
    accountName: 'Maraki Pay PLC',
    accountNumber: '1000123456789',
    providerCode: 'CBE',
    verificationMode: PaymentVerificationMode.MANUAL,
    sortOrder: 30,
  },
] as const;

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

function parseVerificationMode(value: unknown): PaymentVerificationMode {
  return String(value || PaymentVerificationMode.MANUAL).toUpperCase() === PaymentVerificationMode.AUTO
    ? PaymentVerificationMode.AUTO
    : PaymentVerificationMode.MANUAL;
}

function normalizeAccount(value: string | null | undefined) {
  return String(value || '')
    .replace(/\s+/g, '')
    .trim();
}

function assertAutoVerifyReady(mode: PaymentVerificationMode, providerCode: string | null | undefined) {
  if (mode === PaymentVerificationMode.AUTO && !providerCode) {
    throw new AppError('Auto verify requires a linked provider', 400);
  }
}

/** Payments. Creates the built-in payment methods when they are missing. */
export async function ensurePaymentMethodDefaults(client: PrismaClient | typeof prisma = prisma) {
  for (const method of DEFAULT_METHODS) {
    const exists = await client.paymentMethod.findUnique({ where: { code: method.code } });
    if (exists) continue;
    await client.paymentMethod.create({
      data: { ...method, isActive: true },
    });
  }
}

/** Payments. Ways a customer can pay. */
export async function listPaymentMethods(opts: { activeOnly?: boolean } = {}) {
  return prisma.paymentMethod.findMany({
    where: opts.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
  });
}

/** Payments. One payment method. */
export async function getPaymentMethod(id: string) {
  return prisma.paymentMethod.findUnique({ where: { id } });
}

/** Payments. Adds a payment method. */
export async function createPaymentMethod(input: PaymentMethodInput) {
  const label = String(input.label || '').trim();
  if (label.length < 2) throw new AppError('Method name is required', 400);
  const code = slugCode(String(input.code || label));
  if (!code) throw new AppError('Method code is required', 400);

  const existing = await prisma.paymentMethod.findUnique({ where: { code } });
  if (existing) throw new AppError('Method code already exists', 409);

  const providerCode = input.providerCode ? slugCode(String(input.providerCode)) : null;
  const verificationMode = parseVerificationMode(input.verificationMode);
  assertAutoVerifyReady(verificationMode, providerCode);

  return prisma.paymentMethod.create({
    data: {
      code,
      label,
      instructions: String(input.instructions || '').trim() || 'Pay the exact amount and submit your reference.',
      accountName: input.accountName ? String(input.accountName).trim() : null,
      accountNumber: input.accountNumber ? String(input.accountNumber).trim() : null,
      qrImageUrl: input.qrImageUrl ? String(input.qrImageUrl).trim() : null,
      providerCode,
      verificationMode,
      sortOrder: asInt(input.sortOrder ?? 0, 'Sort order', 0),
      isActive: asBool(input.isActive, true),
    },
  });
}

/** Payments. Saves a payment method. */
export async function updatePaymentMethod(id: string, input: PaymentMethodInput) {
  const method = await getPaymentMethod(id);
  if (!method) throw new AppError('Payment method not found', 404);

  const nextProviderCode =
    input.providerCode !== undefined
      ? String(input.providerCode || '').trim()
        ? slugCode(String(input.providerCode))
        : null
      : method.providerCode;
  const nextVerificationMode =
    input.verificationMode !== undefined
      ? parseVerificationMode(input.verificationMode)
      : method.verificationMode;
  assertAutoVerifyReady(nextVerificationMode, nextProviderCode);

  return prisma.paymentMethod.update({
    where: { id },
    data: {
      label: input.label !== undefined ? String(input.label).trim() : undefined,
      instructions:
        input.instructions !== undefined ? String(input.instructions).trim() : undefined,
      accountName:
        input.accountName !== undefined
          ? String(input.accountName || '').trim() || null
          : undefined,
      accountNumber:
        input.accountNumber !== undefined
          ? String(input.accountNumber || '').trim() || null
          : undefined,
      qrImageUrl:
        input.qrImageUrl !== undefined ? String(input.qrImageUrl || '').trim() || null : undefined,
      providerCode: input.providerCode !== undefined ? nextProviderCode : undefined,
      verificationMode: input.verificationMode !== undefined ? nextVerificationMode : undefined,
      sortOrder: input.sortOrder !== undefined ? asInt(input.sortOrder, 'Sort order', 0) : undefined,
      isActive: input.isActive !== undefined ? asBool(input.isActive, method.isActive) : undefined,
    },
  });
}

/** Payments. Deletes a payment method. */
export async function deletePaymentMethod(id: string) {
  const method = await getPaymentMethod(id);
  if (!method) throw new AppError('Payment method not found', 404);
  const open = await prisma.paymentOrder.count({
    where: {
      methodId: id,
      status: { in: [PaymentOrderStatus.AWAITING_PAYMENT, PaymentOrderStatus.SUBMITTED] },
    },
  });
  if (open > 0) throw new AppError('Cannot delete a method with open payment orders', 400);
  return prisma.paymentMethod.delete({ where: { id } });
}

type ActorMeta = { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null };

/** Payments. Opens an order for a plan. */
export async function createPlanPaymentOrder(
  userId: string,
  planCode: string,
  methodId: string,
  meta: ActorMeta = {},
  planTermId?: string,
) {
  const plan = await requireActivePlan(planCode);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === UserRole.ADMIN) {
    // Admins get plans directly, without a payment order.
    const result = await changeOwnPlan(userId, plan.code, meta);
    return { immediate: true as const, result };
  }

  const defaultPlan = await getDefaultPlan();
  if (plan.code === defaultPlan.code) {
    const result = await switchToFreePlan(userId, meta);
    return { immediate: true as const, result };
  }

  const term = planTermId
    ? await requireActivePlanTerm(planTermId)
    : await getDefaultPlanTerm(plan.id);
  if (!term) {
    throw new AppError('No billing term configured for this plan — contact support.', 500);
  }
  if (term.planId !== plan.id) throw new AppError('Billing term does not match plan', 400);

  const method = await requireActiveMethod(methodId);
  const order = await prisma.paymentOrder.create({
    data: {
      userId,
      methodId: method.id,
      kind: PaymentOrderKind.PLAN,
      planCode: plan.code,
      planTermId: term.id,
      amountEtb: term.priceEtb,
      label: `${plan.label} (${term.label})`,
      status: PaymentOrderStatus.AWAITING_PAYMENT,
    },
    include: { method: true, planTerm: true },
  });

  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'PAYMENT_CREATED',
    targetType: 'PaymentOrder',
    targetId: order.id,
    description: `Created payment for ${order.label} (${order.amountEtb} ETB)`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { kind: order.kind, planCode: plan.code, planTermId: term.id, methodId: method.id },
  });

  return { immediate: false as const, order };
}

/** Payments. Opens an order for a credit pack. */
export async function createPackPaymentOrder(
  userId: string,
  packId: string,
  methodId: string,
  meta: ActorMeta = {},
) {
  const pack = await requireActiveCreditPack(packId);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === UserRole.ADMIN) {
    // Admins get packs directly, without a payment order.
    const result = await purchaseVerificationPack(userId, pack.id, meta);
    return { immediate: true as const, result };
  }

  if (pack.priceEtb <= 0) {
    const result = await purchaseVerificationPack(userId, pack.id, meta);
    return { immediate: true as const, result };
  }

  const method = await requireActiveMethod(methodId);
  const order = await prisma.paymentOrder.create({
    data: {
      userId,
      methodId: method.id,
      kind: PaymentOrderKind.CREDIT_PACK,
      creditPackId: pack.id,
      amountEtb: pack.priceEtb,
      label: pack.label,
      status: PaymentOrderStatus.AWAITING_PAYMENT,
    },
    include: { method: true },
  });

  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'PAYMENT_CREATED',
    targetType: 'PaymentOrder',
    targetId: order.id,
    description: `Created payment for ${order.label} (${order.amountEtb} ETB)`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { kind: order.kind, creditPackId: pack.id, methodId: method.id },
  });

  return { immediate: false as const, order };
}

async function requireActiveMethod(id: string) {
  const method = await getPaymentMethod(id);
  if (!method || !method.isActive) throw new AppError('Payment method not available', 404);
  return method;
}

/** Payments. One order owned by this account. */
export async function getPaymentOrderForUser(orderId: string, userId: string) {
  const order = await prisma.paymentOrder.findUnique({
    where: { id: orderId },
    include: { method: true },
  });
  if (!order || order.userId !== userId) throw new AppError('Payment order not found', 404);
  return order;
}

/** Payments. One order for an admin. */
export async function getPaymentOrderAdmin(orderId: string) {
  const order = await prisma.paymentOrder.findUnique({
    where: { id: orderId },
    include: {
      method: true,
      user: { select: { id: true, name: true, email: true, plan: true } },
      reviewedBy: { select: { id: true, name: true, email: true } },
    },
  });
  if (!order) throw new AppError('Payment order not found', 404);
  return order;
}

/** Payments. Orders for the signed-in account. */
export async function listMyPaymentOrders(userId: string, query: Record<string, unknown> = {}) {
  const { page, limit, skip } = parsePagination(query, { limit: 20 });
  const where: Prisma.PaymentOrderWhereInput = { userId };
  if (typeof query.status === 'string' && query.status) {
    where.status = query.status as PaymentOrderStatus;
  }
  const [items, total] = await Promise.all([
    prisma.paymentOrder.findMany({
      where,
      include: { method: true },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.paymentOrder.count({ where }),
  ]);
  return { items, pagination: paginationMeta(page, limit, total) };
}

/** Payments. All orders. */
export async function listAdminPaymentOrders(query: Record<string, unknown> = {}) {
  const { page, limit, skip } = parsePagination(query, { limit: 30 });
  const where: Prisma.PaymentOrderWhereInput = {};
  if (typeof query.status === 'string' && query.status) {
    where.status = query.status as PaymentOrderStatus;
  } else {
    where.status = { in: [PaymentOrderStatus.SUBMITTED, PaymentOrderStatus.AWAITING_PAYMENT] };
  }
  if (typeof query.q === 'string' && query.q.trim()) {
    const q = query.q.trim();
    where.OR = [
      { label: { contains: q } },
      { paymentReference: { contains: q } },
      { user: { email: { contains: q } } },
      { user: { name: { contains: q } } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.paymentOrder.findMany({
      where,
      include: {
        method: true,
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.paymentOrder.count({ where }),
  ]);
  return { items, pagination: paginationMeta(page, limit, total) };
}

/** Payments. Customer submits the transaction number for an open order. */
export async function submitPaymentReference(
  orderId: string,
  userId: string,
  reference: string,
  meta: ActorMeta = {},
) {
  const ref = String(reference || '').trim();
  if (ref.length < 4) throw new AppError('Enter a valid payment reference', 400);

  // Asks CBE about receipt links, so it runs before the row lock.
  const target = await prisma.paymentOrder.findUnique({
    where: { id: orderId },
    include: { method: true },
  });
  if (!target || target.userId !== userId) {
    throw new AppError('Payment order not found', 404);
  }
  const providerCode = target.method?.providerCode?.trim();
  const storedRef =
    providerCode && OPEN_PAYMENT_STATUSES.includes(target.status)
      ? await resolveBillingReference(providerCode, ref)
      : ref.slice(0, 120);

  const submitResult = await prisma.$transaction(async (tx) => {
    await lockPaymentOrderForUpdate(tx, orderId);

    const order = await tx.paymentOrder.findUnique({
      where: { id: orderId },
      include: { method: true, billingReceipt: true },
    });
    if (!order || order.userId !== userId) {
      throw new AppError('Payment order not found', 404);
    }

    if (order.status === PaymentOrderStatus.PAID || order.billingReceipt) {
      return { order, autoPaidEarly: true as const, skipAutoVerify: true as const, wroteSubmit: false };
    }

    if (!OPEN_PAYMENT_STATUSES.includes(order.status)) {
      throw new AppError('This payment can no longer be updated', 400);
    }

    if (providerCode) {
      await assertBillingReferenceAvailable(providerCode, storedRef, order.id);
    }

    const sameRef =
      order.paymentReference != null &&
      order.paymentReference.trim() === storedRef.slice(0, 120);

    if (order.status === PaymentOrderStatus.SUBMITTED && sameRef && !order.autoVerifyNote) {
      return {
        order,
        autoPaidEarly: false as const,
        skipAutoVerify: true as const,
        wroteSubmit: false,
      };
    }

    const updated = await tx.paymentOrder.update({
      where: { id: order.id },
      data: {
        paymentReference: storedRef.slice(0, 120),
        status: PaymentOrderStatus.SUBMITTED,
        autoVerifyNote: null,
      },
      include: { method: true },
    });

    return {
      order: updated,
      autoPaidEarly: false as const,
      skipAutoVerify: false as const,
      wroteSubmit: true,
    };
  });

  const { order: updated, autoPaidEarly, skipAutoVerify, wroteSubmit } = submitResult;

  if (autoPaidEarly) {
    return { order: updated, autoPaid: true as const };
  }

  if (wroteSubmit) {
    await writeAuditLog({
      actorUserId: meta.actorUserId ?? userId,
      action: 'PAYMENT_SUBMITTED',
      targetType: 'PaymentOrder',
      targetId: updated.id,
      description: `Submitted payment reference for ${updated.label}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reference: updated.paymentReference },
    });
  }

  if (skipAutoVerify) {
    return {
      order: updated,
      autoPaid: false as const,
      duplicateSubmit: true as const,
    };
  }

  if (updated.method?.verificationMode === PaymentVerificationMode.AUTO) {
    const auto = await tryAutoVerifyPaymentOrder(updated.id, meta);
    if (auto.autoPaid) {
      const paid = await getPaymentOrderForUser(orderId, userId);
      return { order: paid, autoPaid: true as const };
    }
    if (auto.note) {
      const pending = await prisma.paymentOrder.update({
        where: { id: updated.id },
        data: { autoVerifyNote: auto.note },
        include: { method: true },
      });
      return { order: pending, autoPaid: false as const, autoVerifyNote: auto.note };
    }
  }

  return { order: updated, autoPaid: false as const };
}

async function tryAutoVerifyPaymentOrder(orderId: string, meta: ActorMeta) {
  const locked = await prisma.$transaction(async (tx) => {
    await lockPaymentOrderForUpdate(tx, orderId);
    const order = await tx.paymentOrder.findUnique({
      where: { id: orderId },
      include: { method: true, billingReceipt: true },
    });
    if (!order) return { kind: 'missing' as const };
    if (order.status === PaymentOrderStatus.PAID || order.billingReceipt) {
      return { kind: 'paid' as const, order };
    }
    if (order.status !== PaymentOrderStatus.SUBMITTED) {
      return { kind: 'not_ready' as const };
    }
    return { kind: 'proceed' as const, order };
  });

  if (locked.kind === 'missing' || locked.kind === 'not_ready') {
    return { autoPaid: false as const };
  }
  if (locked.kind === 'paid') {
    return { autoPaid: true as const };
  }

  const order = locked.order;
  if (!order.method || order.method.verificationMode !== PaymentVerificationMode.AUTO) {
    return { autoPaid: false as const };
  }
  if (!order.method.providerCode) {
    return {
      autoPaid: false as const,
      note: 'Auto verify is enabled but no provider is linked — an admin will review manually.',
    };
  }
  if (!order.paymentReference) {
    return { autoPaid: false as const, note: 'Missing payment reference for auto verify.' };
  }

  const receiver = normalizeAccount(order.method.accountNumber);
  const hints = billingReceiverHints(order.method.accountNumber);
  try {
    const result = await verifyPaymentForBilling({
      providerCode: order.method.providerCode,
      reference: order.paymentReference,
      amountEtb: order.amountEtb,
      receiverAccount: receiver,
      accountSuffix: hints.accountSuffix,
      phoneNumber: hints.phoneNumber,
    });

    if (result.verified) {
      await confirmPaymentOrder(order.id, null, meta, {
        auto: true,
        billingSnapshot: result.rawResponse,
      });
      return { autoPaid: true as const };
    }

    const note =
      result.errorMessage ||
      (result.riskFlags.length
        ? `Auto verify failed: ${result.riskFlags.join(', ').replace(/_/g, ' ').toLowerCase()}`
        : 'Payment reference could not be verified automatically.');

    return { autoPaid: false as const, note: `${note} An admin will review manually.` };
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Auto verification failed';
    return { autoPaid: false as const, note: `${message}. An admin will review manually.` };
  }
}

/** Payments. Customer cancels an open order. */
export async function cancelPaymentOrder(orderId: string, userId: string, meta: ActorMeta = {}) {
  const order = await getPaymentOrderForUser(orderId, userId);
  if (
    order.status !== PaymentOrderStatus.AWAITING_PAYMENT &&
    order.status !== PaymentOrderStatus.SUBMITTED
  ) {
    throw new AppError('Only open payments can be cancelled', 400);
  }

  const updated = await prisma.paymentOrder.update({
    where: { id: order.id },
    data: { status: PaymentOrderStatus.CANCELLED },
  });

  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'PAYMENT_CANCELLED',
    targetType: 'PaymentOrder',
    targetId: order.id,
    description: `Cancelled payment for ${order.label}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}

/** Payments. FT number for an open order that still holds a CBE link. Runs before the row lock. */
async function resolveOrderReference(orderId: string): Promise<{ from: string; to: string } | null> {
  const order = await prisma.paymentOrder.findUnique({
    where: { id: orderId },
    include: { method: true },
  });
  const from = order?.paymentReference?.trim();
  const providerCode = order?.method?.providerCode?.trim();
  if (!order || !from || !providerCode || !OPEN_PAYMENT_STATUSES.includes(order.status)) return null;
  if (!isUnresolvedCbeLink(providerCode, from)) return null;
  return { from, to: await resolveBillingReference(providerCode, from) };
}

/** Payments. Marks an order paid and applies the plan or credits. */
export async function confirmPaymentOrder(
  orderId: string,
  adminUserId: string | null,
  meta: ActorMeta = {},
  options: { auto?: boolean; billingSnapshot?: Record<string, unknown> } = {},
) {
  const resolved = await resolveOrderReference(orderId);
  const markPaid = await prisma.$transaction(async (tx) => {
    await lockPaymentOrderForUpdate(tx, orderId);

    const order = await tx.paymentOrder.findUnique({
      where: { id: orderId },
      include: {
        method: true,
        user: { select: { id: true, name: true, email: true, plan: true } },
        billingReceipt: true,
      },
    });
    if (!order) throw new AppError('Payment order not found', 404);

    if (order.status === PaymentOrderStatus.PAID || order.billingReceipt) {
      return { order, alreadyPaid: true as const };
    }
    if (order.status === PaymentOrderStatus.CANCELLED || order.status === PaymentOrderStatus.REJECTED) {
      throw new AppError('Cannot confirm a closed payment', 400);
    }
    if (!OPEN_PAYMENT_STATUSES.includes(order.status)) {
      throw new AppError('Cannot confirm this payment in its current state', 400);
    }

    const providerCode = order.method?.providerCode?.trim();
    let paymentReference = order.paymentReference?.trim();
    if (resolved && paymentReference === resolved.from) paymentReference = resolved.to;
    if (providerCode && paymentReference && isUnresolvedCbeLink(providerCode, paymentReference)) {
      throw new AppError(
        'CBE did not confirm this receipt link, so we cannot check if it was already used. Try again later, or ask the customer to submit the FT number.',
        409,
        'CBE_LINK_UNRESOLVED',
      );
    }
    if (providerCode && paymentReference) {
      await assertBillingReferenceAvailable(providerCode, paymentReference, order.id);
    }

    const marked = await tx.paymentOrder.updateMany({
      where: { id: order.id, status: { in: OPEN_PAYMENT_STATUSES } },
      data: {
        status: PaymentOrderStatus.PAID,
        paidAt: new Date(),
        paymentReference,
        reviewedById: adminUserId,
        autoVerifyNote: options.auto ? null : undefined,
      },
    });
    if (marked.count === 0) {
      const again = await tx.paymentOrder.findUnique({
        where: { id: orderId },
        include: {
          method: true,
          user: { select: { id: true, name: true, email: true, plan: true } },
          billingReceipt: true,
        },
      });
      if (again?.status === PaymentOrderStatus.PAID || again?.billingReceipt) {
        return { order: again, alreadyPaid: true as const };
      }
      throw new AppError('Payment could not be confirmed — try again', 409);
    }

    if (providerCode && paymentReference) {
      await registerBillingReceipt({
        providerCode,
        reference: paymentReference,
        paymentOrderId: order.id,
        userId: order.userId,
        amountEtb: order.amountEtb,
        rawResponse: options.billingSnapshot,
        client: tx,
      });
    }

    const paid = await tx.paymentOrder.findUnique({
      where: { id: order.id },
      include: { method: true, user: { select: { id: true, name: true, email: true } } },
    });
    if (!paid) throw new AppError('Payment order not found', 404);

    return { order: paid, alreadyPaid: false as const, grant: order };
  });

  if (markPaid.alreadyPaid) {
    return markPaid.order;
  }

  const grantSource = markPaid.grant;
  if (grantSource.kind === PaymentOrderKind.PLAN) {
    if (!grantSource.planCode) throw new AppError('Plan payment is missing plan code', 500);
    let termId = grantSource.planTermId;
    if (!termId) {
      const planRow = await requireActivePlan(grantSource.planCode);
      const fallback = await getDefaultPlanTerm(planRow.id);
      if (!fallback) throw new AppError('Plan payment is missing billing term', 500);
      termId = fallback.id;
    }
    await activatePlanSubscription(
      grantSource.userId,
      grantSource.planCode,
      termId,
      {
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        actorUserId: adminUserId ?? grantSource.userId,
      },
    );
  } else if (grantSource.kind === PaymentOrderKind.CREDIT_PACK) {
    if (!grantSource.creditPackId) throw new AppError('Pack payment is missing pack id', 500);
    await purchaseVerificationPack(grantSource.userId, grantSource.creditPackId, {
      actorUserId: adminUserId ?? grantSource.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  await writeAuditLog({
    actorUserId: adminUserId ?? grantSource.userId,
    action: 'PAYMENT_PAID',
    targetType: 'PaymentOrder',
    targetId: grantSource.id,
    description: options.auto
      ? `Auto-verified payment for ${grantSource.label} (${grantSource.amountEtb} ETB)`
      : `Confirmed payment for ${grantSource.label} (${grantSource.amountEtb} ETB)`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { userId: grantSource.userId, kind: grantSource.kind, auto: Boolean(options.auto) },
  });

  return markPaid.order;
}

/** Payments. Rejects an order and stores the admin note. */
export async function rejectPaymentOrder(
  orderId: string,
  adminUserId: string,
  note: string,
  meta: ActorMeta = {},
) {
  const order = await getPaymentOrderAdmin(orderId);
  if (order.status === PaymentOrderStatus.PAID) throw new AppError('Cannot reject a paid order', 400);
  if (order.status === PaymentOrderStatus.CANCELLED) throw new AppError('Order already cancelled', 400);

  const updated = await prisma.paymentOrder.update({
    where: { id: order.id },
    data: {
      status: PaymentOrderStatus.REJECTED,
      adminNote: String(note || '').trim().slice(0, 500) || 'Rejected by admin',
      reviewedById: adminUserId,
    },
  });

  await writeAuditLog({
    actorUserId: adminUserId,
    action: 'PAYMENT_REJECTED',
    targetType: 'PaymentOrder',
    targetId: order.id,
    description: `Rejected payment for ${order.label}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { note: updated.adminNote },
  });

  return updated;
}

/** Payments. How many orders are still waiting. */
export async function countOpenPayments() {
  return prisma.paymentOrder.count({
    where: { status: { in: [PaymentOrderStatus.SUBMITTED, PaymentOrderStatus.AWAITING_PAYMENT] } },
  });
}

/** Helper for checkout UI: active methods + plans for labels */
export async function checkoutContext() {
  const [methods, plans] = await Promise.all([
    listPaymentMethods({ activeOnly: true }),
    listPlans({ activeOnly: true }),
  ]);
  return { methods, plans };
}
