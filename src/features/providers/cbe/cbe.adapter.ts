import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchBuffer, fetchJson } from '../shared/provider-utils';
import { extractPdfText } from '../shared/pdf-utils';
import {
  extractCbeReference,
  extractLegacyCbeUrlData,
  extractNewCbeToken,
  isCbeReference,
  resolveCbeSuffix,
} from './cbe.reference';
import { parseCbeJsonReceipt, parseCbePdfText } from './cbe.parser';

const CBE_APP_ID = process.env.CBE_APP_ID || 'd1292e42-7400-49de-a2d3-9731caa4c819';
const CBE_APP_VERSION = process.env.CBE_APP_VERSION || '0a01980b-9859-1369-8198-59f403820000';

function toResult(receipt: NonNullable<ReturnType<typeof parseCbeJsonReceipt>>, source: string): ProviderResult {
  return {
    verified: true,
    status: VerificationStatus.VERIFIED,
    amount: receipt.amount,
    currency: receipt.currency,
    sender: receipt.payerName,
    receiver: receipt.receiverAccount,
    receiverName: receipt.receiverName,
    transactionDate: receipt.transactionDate ?? undefined,
    raw: {
      provider: 'Commercial Bank of Ethiopia',
      source,
      reference: receipt.reference,
      payerAccount: receipt.payerAccount,
      receiverAccount: receipt.receiverAccount,
      reason: receipt.reason,
      receiptUrl: receipt.receiptUrl,
      creditedPartyName: receipt.receiverName,
    },
  };
}

async function verifyNewCbe(token: string): Promise<ProviderResult> {
  const url = `https://mb.cbe.com.et/api/v1/transactions/public/transaction-detail/${token}`;
  const data = await fetchJson<Parameters<typeof parseCbeJsonReceipt>[0]>(url, {
    Origin: 'https://mbreciept.cbe.com.et',
    Referer: 'https://mbreciept.cbe.com.et/',
    'x-app-id': CBE_APP_ID,
    'x-app-version': CBE_APP_VERSION,
  });

  if (!data) {
    return {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
      raw: { provider: 'CBE', reference: token, error: 'RECEIPT_FETCH_FAILED' },
    };
  }

  const receipt = parseCbeJsonReceipt(data, token);
  if (!receipt) {
    return {
      verified: false,
      status: VerificationStatus.NOT_FOUND,
      currency: 'ETB',
      raw: { provider: 'CBE', reference: token, error: 'RECEIPT_PARSE_FAILED' },
    };
  }

  return toResult(receipt, 'cbe_json_api');
}

async function verifyLegacyCbe(reference: string, suffix: string): Promise<ProviderResult> {
  const url = `https://apps.cbe.com.et:100/?id=${reference}${suffix}`;
  const buffer = await fetchBuffer(url);
  if (!buffer) {
    return {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
      raw: { provider: 'CBE', reference, error: 'RECEIPT_FETCH_FAILED' },
    };
  }

  const text = await extractPdfText(buffer);
  if (!text) {
    return {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
      raw: { provider: 'CBE', reference, error: 'PDF_PARSE_FAILED' },
    };
  }

  const receipt = parseCbePdfText(text);
  if (!receipt) {
    return {
      verified: false,
      status: VerificationStatus.NOT_FOUND,
      currency: 'ETB',
      raw: { provider: 'CBE', reference, error: 'RECEIPT_PARSE_FAILED' },
    };
  }

  receipt.receiptUrl = url;
  return toResult(receipt, 'cbe_legacy_pdf');
}

/** CBE. Verifies an FT number or a CBE receipt link. An FT number needs the last 8 account digits. */
export const cbeProvider: PaymentProviderAdapter = {
  code: 'CBE',
  name: 'Commercial Bank of Ethiopia',
  aliases: ['cbe'],
  matches(reference: string) {
    return isCbeReference(reference);
  },
  extractReference(reference: string) {
    return extractNewCbeToken(reference);
  },
  normalizeReference(reference: string) {
    return (
      extractNewCbeToken(reference) ??
      extractCbeReference(reference) ??
      reference.trim().toUpperCase()
    );
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const ref = input.reference.trim();
    if (!isCbeReference(ref)) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const legacyUrl = extractLegacyCbeUrlData(ref);
    if (legacyUrl) {
      return verifyLegacyCbe(legacyUrl.reference, legacyUrl.suffix);
    }

    const newToken = extractNewCbeToken(ref);
    if (newToken) return verifyNewCbe(newToken);

    const reference = extractCbeReference(ref);
    if (!reference) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const suffix = resolveCbeSuffix(ref, input.accountSuffix ?? input.suffix);
    if (!suffix) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: {
          provider: 'CBE',
          reference,
          error: 'MISSING_ACCOUNT_SUFFIX',
          message: 'CBE legacy receipts require accountSuffix (last 8 digits of account).',
        },
      };
    }

    return verifyLegacyCbe(reference, suffix);
  },
};
