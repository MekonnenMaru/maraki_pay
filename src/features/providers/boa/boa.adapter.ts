import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from '../provider.types';
import { fetchJson } from '../shared/provider-utils';
import {
  extractBoaReference,
  isBoaReference,
  parseBoaApiResponse,
  resolveBoaSuffix,
} from './boa.parser';

/** Bank of Abyssinia. Verifies an FT number plus the last 5 digits of the account. */
export const boaProvider: PaymentProviderAdapter = {
  code: 'BOA',
  name: 'Bank of Abyssinia',
  aliases: ['boa', 'abyssinia'],
  matches(reference: string) {
    return isBoaReference(reference);
  },
  async verify(input: VerificationInput): Promise<ProviderResult> {
    const reference = extractBoaReference(input.reference);
    if (!reference || !isBoaReference(input.reference)) {
      return { verified: false, status: VerificationStatus.NOT_FOUND, currency: 'ETB' };
    }

    const suffix = resolveBoaSuffix(input.reference, input.accountSuffix ?? input.suffix);
    if (!suffix) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: {
          provider: 'Bank of Abyssinia',
          reference,
          error: 'MISSING_ACCOUNT_SUFFIX',
          message:
            'Bank of Abyssinia needs accountSuffix, the last 5 digits of the account. A slip link already includes them.',
        },
      };
    }

    const url = `https://cs.bankofabyssinia.com/api/onlineSlip/getDetails/?id=${reference}${suffix}`;
    const data = await fetchJson<Parameters<typeof parseBoaApiResponse>[0]>(url);
    if (!data) {
      return {
        verified: false,
        status: VerificationStatus.FAILED,
        currency: 'ETB',
        raw: { provider: 'Bank of Abyssinia', reference, error: 'RECEIPT_FETCH_FAILED' },
      };
    }

    const receipt = parseBoaApiResponse(data, reference, suffix);
    if (!receipt || !receipt.payerName) {
      return {
        verified: false,
        status: VerificationStatus.NOT_FOUND,
        currency: 'ETB',
        raw: { provider: 'Bank of Abyssinia', reference, error: 'RECEIPT_PARSE_FAILED' },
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
      raw: {
        provider: 'Bank of Abyssinia',
        source: 'boa_json_api',
        ...receipt,
        creditedPartyName: receipt.receiverName,
      },
    };
  },
};
