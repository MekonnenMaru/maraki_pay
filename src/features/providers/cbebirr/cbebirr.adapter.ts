import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchBuffer } from '../shared/provider-utils';
import { extractPdfText } from '../shared/pdf-utils';
import {
  extractCbeBirrPhone,
  extractCbeBirrReference,
  isCbeBirrReference,
  normalizeCbeBirrPhone,
  parseCbeBirrPdfText,
} from './cbebirr.parser';

/** CBE Birr. Name after the phone on a receipt account line. */
function partyName(value: string): string {
  const trimmed = value.trim();
  const named = trimmed.match(/^\d+\s*-\s*(.+)$/);
  return (named?.[1] ?? trimmed).trim();
}

/** CBE Birr. Verifies a receipt number plus the phone from the receipt link. */
export const cbeBirrProvider: PaymentProviderAdapter = {
  code: 'CBE_BIRR',
  name: 'CBE Birr',
  aliases: ['cbebirr', 'cbe_birr', 'cbe-birr'],
  matches(reference: string) {
    return isCbeBirrReference(reference);
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const receiptNumber = extractCbeBirrReference(input.reference);
    if (!receiptNumber || !isCbeBirrReference(input.reference)) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const phone =
      normalizeCbeBirrPhone(input.phoneNumber ?? input.receiver) ??
      extractCbeBirrPhone(input.reference);
    if (!phone) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: {
          provider: 'CBE Birr',
          reference: receiptNumber,
          error: 'MISSING_PHONE_NUMBER',
          message:
            'CBE Birr needs phoneNumber. Use the PH value from the receipt link, in 251 format.',
        },
      };
    }

    const url = `https://cbepay1.cbe.com.et/aureceipt?TID=${receiptNumber}&PH=${phone}`;
    const buffer = await fetchBuffer(url);
    if (!buffer) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'CBE Birr', reference: receiptNumber, error: 'RECEIPT_FETCH_FAILED' },
      };
    }

    const text = await extractPdfText(buffer);
    if (!text) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'CBE Birr', reference: receiptNumber, error: 'PDF_PARSE_FAILED' },
      };
    }

    const receipt = parseCbeBirrPdfText(text, receiptNumber);
    if (!receipt || !receipt.amount) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'CBE Birr', reference: receiptNumber, error: 'RECEIPT_PARSE_FAILED' },
      };
    }

    receipt.receiptUrl = url;

    const creditedPartyName = partyName(receipt.receiverName) || partyName(receipt.creditAccount);

    return {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: receipt.amount,
      currency: receipt.currency,
      sender: partyName(receipt.debitAccount) || receipt.customerName,
      receiver: receipt.creditAccount || receipt.receiverName,
      receiverName: creditedPartyName,
      transactionDate: receipt.transactionDate ?? undefined,
      raw: {
        provider: 'CBE Birr',
        source: 'cbebirr_pdf',
        ...receipt,
        creditedPartyName,
      },
    };
  },
};
