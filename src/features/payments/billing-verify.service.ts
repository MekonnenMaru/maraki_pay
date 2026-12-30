import { Prisma, VerificationStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../shared/utils/errors';
import {
  getProviderAdapter,
  normalizeProviderCode,
  normalizeProviderReference,
} from '../providers/registry/registry';
import { resolveCbeFtNumber } from '../providers/cbe/cbe.adapter';
import { extractNewCbeToken } from '../providers/cbe/cbe.reference';
import { getActiveProviderByCode } from '../providers/provider.service';

/** Billing. Reference stored for a subscription or pack payment. */
export function normalizeBillingReference(providerCode: string, rawReference: string): string {
  return normalizeProviderReference(providerCode, rawReference);
}

/** Billing. True for a CBE receipt link whose FT number is not known yet. */
export function isUnresolvedCbeLink(providerCode: string, reference: string): boolean {
  return normalizeProviderCode(providerCode) === 'CBE' && extractNewCbeToken(reference) != null;
}

/** Billing. Reference to store. A CBE link becomes its FT number, so one transfer cannot pay two orders. */
export async function resolveBillingReference(
  providerCode: string,
  rawReference: string,
): Promise<string> {
  const reference = normalizeBillingReference(providerCode, rawReference);
  if (!isUnresolvedCbeLink(providerCode, reference)) return reference;
  return (await resolveCbeFtNumber(reference)) ?? reference;
}

/** Billing. Account number with spaces removed, for receiver comparison. */
export function normalizeBillingAccount(value: string | null | undefined): string {
  return String(value || '')
    .replace(/\s+/g, '')
    .trim();
}

function accountsMatch(expected: string, actual: string | null | undefined): boolean {
  const e = normalizeBillingAccount(expected);
  const a = normalizeBillingAccount(actual);
  if (!e) return true;
  if (!a) return false;
  if (e === a) return true;
  if (e.length >= 8 && a.endsWith(e.slice(-8))) return true;
  if (a.length >= 8 && e.endsWith(a.slice(-8))) return true;
  return false;
}

/** Billing. Compares the visible digits of a masked account such as `1****1157`. */
export function maskedAccountMatches(expected: string, masked: string | null | undefined): boolean {
  const match = normalizeBillingAccount(masked).match(/^(\d*)\*+(\d{4,})$/);
  if (!match) return false;
  const digits = expected.replace(/\D/g, '');
  return digits.startsWith(match[1] ?? '') && digits.endsWith(match[2] ?? '');
}

function amountMatchesOrder(orderAmountEtb: number, paidAmount: number | undefined): boolean {
  if (paidAmount == null || !Number.isFinite(paidAmount)) return false;
  return Math.abs(orderAmountEtb - paidAmount) <= 0.01;
}

/** Billing. What the checkout sends when it checks a customer payment. */
export type BillingVerifyInput = {
  providerCode: string;
  reference: string;
  amountEtb: number;
  receiverAccount: string;
  accountSuffix?: string;
  phoneNumber?: string;
};

/** Billing. Whether that payment matched the order. */
export type BillingVerifyResult = {
  verified: boolean;
  reference: string;
  amount: number | null;
  receiver: string | null;
  riskFlags: string[];
  errorMessage: string | null;
  rawResponse: Record<string, unknown>;
  responseTimeMs: number;
};

/** Billing. Checks a customer transfer against the order amount and receiver. */
export async function verifyPaymentForBilling(input: BillingVerifyInput): Promise<BillingVerifyResult> {
  const provider = await getActiveProviderByCode(input.providerCode);
  const reference = normalizeBillingReference(provider.code, input.reference);
  const startedAt = Date.now();
  const adapter = getProviderAdapter(provider.code, provider.name);

  let adapterError: string | null = null;
  let adapterResult: Awaited<ReturnType<typeof adapter.verify>>;
  try {
    adapterResult = await adapter.verify({
      reference,
      amount: input.amountEtb,
      receiver: input.receiverAccount || undefined,
      accountSuffix: input.accountSuffix,
      suffix: input.accountSuffix,
      phoneNumber: input.phoneNumber,
    });
  } catch (err) {
    adapterError = err instanceof Error ? err.message : 'Provider request failed';
    adapterResult = {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
    };
  }

  const riskFlags: string[] = [];
  if (!amountMatchesOrder(input.amountEtb, adapterResult.amount)) {
    riskFlags.push('AMOUNT_MISMATCH');
  }
  // CBE masks the receiver. Its PDF receipt opens only with the right 8 account digits, and those are
  // ours here, so the visible digits are enough. A masked account alone would not be.
  const openedWithOurAccount =
    adapterResult.raw?.source === 'cbe_legacy_pdf' && input.accountSuffix?.length === 8;
  const receiverMatches =
    accountsMatch(input.receiverAccount, adapterResult.receiver) ||
    (openedWithOurAccount && maskedAccountMatches(input.receiverAccount, adapterResult.receiver));
  if (input.receiverAccount && !receiverMatches) {
    riskFlags.push('RECEIVER_MISMATCH');
  }

  const providerOk = Boolean(adapterResult.verified);
  const verified = providerOk && riskFlags.length === 0 && !adapterError;

  let errorMessage: string | null = null;
  if (!verified) {
    if (adapterError) errorMessage = adapterError;
    else if (!providerOk) {
      errorMessage =
        adapterResult.status === VerificationStatus.NOT_FOUND
          ? 'Payment not found'
          : 'Payment could not be verified';
    } else if (riskFlags.includes('AMOUNT_MISMATCH')) {
      errorMessage = `Amount does not match order (${input.amountEtb} ETB required)`;
    } else if (riskFlags.includes('RECEIVER_MISMATCH')) {
      errorMessage = 'Payment was not sent to the platform account for this checkout method';
    } else {
      errorMessage = 'Payment verification failed';
    }
  }

  const raw =
    adapterResult.raw && typeof adapterResult.raw === 'object' && !Array.isArray(adapterResult.raw)
      ? (adapterResult.raw as Record<string, unknown>)
      : {};

  return {
    verified,
    reference,
    amount: adapterResult.amount ?? null,
    receiver: adapterResult.receiver ?? null,
    riskFlags,
    errorMessage,
    rawResponse: raw,
    responseTimeMs: Date.now() - startedAt,
  };
}

/** Billing. Stored receipt for this bank and reference, if we already accepted it. */
export async function findBillingReceipt(providerCode: string, reference: string) {
  const normalized = normalizeBillingReference(providerCode, reference);
  return prisma.billingPaymentReceipt.findUnique({
    where: {
      providerCode_reference: {
        providerCode: providerCode.toUpperCase(),
        reference: normalized,
      },
    },
    include: { paymentOrder: { select: { id: true, status: true, label: true } } },
  });
}

/** Billing. Rejects a reference another order already used. */
export async function assertBillingReferenceAvailable(
  providerCode: string,
  reference: string,
  excludeOrderId?: string,
) {
  const existing = await findBillingReceipt(providerCode, reference);
  if (existing && existing.paymentOrderId !== excludeOrderId) {
    throw new AppError(
      'This payment reference was already used for a subscription or credit purchase.',
      409,
      'BILLING_REFERENCE_USED',
    );
  }
}

/** Billing. Saves the receipt after an order is marked paid. */
export async function registerBillingReceipt(params: {
  providerCode: string;
  reference: string;
  paymentOrderId: string;
  userId: string;
  amountEtb: number;
  rawResponse?: Record<string, unknown>;
  client?: Prisma.TransactionClient;
}) {
  const normalized = normalizeBillingReference(params.providerCode, params.reference);
  const code = params.providerCode.toUpperCase();
  const data = {
    providerCode: code,
    reference: normalized,
    paymentOrderId: params.paymentOrderId,
    userId: params.userId,
    amountEtb: params.amountEtb,
    rawResponse: (params.rawResponse ?? {}) as Prisma.InputJsonValue,
  };
  const client = params.client ?? prisma;
  try {
    return await client.billingPaymentReceipt.create({ data });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(
        'This payment reference was already used for a subscription or credit purchase.',
        409,
        'BILLING_REFERENCE_USED',
      );
    }
    throw err;
  }
}

/** Billing. Account suffix or phone derived from the merchant account on the order. */
export function billingReceiverHints(accountNumber: string | null | undefined) {
  const normalized = normalizeBillingAccount(accountNumber);
  const digits = normalized.replace(/\D/g, '');
  const accountSuffix = digits.length >= 8 ? digits.slice(-8) : undefined;
  const phoneNumber = digits.length >= 9 && digits.startsWith('251') ? digits : undefined;
  return { accountSuffix, phoneNumber: phoneNumber ?? (digits.length >= 9 ? digits : undefined) };
}
