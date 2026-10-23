import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchBuffer, fetchText } from '../shared/provider-utils';
import { extractPdfText } from '../shared/pdf-utils';
import {
  dashenReceiptUrl,
  extractDashenReference,
  isDashenReference,
  parseDashenReceiptHtml,
  parseDashenReceiptPdfText,
} from './dashen.parser';

/** Dashen. Verifies a Dashen receipt number or receipt link. */
export const dashenProvider: PaymentProviderAdapter = {
  code: 'DASHEN',
  name: 'Dashen Bank',
  aliases: ['dashen'],
  matches(reference: string) {
    return isDashenReference(reference);
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const reference = extractDashenReference(input.reference);
    if (!reference || !isDashenReference(input.reference)) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const url = dashenReceiptUrl(reference);
    const html = await fetchText(url);
    if (html) {
      const fromHtml = parseDashenReceiptHtml(html, reference);
      if (fromHtml) {
        return {
          verified: true,
          status: VerificationStatus.VERIFIED,
          amount: fromHtml.amount,
          currency: fromHtml.currency,
          sender: fromHtml.senderName,
          receiver: fromHtml.receiverAccount,
          receiverName: fromHtml.receiverName,
          transactionDate: fromHtml.transactionDate ?? undefined,
          raw: {
            provider: 'Dashen Bank',
            source: 'dashen_html',
            ...fromHtml,
            creditedPartyName: fromHtml.receiverName,
          },
        };
      }
    }

    const buffer = await fetchBuffer(url);
    if (!buffer) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'Dashen Bank', reference, error: 'RECEIPT_FETCH_FAILED' },
      };
    }

    const pdfText = await extractPdfText(buffer);
    if (!pdfText) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'Dashen Bank', reference, error: 'PDF_PARSE_FAILED' },
      };
    }

    const receipt = parseDashenReceiptPdfText(pdfText, reference);
    if (!receipt) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'Dashen Bank', reference, error: 'RECEIPT_PARSE_FAILED' },
      };
    }

    return {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: receipt.amount,
      currency: receipt.currency,
      sender: receipt.senderName,
      receiver: receipt.receiverAccount,
      receiverName: receipt.receiverName,
      transactionDate: receipt.transactionDate ?? undefined,
      raw: {
        provider: 'Dashen Bank',
        source: 'dashen_pdf',
        ...receipt,
        creditedPartyName: receipt.receiverName,
      },
    };
  },
};
