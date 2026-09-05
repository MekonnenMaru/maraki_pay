import {
  Prisma,
  VerificationAttemptStatus,
  VerificationStatus,
} from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { getProviderAdapter } from '../providers/providers';
import { extractTelebirrReference } from '../providers/telebirr/telebirr.parser';
import { getActiveProviderByCode } from '../providers/provider.service';
import { applyCreditChange, getPurchasedTopUpThisMonth } from '../credits/credit.service';
import { recordApiUsage } from '../usage/usage.service';
import { writeAuditLog } from '../audit/audit.service';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import { parseOptionalDate, startOfDay, startOfMonth } from '../../shared/utils/requestMeta';
import { VerifyInput } from './verification.schema';

export type VerifyContext = {
  apiKeyId?: string | null;
  endpoint?: string;
  method?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  /** Platform billing verify — skips quota and credit deduction */
  billing?: boolean;
};

function runRiskChecks(
  result: { amount?: number; receiver?: string },
  input: VerifyInput,
): { score: number; flags: string[] } {
  const flags: string[] = [];
  let score = 0;

  if (input.amount && result.amount && Math.abs(input.amount - result.amount) > 0.01) {
    flags.push('AMOUNT_MISMATCH');
    score += 40;
  }

  if (input.receiver && result.receiver && input.receiver !== result.receiver) {
    flags.push('RECEIVER_MISMATCH');
    score += 50;
  }

  if (input.merchantAccount && result.receiver && input.merchantAccount !== result.receiver) {
    flags.push('MERCHANT_MISMATCH');
    score += 60;
  }

  return { score, flags };
}

function decimalToNumber(value: Prisma.Decimal | number | null | undefined) {
  if (value == null) return null;
  return typeof value === 'number' ? value : value.toNumber();
}

function formatVerifiedAt(date: Date): string {
  return date.toLocaleString('en-US', { timeZone: 'Africa/Addis_Ababa' });
}

type VerificationRecord = Parameters<typeof formatVerification>[0] & { createdAt?: Date };

export function formatCachedVerification(
  record: VerificationRecord,
  opts: { sameUser: boolean },
) {
  const base = formatVerification(record);
  const firstVerifiedAt = record.createdAt?.toISOString() ?? null;
  const when = record.createdAt ? formatVerifiedAt(record.createdAt) : 'an earlier time';

  if (opts.sameUser) {
    return {
      ...base,
      previouslyVerified: true,
      firstVerifiedAt,
      warning: `This transaction was already verified on ${when}. Returning cached result without charging another credit.`,
    };
  }

  return {
    ...base,
    verified: false,
    success: false,
    previouslyVerified: true,
    verifiedByAnotherAccount: true,
    firstVerifiedAt,
    warning: `This transaction was already verified by another account on ${when}.`,
  };
}

export function formatVerification(record: {
  requestId: string;
  status: VerificationStatus;
  provider?: { code: string; name: string } | null;
  reference: string;
  amount: Prisma.Decimal | number | null;
  currency: string;
  sender: string | null;
  receiver: string | null;
  transactionDate: Date | null;
  riskScore: number | null;
  riskFlags: unknown;
  errorCode?: string | null;
  errorMessage?: string | null;
  responseTimeMs?: number | null;
  rawResponse?: unknown;
}) {
  const flags = Array.isArray(record.riskFlags) ? (record.riskFlags as string[]) : [];
  const verified = record.status === VerificationStatus.VERIFIED;
  const raw =
    record.rawResponse && typeof record.rawResponse === 'object' && !Array.isArray(record.rawResponse)
      ? (record.rawResponse as Record<string, unknown>)
      : {};

  return {
    verified,
    success: verified,
    status: record.status,
    provider: record.provider?.code ?? null,
    providerName: record.provider?.name ?? null,
    reference: record.reference,
    amount: decimalToNumber(record.amount),
    currency: record.currency,
    sender: record.sender,
    receiver: record.receiver,
    transactionDate: record.transactionDate?.toISOString() ?? null,
    requestId: record.requestId,
    riskScore: record.riskScore,
    riskFlags: flags,
    errorCode: record.errorCode ?? null,
    errorMessage: record.errorMessage ?? null,
    responseTimeMs: record.responseTimeMs ?? null,
    rawResponse: raw,
  };
}

export type VerifyResult = ReturnType<typeof formatVerification> & {
  previouslyVerified?: boolean;
  firstVerifiedAt?: string | null;
  warning?: string;
  verifiedByAnotherAccount?: boolean;
};

async function assertQuota(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) {
    throw new ForbiddenError('Account is suspended');
  }
  if (user.verificationsPaused) {
    throw new ForbiddenError('Verifications are paused in Radar. Resume them to continue.');
  }
  if (user.credits < 1) {
    throw new ForbiddenError('Insufficient credits. Buy more verifications to continue.');
  }

  const [usedToday, usedThisMonth, topUpThisMonth] = await Promise.all([
    prisma.verification.count({
      where: { userId, createdAt: { gte: startOfDay() } },
    }),
    prisma.verification.count({
      where: { userId, createdAt: { gte: startOfMonth() } },
    }),
    getPurchasedTopUpThisMonth(userId),
  ]);

  if (user.radarDailyLimit != null && usedToday >= user.radarDailyLimit) {
    throw new ForbiddenError(
      `Daily Radar limit reached (${user.radarDailyLimit}/day). Raise or clear the limit in Radar.`,
    );
  }

  if (user.radarMonthlyLimit != null && usedThisMonth >= user.radarMonthlyLimit) {
    throw new ForbiddenError(
      `Monthly Radar limit reached (${user.radarMonthlyLimit}/mo). Raise or clear the limit in Radar.`,
    );
  }

  const effectiveLimit = user.monthlyLimit + topUpThisMonth;
  if (usedThisMonth >= effectiveLimit) {
    throw new ForbiddenError(
      'Monthly verification limit reached. Buy a verification pack for this month or upgrade your plan.',
    );
  }

  return user;
}

export async function verifyTransaction(
  userId: string,
  input: VerifyInput,
  context: VerifyContext = {},
): Promise<VerifyResult> {
  const provider = await getActiveProviderByCode(input.provider);
  let reference = input.reference.trim();
  if (provider.code.toUpperCase() === 'TELEBIRR') {
    reference = extractTelebirrReference(reference) ?? reference.toUpperCase();
  } else {
    reference = reference.toUpperCase();
  }
  const startedAt = Date.now();

  const existing = await prisma.verification.findUnique({
    where: { providerId_reference: { providerId: provider.id, reference } },
    include: { provider: true },
  });

  if (existing && existing.userId !== userId) {
    await recordApiUsage({
      userId,
      apiKeyId: context.apiKeyId,
      requestId: existing.requestId,
      endpoint: context.endpoint ?? '/api/v1/verify',
      method: context.method ?? 'POST',
      providerId: provider.id,
      statusCode: 200,
      responseTimeMs: Date.now() - startedAt,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return formatCachedVerification(existing, { sameUser: false });
  }

  if (existing) {
    await recordApiUsage({
      userId,
      apiKeyId: context.apiKeyId,
      requestId: existing.requestId,
      endpoint: context.endpoint ?? '/api/v1/verify',
      method: context.method ?? 'POST',
      providerId: provider.id,
      statusCode: 200,
      responseTimeMs: Date.now() - startedAt,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return formatCachedVerification(existing, { sameUser: true });
  }

  if (!context.billing) {
    await assertQuota(userId);
  }

  const adapter = getProviderAdapter(provider.code, provider.name);
  const attemptStarted = new Date();
  let adapterError: string | null = null;
  let result;
  try {
    result = await adapter.verify({
      reference,
      amount: input.amount,
      receiver: input.receiver,
      sender: input.sender,
      transactionDate: input.transactionDate,
    });
  } catch (err) {
    adapterError = err instanceof Error ? err.message : 'Provider request failed';
    result = {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
    };
  }

  const risk = runRiskChecks(result, input);
  const verified = Boolean(result.verified) && risk.score < 50;
  const status = verified
    ? VerificationStatus.VERIFIED
    : result.status || VerificationStatus.FAILED;
  const responseTimeMs = Date.now() - startedAt;
  const attemptStatus = verified
    ? VerificationAttemptStatus.SUCCESS
    : status === VerificationStatus.NOT_FOUND
      ? VerificationAttemptStatus.NOT_FOUND
      : VerificationAttemptStatus.FAILED;

  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.verification.create({
      data: {
        userId,
        apiKeyId: context.apiKeyId ?? null,
        providerId: provider.id,
        reference,
        status,
        amount: result.amount ?? null,
        currency: result.currency || 'ETB',
        sender: result.sender ?? null,
        receiver: result.receiver ?? null,
        transactionDate: result.transactionDate ?? null,
        merchantAccount: input.merchantAccount ?? null,
        riskScore: risk.score,
        riskFlags: risk.flags,
        rawResponse: (result.raw ?? {}) as Prisma.InputJsonValue,
        errorCode: verified ? null : (adapterError ? 'PROVIDER_ERROR' : status),
        errorMessage: verified ? null : (adapterError || (status === VerificationStatus.NOT_FOUND ? 'Payment not found' : 'Verification failed')),
        responseTimeMs,
      },
      include: { provider: true },
    });

    await tx.verificationAttempt.create({
      data: {
        verificationId: created.id,
        providerId: provider.id,
        status: attemptStatus,
        startedAt: attemptStarted,
        completedAt: new Date(),
        responseTimeMs,
        errorCode: created.errorCode,
        errorMessage: created.errorMessage,
        rawResponse: (result.raw ?? {}) as Prisma.InputJsonValue,
      },
    });

    return created;
  });

  if (!context.billing) {
    await applyCreditChange({
      userId,
      amount: -1,
      type: 'VERIFICATION',
      description: `Verification ${record.requestId}`,
      verificationId: record.id,
    });
  }

  await recordApiUsage({
    userId,
    apiKeyId: context.apiKeyId,
    requestId: record.requestId,
    endpoint: context.endpoint ?? '/api/v1/verify',
    method: context.method ?? 'POST',
    providerId: provider.id,
    statusCode: verified ? 200 : 404,
    responseTimeMs,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  return formatVerification(record);
}

export async function batchVerify(userId: string, items: VerifyInput[], context: VerifyContext = {}) {
  const results = [];
  for (const item of items) {
    results.push(await verifyTransaction(userId, item, context));
  }
  return results;
}

function verificationWhere(query: Record<string, unknown>, userId?: string): Prisma.VerificationWhereInput {
  const where: Prisma.VerificationWhereInput = {};
  if (userId) where.userId = userId;
  if (typeof query.provider === 'string' && query.provider.trim()) {
    where.provider = {
      OR: [
        { code: query.provider.trim().toUpperCase() },
        { id: query.provider.trim() },
      ],
    };
  }
  if (typeof query.status === 'string' && query.status.trim()) {
    where.status = query.status.trim().toUpperCase() as VerificationStatus;
  }
  if (typeof query.user === 'string' && query.user.trim()) {
    where.user = {
      OR: [
        { email: { contains: query.user.trim() } },
        { name: { contains: query.user.trim() } },
        { id: query.user.trim() },
      ],
    };
  }
  if (typeof query.reference === 'string' && query.reference.trim()) {
    where.reference = { contains: query.reference.trim() };
  }
  if (typeof query.requestId === 'string' && query.requestId.trim()) {
    where.requestId = { contains: query.requestId.trim() };
  }
  const from = parseOptionalDate(query.from);
  const to = parseOptionalDate(query.to);
  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = from;
    if (to) where.createdAt.lte = to;
  }
  return where;
}

const verificationListInclude = {
  user: { select: { id: true, name: true, email: true } },
  provider: { select: { id: true, code: true, name: true } },
} as const;

export async function listVerifications(query: Record<string, unknown>, userId?: string) {
  const { page, limit, skip } = parsePagination(query, { limit: 25 });
  const where = verificationWhere(query, userId);
  const [items, total] = await Promise.all([
    prisma.verification.findMany({
      where,
      include: verificationListInclude,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.verification.count({ where }),
  ]);

  return {
    items: items.map((item) => ({
      ...item,
      amount: decimalToNumber(item.amount),
    })),
    pagination: paginationMeta(page, limit, total),
  };
}

export async function getVerificationHistory(userId: string, page = 1, limit = 20) {
  return listVerifications({ page, limit }, userId);
}

export async function getVerificationByRequestId(userId: string, requestId: string) {
  const record = await prisma.verification.findFirst({
    where: { requestId, userId },
    include: {
      provider: true,
      attempts: { include: { provider: true }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!record) {
    throw new AppError('Verification not found', 404, 'NOT_FOUND');
  }
  return record;
}

export async function getVerificationDetail(idOrRequestId: string, userId?: string) {
  const record = await prisma.verification.findFirst({
    where: {
      OR: [{ id: idOrRequestId }, { requestId: idOrRequestId }],
      ...(userId ? { userId } : {}),
    },
    include: {
      user: { select: { id: true, name: true, email: true } },
      provider: true,
      attempts: { include: { provider: true }, orderBy: { startedAt: 'asc' } },
      creditTransactions: true,
    },
  });
  if (!record) {
    throw new AppError('Verification not found', 404, 'NOT_FOUND');
  }
  return {
    ...record,
    amount: decimalToNumber(record.amount),
  };
}

export async function deleteVerification(
  id: string,
  opts: {
    userId?: string;
    actorUserId?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  } = {},
) {
  const record = await prisma.verification.findFirst({
    where: {
      id,
      ...(opts.userId ? { userId: opts.userId } : {}),
    },
    select: {
      id: true,
      reference: true,
      requestId: true,
      userId: true,
      provider: { select: { code: true } },
    },
  });
  if (!record) throw new AppError('Verification not found', 404, 'NOT_FOUND');

  await prisma.verification.delete({ where: { id: record.id } });

  await writeAuditLog({
    actorUserId: opts.actorUserId,
    action: 'VERIFICATION_DELETED',
    targetType: 'Verification',
    targetId: record.id,
    description: `Deleted verification log ${record.reference} (${record.requestId})`,
    ipAddress: opts.ipAddress,
    userAgent: opts.userAgent,
    metadata: {
      reference: record.reference,
      requestId: record.requestId,
      provider: record.provider.code,
      ownerUserId: record.userId,
    },
  });

  return { ok: true };
}
