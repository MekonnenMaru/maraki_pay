import crypto from 'crypto';
import type { ProviderResult } from '../providers/provider.types';
import { type FetchFailure, withFetchFailure } from '../providers/shared/provider-utils';
import {
  Prisma,
  VerificationAttemptStatus,
  VerificationStatus,
} from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { getProviderAdapter, normalizeProviderReference } from '../providers/registry/registry';
import { extractBoaReference, resolveBoaSuffix } from '../providers/boa/boa.parser';
import { extractNewCbeToken, isCbeFtNumber, resolveCbeSuffix } from '../providers/cbe/cbe.reference';
import { getActiveProviderByCode } from '../providers/provider.service';
import { applyCreditChange, getPurchasedTopUpThisMonth } from '../credits/credit.service';
import { ensureActiveSubscription } from '../subscription/subscription.service';
import { recordApiUsage } from '../usage/usage.service';
import { writeAuditLog } from '../audit/audit.service';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';
import { parseOptionalDate, startOfDay, startOfMonth } from '../../shared/utils/requestMeta';
import { VerifyInput } from './verification.schema';

/** Verification. Who called, and whether this check is for a billing order. */
export type VerifyContext = {
  apiKeyId?: string | null;
  endpoint?: string;
  method?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  /** Platform billing verify — skips quota and credit deduction */
  billing?: boolean;
};

/** Longest reference we store. Longer input is allowed only when a reference can be read out of it. */
const MAX_STORED_REFERENCE = 120;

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

function buildRecheckWarning(
  existing: VerificationRecord,
  opts: { sameUser: boolean },
): { warning: string; firstVerifiedAt: string | null; verifiedByAnotherAccount?: boolean } {
  const firstVerifiedAt = existing.createdAt?.toISOString() ?? null;
  const when = existing.createdAt ? formatVerifiedAt(existing.createdAt) : 'an earlier time';

  if (opts.sameUser) {
    return {
      firstVerifiedAt,
      warning: `This reference was checked before on ${when}. Running a fresh live check; no extra credit charged.`,
    };
  }

  return {
    firstVerifiedAt,
    verifiedByAnotherAccount: true,
    warning: `This reference was first logged by another account on ${when}. Showing the latest live check result.`,
  };
}

/** Verification. Stored row shaped for the v1 `data` object. */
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

/** Verification. What `verifyTransaction` returns to the HTTP layer. */
export type VerifyResult = ReturnType<typeof formatVerification> & {
  previouslyVerified?: boolean;
  firstVerifiedAt?: string | null;
  warning?: string;
  verifiedByAnotherAccount?: boolean;
};

async function assertQuota(userId: string) {
  await ensureActiveSubscription(userId);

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

/** Bank errors that mean the caller left out a field, so the bank was never asked. */
const MISSING_FIELD_ERRORS = ['MISSING_ACCOUNT_SUFFIX', 'MISSING_PHONE_NUMBER'];

/** Verification. True when the check could not run because a field was left out. */
export function isMissingField(result: { rawResponse?: Record<string, unknown> }): boolean {
  return MISSING_FIELD_ERRORS.includes(String(result.rawResponse?.error));
}

/** Errors where the bank answered, but not with a receipt we could open. */
const UNREADABLE_ERRORS = ['API_ERROR', 'PDF_PARSE_FAILED', 'BASE64_DECODE_FAILED'];

const OUTAGE_MESSAGES: Record<string, string> = {
  PROVIDER_TIMEOUT: 'did not answer in time',
  PROVIDER_UNREACHABLE: 'could not be reached',
  PROVIDER_ACCESS_DENIED: 'refused our request',
  PROVIDER_BUSY: 'is getting too many requests',
  PROVIDER_ERROR: 'returned an error',
  PROVIDER_BAD_RESPONSE: 'sent a receipt we could not read',
};

/** Verification. True when the bank gave no usable answer, so the payment may still be real. */
export function isBankOutage(result: { errorCode?: string | null }): boolean {
  return Boolean(result.errorCode && result.errorCode in OUTAGE_MESSAGES);
}

function findOutage(error: unknown, failure: FetchFailure | null, threw: boolean): string | null {
  if (threw) return 'PROVIDER_ERROR';
  if (error === 'RECEIPT_FETCH_FAILED') return failure === 'NOT_FOUND' ? null : (failure ?? 'PROVIDER_BAD_RESPONSE');
  return UNREADABLE_ERRORS.includes(String(error)) ? 'PROVIDER_BAD_RESPONSE' : null;
}

/** Verification. Checks one payment, applies quota and risk, and stores the result. */
export async function verifyTransaction(
  userId: string,
  input: VerifyInput,
  context: VerifyContext = {},
): Promise<VerifyResult> {
  const provider = await getActiveProviderByCode(input.provider);
  const boaReference = provider.code === 'BOA' ? extractBoaReference(input.reference) : null;
  const reference = boaReference ?? normalizeProviderReference(provider.code, input.reference);
  if (reference.length > MAX_STORED_REFERENCE) {
    throw new AppError('No payment reference found in this text.', 400);
  }

  // Receipt links carry the account digits, and `reference` no longer has them.
  const inputSuffix = input.accountSuffix ?? input.suffix;
  let linkSuffix: string | null = null;
  if (provider.code === 'BOA') linkSuffix = resolveBoaSuffix(input.reference, inputSuffix);
  if (provider.code === 'CBE') linkSuffix = resolveCbeSuffix(input.reference, inputSuffix);
  const startedAt = Date.now();

  const findByReference = (value: string) =>
    prisma.verification.findUnique({
      where: { providerId_reference: { providerId: provider.id, reference: value } },
      include: { provider: true },
    });
  let existing = await findByReference(reference);

  // A CBE receipt link hides its FT number until CBE answers, so its quota check waits until then.
  const isCbeLink = provider.code === 'CBE' && extractNewCbeToken(reference) != null;
  if (!context.billing && !existing && !isCbeLink) {
    await assertQuota(userId);
  }

  const adapter = getProviderAdapter(provider.code, provider.name);
  const attemptStarted = new Date();
  let adapterError: string | null = null;
  let failure: FetchFailure | null = null;
  let result: ProviderResult;
  try {
    ({ result, failure } = await withFetchFailure(() => adapter.verify({
      reference,
      amount: input.amount,
      receiver: input.receiver,
      sender: input.sender,
      transactionDate: input.transactionDate,
      accountSuffix: linkSuffix ?? input.accountSuffix ?? input.suffix,
      suffix: linkSuffix ?? input.suffix ?? input.accountSuffix,
      phoneNumber: input.phoneNumber,
    })));
  } catch (err) {
    adapterError = err instanceof Error ? err.message : 'Provider request failed';
    result = {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
    };
  }

  // Nothing was checked, so nothing is charged or logged.
  const missing = String(result.raw?.error);
  if (MISSING_FIELD_ERRORS.includes(missing)) {
    return formatVerification({
      requestId: crypto.randomUUID(),
      status: VerificationStatus.FAILED,
      provider,
      reference,
      amount: null,
      currency: 'ETB',
      sender: null,
      receiver: null,
      transactionDate: null,
      riskScore: null,
      riskFlags: [],
      errorCode: missing,
      errorMessage: String(result.raw?.message ?? 'This bank needs another field.'),
      rawResponse: result.raw,
    });
  }

  const providerMessage =
    result.raw && typeof result.raw.message === 'string' ? result.raw.message : null;
  const outage = findOutage(result.raw?.error, failure, adapterError != null);
  const outageMessage = outage
    ? `${provider.name} ${OUTAGE_MESSAGES[outage]}. ${providerMessage ?? 'The payment may still be real: try again later or check it by hand.'}`
    : null;
  if (failure === 'NOT_FOUND' && !result.verified) result.status = VerificationStatus.NOT_FOUND;

  // The bank gave no answer about a new payment, so it is not charged or saved as failed.
  if (outage && !existing) {
    const requestId = crypto.randomUUID();
    const responseTimeMs = Date.now() - startedAt;
    await recordApiUsage({
      userId,
      apiKeyId: context.apiKeyId,
      requestId,
      endpoint: context.endpoint ?? '/api/v1/verify',
      method: context.method ?? 'POST',
      providerId: provider.id,
      statusCode: 503,
      responseTimeMs,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    });
    return formatVerification({
      requestId,
      status: VerificationStatus.FAILED,
      provider,
      reference,
      amount: null,
      currency: 'ETB',
      sender: null,
      receiver: null,
      transactionDate: null,
      riskScore: null,
      riskFlags: [],
      errorCode: outage,
      errorMessage: outageMessage,
      responseTimeMs,
      rawResponse: result.raw ?? {},
    });
  }

  // Store CBE links under the FT number, so a link and an FT number count as one payment.
  let storedReference = reference;
  if (isCbeLink) {
    const ftNumber = result.raw?.reference;
    if (isCbeFtNumber(ftNumber)) {
      storedReference = ftNumber;
      existing = (await findByReference(ftNumber)) ?? existing;
    }
    if (!context.billing && !existing) {
      await assertQuota(userId);
    }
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

  const verificationData = {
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
    errorCode: verified ? null : (outage ?? status),
    errorMessage: verified
      ? null
      : outageMessage ||
        providerMessage ||
        (status === VerificationStatus.NOT_FOUND ? 'Payment not found' : 'Verification failed'),
    responseTimeMs,
    apiKeyId: context.apiKeyId ?? null,
  };

  const save = () => prisma.$transaction(async (tx) => {
    // A wrong digit or a bank outage must not erase a payment that was already confirmed.
    // The attempt is still logged, and the caller still gets the live answer.
    const keepConfirmed = existing?.status === VerificationStatus.VERIFIED && !verified;
    const saved = existing && keepConfirmed
      ? { ...existing, ...verificationData }
      : existing
      ? await tx.verification.update({
          where: { id: existing.id },
          data: {
            ...verificationData,
            reference: storedReference,
            // The record belongs to whoever checked it first.
            ...(existing.userId === userId
              ? {}
              : { apiKeyId: existing.apiKeyId, merchantAccount: existing.merchantAccount }),
          },
          include: { provider: true },
        })
      : await tx.verification.create({
          data: {
            userId,
            providerId: provider.id,
            reference: storedReference,
            ...verificationData,
          },
          include: { provider: true },
        });

    await tx.verificationAttempt.create({
      data: {
        verificationId: saved.id,
        providerId: provider.id,
        status: attemptStatus,
        startedAt: attemptStarted,
        completedAt: new Date(),
        responseTimeMs,
        errorCode: saved.errorCode,
        errorMessage: saved.errorMessage,
        rawResponse: (result.raw ?? {}) as Prisma.InputJsonValue,
      },
    });

    return saved;
  });

  let record: Awaited<ReturnType<typeof save>>;
  try {
    record = await save();
  } catch (err) {
    const isTaken = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
    if (!isTaken || existing) throw err;
    // Another request for the same payment saved it first, so this one is a repeat.
    existing = await findByReference(storedReference);
    if (!existing) throw err;
    record = await save();
  }

  if (!context.billing && !existing) {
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
    statusCode: verified ? 200 : outage ? 503 : 404,
    responseTimeMs,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  });

  const formatted = formatVerification(record) as VerifyResult;

  if (existing) {
    const meta = buildRecheckWarning(existing, { sameUser: existing.userId === userId });
    formatted.previouslyVerified = true;
    formatted.firstVerifiedAt = meta.firstVerifiedAt;
    formatted.warning = meta.warning;
    if (meta.verifiedByAnotherAccount) {
      formatted.verifiedByAnotherAccount = true;
    }
  }

  return formatted;
}

/** Verification. Runs `verifyTransaction` for each item. */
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

/** Verification. Filtered log for the dashboard. */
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

/** Verification. One account’s checks, newest first. */
export async function getVerificationHistory(userId: string, page = 1, limit = 20) {
  return listVerifications({ page, limit }, userId);
}

/** Verification. One check owned by this account. */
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

/** Verification. One check for the owner, or any check for an admin. */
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

/** Verification. Removes a stored check and writes an audit row. */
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
