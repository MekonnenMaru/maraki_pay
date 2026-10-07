import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchText } from '../shared/provider-utils';
import { extractAwashReference, isAwashReference, parseAwashReceiptHtml } from './awash.parser';

/** Awash. Verifies an Awash receipt id. There is no separate `/verify-awash` path. */
export const awashProvider: PaymentProviderAdapter = {
  code: 'AWASH',
  name: 'Awash Bank',
  aliases: ['awash'],
  matches(reference: string) {
    return isAwashReference(reference);
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const receiptId = extractAwashReference(input.reference);
    if (!receiptId || !isAwashReference(input.reference)) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const url = `https://awashpay.awashbank.com:8225/${receiptId}`;
    const html = await fetchText(url);
    if (!html) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'Awash Bank', reference: receiptId, error: 'RECEIPT_FETCH_FAILED' },
      };
    }

    const receipt = parseAwashReceiptHtml(html, receiptId);
    if (!receipt) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'Awash Bank', reference: receiptId, error: 'RECEIPT_PARSE_FAILED' },
      };
    }

    return {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: receipt.amount,
      currency: receipt.currency,
      sender: receipt.payerName,
      receiver: receipt.receiverAccount,
      receiverName: receipt.receiverName,
      transactionDate: receipt.transactionDate ?? undefined,
      raw: { provider: 'Awash Bank', source: 'awash_html', ...receipt },
    };
  },
};
