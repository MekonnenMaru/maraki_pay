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
  requireActiveCreditPack,
  requireActivePlan,
  listPlans,
} from '../catalog/catalog.service';
import { changeOwnPlan, purchaseVerificationPack } from '../credits/credit.service';
import { verifyTransaction } from '../verification/verification.service';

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

export async function ensurePaymentMethodDefaults(client: PrismaClient | typeof prisma = prisma) {
  for (const method of DEFAULT_METHODS) {
    await client.paymentMethod.upsert({
      where: { code: method.code },
      update: {},
      create: { ...method, isActive: true },
    });
  }
}

export async function listPaymentMethods(opts: { activeOnly?: boolean } = {}) {
  return prisma.paymentMethod.findMany({
    where: opts.activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
  });
}

export async function getPaymentMethod(id: string) {
  return prisma.paymentMethod.findUnique({ where: { id } });
}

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

export async function createPlanPaymentOrder(
  userId: string,
  planCode: string,
  methodId: string,
  meta: ActorMeta = {},
) {
  const plan = await requireActivePlan(planCode);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === UserRole.ADMIN) throw new ForbiddenError('Admin accounts do not buy plans');
  if (user.plan === plan.code) throw new AppError('You are already on this plan', 400);

  if (plan.priceEtb <= 0) {
    const result = await changeOwnPlan(userId, plan.code, meta);
    return { immediate: true as const, result };
  }

  const method = await requireActiveMethod(methodId);
  const order = await prisma.paymentOrder.create({
    data: {
      userId,
      methodId: method.id,
      kind: PaymentOrderKind.PLAN,
      planCode: plan.code,
      amountEtb: plan.priceEtb,
      label: `${plan.label} plan`,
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
    metadata: { kind: order.kind, planCode: plan.code, methodId: method.id },
  });

  return { immediate: false as const, order };
}

export async function createPackPaymentOrder(
  userId: string,
  packId: string,
  methodId: string,
  meta: ActorMeta = {},
) {
  const pack = await requireActiveCreditPack(packId);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');
  if (user.role === UserRole.ADMIN) throw new ForbiddenError('Admin accounts do not purchase packs');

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

export async function getPaymentOrderForUser(orderId: string, userId: string) {
  const order = await prisma.paymentOrder.findUnique({
    where: { id: orderId },
    include: { method: true },
  });
  if (!order || order.userId !== userId) throw new AppError('Payment order not found', 404);
  return order;
}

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

export async function submitPaymentReference(
  orderId: string,
  userId: string,
  reference: string,
  meta: ActorMeta = {},
) {
  const ref = String(reference || '').trim();
  if (ref.length < 4) throw new AppError('Enter a valid payment reference', 400);

  const order = await getPaymentOrderForUser(orderId, userId);
  if (
    order.status !== PaymentOrderStatus.AWAITING_PAYMENT &&
    order.status !== PaymentOrderStatus.SUBMITTED
  ) {
    throw new AppError('This payment can no longer be updated', 400);
  }

  const updated = await prisma.paymentOrder.update({
    where: { id: order.id },
    data: {
      paymentReference: ref.slice(0, 120),
      status: PaymentOrderStatus.SUBMITTED,
      autoVerifyNote: null,
    },
    include: { method: true },
  });

  await writeAuditLog({
    actorUserId: meta.actorUserId ?? userId,
    action: 'PAYMENT_SUBMITTED',
    targetType: 'PaymentOrder',
    targetId: order.id,
    description: `Submitted payment reference for ${order.label}`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { reference: updated.paymentReference },
  });

  if (updated.method?.verificationMode === PaymentVerificationMode.AUTO) {
    const auto = await tryAutoVerifyPaymentOrder(updated.id, meta);
    if (auto.autoPaid) {
      const paid = await getPaymentOrderForUser(orderId, userId);
      return { order: paid, autoPaid: true as const };
    }
    if (auto.note) {
      const pending = await prisma.paymentOrder.update({
        where: { id: order.id },
        data: { autoVerifyNote: auto.note },
        include: { method: true },
      });
      return { order: pending, autoPaid: false as const, autoVerifyNote: auto.note };
    }
  }

  return { order: updated, autoPaid: false as const };
}

async function tryAutoVerifyPaymentOrder(orderId: string, meta: ActorMeta) {
  const order = await prisma.paymentOrder.findUnique({
    where: { id: orderId },
    include: { method: true },
  });
  if (!order?.method || order.method.verificationMode !== PaymentVerificationMode.AUTO) {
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
  try {
    const result = await verifyTransaction(
      order.userId,
      {
        provider: order.method.providerCode,
        reference: order.paymentReference,
        amount: order.amountEtb,
        receiver: receiver || undefined,
        merchantAccount: receiver || undefined,
      },
      {
        billing: true,
        endpoint: '/internal/payment-verify',
        method: 'POST',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    );

    if (result.verified) {
      await confirmPaymentOrder(order.id, null, meta, { auto: true });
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

export async function confirmPaymentOrder(
  orderId: string,
  adminUserId: string | null,
  meta: ActorMeta = {},
  options: { auto?: boolean } = {},
) {
  const order = await getPaymentOrderAdmin(orderId);
  if (order.status === PaymentOrderStatus.PAID) throw new AppError('Already marked paid', 400);
  if (order.status === PaymentOrderStatus.CANCELLED || order.status === PaymentOrderStatus.REJECTED) {
    throw new AppError('Cannot confirm a closed payment', 400);
  }

  if (order.kind === PaymentOrderKind.PLAN) {
    if (!order.planCode) throw new AppError('Plan payment is missing plan code', 500);
    await changeOwnPlan(order.userId, order.planCode, {
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  } else if (order.kind === PaymentOrderKind.CREDIT_PACK) {
    if (!order.creditPackId) throw new AppError('Pack payment is missing pack id', 500);
    await purchaseVerificationPack(order.userId, order.creditPackId, {
      actorUserId: adminUserId ?? order.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  const updated = await prisma.paymentOrder.update({
    where: { id: order.id },
    data: {
      status: PaymentOrderStatus.PAID,
      paidAt: new Date(),
      reviewedById: adminUserId,
      autoVerifyNote: options.auto ? null : undefined,
    },
    include: { method: true, user: { select: { id: true, name: true, email: true } } },
  });

  await writeAuditLog({
    actorUserId: adminUserId ?? order.userId,
    action: 'PAYMENT_PAID',
    targetType: 'PaymentOrder',
    targetId: order.id,
    description: options.auto
      ? `Auto-verified payment for ${order.label} (${order.amountEtb} ETB)`
      : `Confirmed payment for ${order.label} (${order.amountEtb} ETB)`,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    metadata: { userId: order.userId, kind: order.kind, auto: Boolean(options.auto) },
  });

  return updated;
}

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
