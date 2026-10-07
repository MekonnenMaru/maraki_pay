import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import {
  extractTelebirrReference,
  parseTelebirrReceiptHtml,
  TelebirrReceipt,
} from './telebirr.parser';

const RECEIPT_BASE =
  process.env.TELEBIRR_RECEIPT_BASE?.replace(/\/$/, '') ||
  'https://transactioninfo.ethiotelecom.et/receipt';

const FETCH_TIMEOUT_MS = 20_000;

function isTelebirrRef(reference: string): boolean {
  return extractTelebirrReference(reference) != null;
}

function receiptToRaw(receipt: TelebirrReceipt): Record<string, unknown> {
  return {
    provider: 'Telebirr',
    source: 'telebirr_receipt',
    receiptUrl: receipt.receiptUrl,
    reference: receipt.reference,
    receiptNo: receipt.reference,
    receiptNumber: receipt.reference,
    status: 'success',
    verified: true,
    payerName: receipt.payerName,
    senderName: receipt.payerName,
    payerTelebirrNo: receipt.payerTelebirrNo,
    senderAccount: receipt.payerTelebirrNo,
    payerAccountType: receipt.payerAccountType,
    creditedPartyName: receipt.creditedPartyName,
    receiverName: receipt.creditedPartyName,
    creditedPartyAccountNo: receipt.creditedPartyAccountNo,
    receiverAccount: receipt.creditedPartyAccountNo,
    transactionStatus: receipt.transactionStatus,
    paymentDate: receipt.paymentDateRaw,
    paymentDateIsoUtc: receipt.paymentDateIsoUtc,
    transactionDateIsoUtc: receipt.paymentDateIsoUtc,
    settledAmount: receipt.settledAmount,
    settledAmountValue: receipt.settledAmount,
    amount: receipt.settledAmount,
    amountValue: receipt.settledAmount,
    totalPaidAmount: receipt.totalPaidAmount,
    totalPaidAmountValue: receipt.totalPaidAmount,
    serviceFee: receipt.serviceFee,
    serviceFeeValue: receipt.serviceFee,
    serviceFeeVAT: receipt.serviceFeeVat,
    serviceFeeVATValue: receipt.serviceFeeVat,
    discountAmount: receipt.discountAmount,
    stampDuty: receipt.stampDuty,
    paymentMode: receipt.paymentMode,
    paymentReason: receipt.paymentReason,
    totalAmountInWords: receipt.totalAmountInWords,
    currency: receipt.currency,
  };
}

async function fetchReceiptHtml(reference: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(`${RECEIPT_BASE}/${reference}`, {
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'MarakiPay/1.0 (+https://verify.feresbet.com)',
      },
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Telebirr. Verifies the 10-character transaction code, including one pasted inside an SMS. */
export const telebirrProvider: PaymentProviderAdapter = {
  code: 'TELEBIRR',
  name: 'Telebirr',
  aliases: ['telebirr'],
  matches(reference: string) {
    return isTelebirrRef(reference);
  },
  extractReference(reference: string) {
    return extractTelebirrReference(reference);
  },
  normalizeReference(reference: string) {
    const trimmed = reference.trim();
    return extractTelebirrReference(trimmed) ?? trimmed.toUpperCase();
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const reference = extractTelebirrReference(input.reference);
    if (!reference || !isTelebirrRef(input.reference)) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
      };
    }

    const html = await fetchReceiptHtml(reference);
    if (!html) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'Telebirr', reference, error: 'RECEIPT_FETCH_FAILED' },
      };
    }

    const receipt = parseTelebirrReceiptHtml(html, reference);
    if (!receipt) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'Telebirr', reference, error: 'RECEIPT_PARSE_FAILED' },
      };
    }

    const transactionDate = receipt.paymentDateIsoUtc
      ? new Date(receipt.paymentDateIsoUtc)
      : undefined;

    return {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: receipt.settledAmount,
      currency: receipt.currency,
      sender: receipt.payerName,
      receiver: receipt.creditedPartyAccountNo,
      receiverName: receipt.creditedPartyName,
      transactionDate,
      raw: receiptToRaw(receipt),
    };
  },
};
