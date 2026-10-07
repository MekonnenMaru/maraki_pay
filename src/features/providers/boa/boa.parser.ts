import { parseBirrAmount, titleCase } from '../shared/provider-utils';

/** Bank of Abyssinia. Fields read from a slip. */
export type BoaReceipt = {
  reference: string;
  payerName: string;
  payerAccount: string;
  receiverName: string;
  receiverAccount: string;
  amount: number;
  currency: string;
  transactionDate: Date | null;
  reason: string | null;
  receiptUrl: string;
};

type BoaApiResponse = {
  header?: { status?: string };
  body?: Array<Record<string, string>>;
};

/** Bank of Abyssinia. FT number, or the id inside a slip link. */
export function extractBoaReference(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/cs\.bankofabyssinia\.com\/slip\/\?trx=([A-Z0-9]+)/i);
  if (urlMatch?.[1]) {
    const token = urlMatch[1].toUpperCase();
    return token.startsWith('FT') ? token.slice(0, 12) : token;
  }

  const token = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^FT[A-Z0-9]{10}$/.test(token)) return token;
  return null;
}

/** Bank of Abyssinia. True when the text is an FT number or a slip link. */
export function isBoaReference(input: string): boolean {
  return extractBoaReference(input) != null;
}

/** Bank of Abyssinia. Last 5 account digits, from the slip link or `accountSuffix`. */
export function resolveBoaSuffix(input: string, accountSuffix?: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/cs\.bankofabyssinia\.com\/slip\/\?trx=([A-Z0-9]+)/i);
  if (urlMatch?.[1]) {
    const combined = urlMatch[1].toUpperCase();
    const ftMatch = combined.match(/^(FT[A-Z0-9]{10})(\d{5})$/);
    if (ftMatch) return ftMatch[2] ?? null;
  }

  const suffix = String(accountSuffix ?? '').replace(/\D/g, '');
  return suffix.length >= 5 ? suffix.slice(-5) : suffix || null;
}

/** Bank of Abyssinia. Receipt fields from the slip API. */
export function parseBoaApiResponse(data: BoaApiResponse, reference: string, suffix: string): BoaReceipt | null {
  if (!data?.header || data.header.status !== 'success' || !Array.isArray(data.body) || data.body.length === 0) {
    return null;
  }

  const row = data.body[0] ?? {};
  const amountStr = row['Transferred Amount'] || row['Total Amount including VAT'] || '';
  const amount = parseBirrAmount(amountStr);
  if (!amount) return null;

  const dateRaw = row['Transaction Date'] || '';
  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  return {
    reference: (row['Transaction Reference'] || row['Payment Reference'] || reference).toUpperCase(),
    payerName: titleCase(row["Payer's Name"] || row['Source Account Name'] || ''),
    payerAccount: row['Source Account'] || row["Payer's Account"] || '',
    receiverName: titleCase(row["Receiver's Name"] || row['Beneficiary Name'] || ''),
    receiverAccount: row["Receiver's Account"] || row['Beneficiary Account'] || '',
    amount,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
    reason: row['Narrative'] || row['Transaction Type'] || null,
    receiptUrl: `https://cs.bankofabyssinia.com/slip/?trx=${reference}${suffix}`,
  };
}
