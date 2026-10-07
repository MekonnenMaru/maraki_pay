import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchBuffer } from '../shared/provider-utils';
import { extractPdfText } from '../shared/pdf-utils';
import {
  extractCbeBirrReference,
  isCbeBirrReference,
  normalizeCbeBirrPhone,
  parseCbeBirrPdfText,
} from './cbebirr.parser';

/** CBE Birr. Verifies a receipt number plus the payer phone in 251 format. */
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

    const phone = normalizeCbeBirrPhone(input.phoneNumber ?? input.receiver);
    if (!phone) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: {
          provider: 'CBE Birr',
          reference: receiptNumber,
          error: 'MISSING_PHONE_NUMBER',
          message: 'CBE Birr receipts require phoneNumber (payer phone in 251 format).',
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

    return {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: receipt.amount,
      currency: receipt.currency,
      sender: receipt.customerName,
      receiver: receipt.creditAccount || receipt.receiverName,
      receiverName: receipt.receiverName,
      transactionDate: receipt.transactionDate ?? undefined,
      raw: { provider: 'CBE Birr', source: 'cbebirr_pdf', ...receipt },
    };
  },
};
