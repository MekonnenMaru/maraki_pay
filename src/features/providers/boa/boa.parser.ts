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

const BOA_FT = /^FT[A-Z0-9]{10}$/;
const BOA_COMBINED = /^(FT[A-Z0-9]{10})(\d{5})$/;

function splitBoaToken(token: string): { reference: string; suffix: string | null } | null {
  const upper = token.toUpperCase();
  const combined = upper.match(BOA_COMBINED);
  if (combined?.[1] && combined[2]) return { reference: combined[1], suffix: combined[2] };
  if (BOA_FT.test(upper)) return { reference: upper, suffix: null };
  return null;
}

function slipToken(input: string): string | null {
  const match = input.match(/cs\.bankofabyssinia\.com\/slip\/\?trx=([A-Z0-9]+)/i);
  return match?.[1]?.toUpperCase() ?? null;
}

/** Bank of Abyssinia. `14/10/26 21:13` is 14 Oct 2026, 21:13 in Ethiopia. */
function parseBoaDate(raw: string): Date | null {
  const match = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, dd, mm, yy, hh, min, ss] = match;
  const year = yy.length === 2 ? `20${yy}` : yy;
  const date = new Date(`${year}-${mm}-${dd}T${hh}:${min}:${ss ?? '00'}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Bank of Abyssinia. FT number, or the id inside a slip link. */
export function extractBoaReference(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const fromSlip = slipToken(trimmed);
  if (fromSlip) return splitBoaToken(fromSlip)?.reference ?? null;
  if (/bankofabyssinia\.com/i.test(trimmed)) return null;

  const token = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (token.length > 17) return null;
  return splitBoaToken(token)?.reference ?? null;
}

/** Bank of Abyssinia. True when the text is an FT number or a slip link. */
export function isBoaReference(input: string): boolean {
  return extractBoaReference(input) != null;
}

/** Bank of Abyssinia. Last 5 account digits, from the slip link or `accountSuffix`. */
export function resolveBoaSuffix(input: string, accountSuffix?: string): string | null {
  const fromSlip = slipToken(input);
  if (fromSlip) {
    const suffix = splitBoaToken(fromSlip)?.suffix;
    if (suffix) return suffix;
  }

  if (!/bankofabyssinia\.com/i.test(input)) {
    const token = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (token.length <= 17) {
      const suffix = splitBoaToken(token)?.suffix;
      if (suffix) return suffix;
    }
  }

  const digits = String(accountSuffix ?? '').replace(/\D/g, '');
  return digits.length >= 5 ? digits.slice(-5) : null;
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
  const transactionDate = dateRaw ? parseBoaDate(dateRaw) : null;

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
