import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchJson } from '../shared/provider-utils';
import { extractPdfText } from '../shared/pdf-utils';
import {
  extractMpesaReference,
  isMpesaReference,
  MpesaApiResponse,
  parseMpesaPdfText,
} from './mpesa.parser';

/** M-Pesa. Verifies a transaction number. */
export const mpesaProvider: PaymentProviderAdapter = {
  code: 'MPESA',
  name: 'M-Pesa',
  aliases: ['mpesa'],
  matches(reference: string) {
    return isMpesaReference(reference);
  },
  extractReference(reference: string) {
    return extractMpesaReference(reference);
  },
  normalizeReference(reference: string) {
    return extractMpesaReference(reference) ?? reference.trim().toUpperCase();
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const reference = extractMpesaReference(input.reference);
    if (!reference || !isMpesaReference(input.reference)) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const url = `https://m-pesabusiness.safaricom.et/api/receipt/getReceipt?trxNo=${reference}`;
    const data = await fetchJson<MpesaApiResponse>(url, {
      Referer: 'https://m-pesabusiness.safaricom.et/',
    });

    // Safaricom's own "does not exist" answer.
    if (data?.responseCode === '2032') {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'M-Pesa', reference, error: 'NOT_FOUND', responseDescription: data.responseDescription },
      };
    }

    if (!data || data.responseCode !== '0' || !data.base64Data) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: {
          provider: 'M-Pesa',
          reference,
          error: data ? 'API_ERROR' : 'RECEIPT_FETCH_FAILED',
          responseDescription: data?.responseDescription,
        },
      };
    }

    let pdfBuffer: Buffer;
    try {
      pdfBuffer = Buffer.from(data.base64Data, 'base64');
    } catch {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'M-Pesa', reference, error: 'BASE64_DECODE_FAILED' },
      };
    }

    const text = await extractPdfText(pdfBuffer);
    if (!text) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'M-Pesa', reference, error: 'PDF_PARSE_FAILED' },
      };
    }

    const receipt = parseMpesaPdfText(text, reference);
    if (!receipt) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'M-Pesa', reference, error: 'RECEIPT_PARSE_FAILED' },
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
      raw: { provider: 'M-Pesa', source: 'mpesa_api_pdf', ...receipt },
    };
  },
};
