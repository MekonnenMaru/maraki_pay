import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchBuffer, fetchJson } from '../shared/provider-utils';
import { extractPdfText } from '../shared/pdf-utils';
import {
  extractCbeReference,
  extractLegacyCbeUrlData,
  extractNewCbeToken,
  isCbeFtNumber,
  isCbeReference,
  resolveCbeSuffix,
} from './cbe.reference';
import {
  CbeReceipt,
  CbeReceiptResponse,
  isCbePaymentCompleted,
  parseCbeJsonReceipt,
  parseCbePdfText,
} from './cbe.parser';

function toResult(receipt: CbeReceipt, source: string): ProviderResult {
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
  const data = await fetchJson<CbeReceiptResponse>(`https://mbreciept.cbe.com.et/api/receipt/${token}`);

  if (!data) {
    return {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
      raw: {
        provider: 'CBE',
        reference: token,
        error: 'RECEIPT_FETCH_FAILED',
        // CBE answers an unknown link and its own outage with the same 502.
        message: 'CBE did not return this receipt. Check the link, or try again in a few minutes.',
      },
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

  if (!isCbePaymentCompleted(data)) {
    return {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
      raw: { provider: 'CBE', reference: receipt.reference, error: 'TRANSACTION_NOT_COMPLETED' },
    };
  }

  return toResult(receipt, 'cbe_json_api');
}

/** CBE. FT number behind a receipt link, or null when CBE does not confirm a completed transfer. */
export async function resolveCbeFtNumber(token: string): Promise<string | null> {
  const result = await verifyNewCbe(token);
  const reference = result.raw?.reference;
  return result.verified && isCbeFtNumber(reference) ? reference : null;
}

async function verifyLegacyCbe(reference: string, suffix: string): Promise<ProviderResult> {
  const url = `https://apps.cbe.com.et:100/?id=${reference}${suffix}`;
  const buffer = await fetchBuffer(url);
  if (!buffer) {
    return {
      verified: false,
      status: VerificationStatus.FAILED,
      currency: 'ETB',
      raw: {
        provider: 'CBE',
        reference,
        error: 'RECEIPT_FETCH_FAILED',
        // CBE answers wrong digits and its own outage the same way.
        message:
          "CBE did not return this receipt. Check the FT number and the receiver's account number, or use the mbreciept.cbe.com.et receipt link instead.",
      },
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
          message: "With an FT number, CBE also needs the receiver's account number, or its last 8 digits (accountSuffix). A CBE receipt link works without them.",
        },
      };
    }

    return verifyLegacyCbe(reference, suffix);
  },
};
