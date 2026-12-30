import { VerificationStatus } from '@prisma/client';
import { detectProvider } from '../providers/registry/registry';
import { ProviderResult } from '../providers/provider.types';
import { AppError } from '../../shared/utils/errors';
import { verifyTransaction, VerifyContext } from '../verification/verification.service';

/** Direct routes. Bank key used in the path, or `auto` when the registry should choose. */
export type DirectProvider =
  | 'auto'
  | 'cbe'
  | 'telebirr'
  | 'dashen'
  | 'abyssinia'
  | 'cbebirr'
  | 'mpesa';

/** Direct routes. Body fields for a flat verify call. */
export interface DirectVerifyInput {
  reference: string;
  suffix?: string;
  accountSuffix?: string;
  phoneNumber?: string;
  provider?: DirectProvider;
}

function resolveProviderKey(input: DirectVerifyInput): string {
  if (input.provider && input.provider !== 'auto') {
    return input.provider;
  }
  return detectProvider(input.reference, {
    suffix: input.suffix,
    accountSuffix: input.accountSuffix,
    phoneNumber: input.phoneNumber,
  });
}

/** First filled-in text among these raw receipt fields. Banks name the same thing differently. */
function rawText(raw: ProviderResult['raw'], ...keys: string[]): string | undefined {
  return keys.map((key) => raw?.[key]).find((value): value is string => typeof value === 'string' && value !== '');
}

/** Direct routes. Flat success JSON. No `data` wrapper. */
export function toDirectSuccessResponse(
  providerKey: string,
  reference: string,
  result: ProviderResult,
): Record<string, unknown> {
  const amount = result.amount ?? 0;
  const receiverName = result.receiverName ?? null;
  const receiverAccount = result.receiver ?? '';

  const base: Record<string, unknown> = {
    success: true,
    verified: true,
    amount,
    transactionAmount: amount,
    verifiedAmount: amount,
    reference,
    provider: providerKey,
    currency: result.currency,
    senderName: result.sender,
    payerName: result.sender,
    senderAccount: rawText(result.raw, 'senderAccount', 'payerAccount') ?? null,
    receiverName,
    creditedPartyName: receiverName,
    creditedPartyAccountNo: receiverAccount,
    receiverAccount,
    transactionDate: result.transactionDate?.toISOString() ?? null,
  };

  if (providerKey === 'telebirr') {
    const totalPaid =
      typeof result.raw?.totalPaidAmount === 'number' ? result.raw.totalPaidAmount : amount;
    base.settledAmount = amount;
    base.totalPaidAmount = totalPaid;
    base.data = {
      settledAmount: amount,
      totalPaidAmount: totalPaid,
      creditedPartyName: receiverName,
      creditedPartyAccountNo: receiverAccount,
      payerName: result.sender,
      payerTelebirrNo: result.raw?.payerTelebirrNo ?? result.raw?.senderAccount,
    };
  }

  if (providerKey === 'cbe' || providerKey === 'abyssinia') {
    base.receiverAccount = receiverAccount;
    base.receiver = receiverAccount;
  }

  return base;
}

/** Direct routes. Flat error JSON: `{ success: false, error }`. */
export function toDirectErrorResponse(message: string, retryAfter?: number) {
  const body: Record<string, unknown> = { success: false, error: message };
  if (retryAfter) body.retryAfter = retryAfter;
  return body;
}

/** Direct routes. Runs one check and returns the flat body plus the HTTP status. */
export async function verifyDirect(
  userId: string,
  input: DirectVerifyInput,
  context: VerifyContext = {},
) {
  const providerKey = resolveProviderKey(input);

  try {
    const result = await verifyTransaction(
      userId,
      {
        provider: providerKey,
        reference: input.reference,
        accountSuffix: input.accountSuffix ?? input.suffix,
        suffix: input.suffix ?? input.accountSuffix,
        phoneNumber: input.phoneNumber,
        receiver: providerKey === 'cbebirr' ? undefined : input.phoneNumber || undefined,
      },
      { ...context, endpoint: context.endpoint ?? '/verify' },
    );

    if (!result.verified) {
      if (
        result.rawResponse?.error === 'MISSING_PHONE_NUMBER' ||
        result.rawResponse?.error === 'MISSING_ACCOUNT_SUFFIX'
      ) {
        return {
          status: 400,
          body: toDirectErrorResponse(
            result.errorMessage ||
              'This bank needs another field. Check the docs for this route.',
          ),
        };
      }

      return {
        status: 404,
        body: {
          ...toDirectErrorResponse(
            'Payment could not be verified. Please check your reference and try again.',
          ),
          verified: false,
          reference: result.reference,
          provider: providerKey,
          ...(result.previouslyVerified && result.warning
            ? {
                previouslyVerified: true,
                firstVerifiedAt: result.firstVerifiedAt ?? null,
                warning: result.warning,
                verifiedByAnotherAccount: Boolean(result.verifiedByAnotherAccount),
              }
            : {}),
        },
      };
    }

    const body = toDirectSuccessResponse(providerKey, result.reference, {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: result.amount ?? undefined,
      currency: result.currency,
      sender: result.sender ?? undefined,
      receiver: result.receiver ?? undefined,
      receiverName:
        rawText(result.rawResponse, 'creditedPartyName', 'receiverName') ?? result.receiver ?? undefined,
      transactionDate: result.transactionDate ? new Date(result.transactionDate) : undefined,
      raw: result.rawResponse ?? undefined,
    });

    if (result.previouslyVerified && result.warning) {
      body.previouslyVerified = true;
      body.firstVerifiedAt = result.firstVerifiedAt ?? null;
      body.warning = result.warning;
    }

    return {
      status: 200,
      body,
    };
  } catch (err) {
    if (err instanceof AppError) {
      if (err.statusCode === 409) {
        return { status: 409, body: toDirectErrorResponse(err.message) };
      }
      if (err.statusCode === 402 || err.message.includes('credits') || err.message.includes('limit')) {
        return { status: 402, body: toDirectErrorResponse('No verifications left on your monthly quota') };
      }
      if (err.statusCode === 400) {
        return { status: 400, body: toDirectErrorResponse(err.message) };
      }
    }
    return {
      status: 500,
      body: toDirectErrorResponse('Payment could not be verified. Please check your reference and try again.'),
    };
  }
}
