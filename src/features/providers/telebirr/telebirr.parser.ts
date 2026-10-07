/** Telebirr. Fields read from a receipt page. */
export type TelebirrReceipt = {
  reference: string;
  receiptUrl: string;
  payerName: string;
  payerTelebirrNo: string;
  payerAccountType: string;
  creditedPartyName: string;
  creditedPartyAccountNo: string;
  transactionStatus: string;
  paymentDateRaw: string;
  paymentDateIsoUtc: string;
  settledAmount: number;
  totalPaidAmount: number;
  serviceFee: number;
  serviceFeeVat: number;
  discountAmount: number;
  stampDuty: number;
  paymentMode: string;
  paymentReason: string;
  totalAmountInWords: string;
  currency: string;
};

function readCellAfterLabel(html: string, label: string): string | null {
  const pattern = new RegExp(
    `${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?<td[^>]*>\\s*([^<]+?)\\s*</(?:td|label)>`,
    'i',
  );
  const match = html.match(pattern);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || null;
}

function parseBirrAmount(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.match(/[\d,]+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number.parseFloat(match[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Telebirr. Payment date from the receipt page. */
export function parseTelebirrPaymentDate(raw: string): Date | null {
  const match = raw.trim().match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, dd, mm, yyyy, hh, min, ss] = match;
  const date = new Date(`${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Telebirr. 10-character code from an SMS, a receipt link, or the code itself. */
export function extractTelebirrReference(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const smsMatch = trimmed.match(/transaction\s+number\s+is\s+([A-Z0-9]{10})/i);
  if (smsMatch?.[1]) return smsMatch[1].toUpperCase();

  const urlMatch = trimmed.match(/transactioninfo\.ethiotelecom\.et\/receipt\/([A-Z0-9]+)/i);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();

  const compact = trimmed.replace(/\s/g, '');
  if (/^[A-Z0-9]{10}$/i.test(compact)) {
    const token = compact.toUpperCase();
    if (/[A-Z]/.test(token) && /\d/.test(token) && !token.startsWith('FT')) return token;
  }

  const inlineMatches = trimmed.match(/\b([A-Z0-9]{10})\b/gi) ?? [];
  for (const candidate of inlineMatches) {
    const token = candidate.toUpperCase();
    if (/[A-Z]/.test(token) && /\d/.test(token) && !token.startsWith('FT')) return token;
  }

  const token = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z0-9]{10}$/.test(token) && /[A-Z]/.test(token) && /\d/.test(token) && !token.startsWith('FT')) {
    return token;
  }
  return null;
}

/** Telebirr. Receipt fields from the Ethio Telecom receipt page. */
export function parseTelebirrReceiptHtml(html: string, expectedReference: string): TelebirrReceipt | null {
  const reference = expectedReference.toUpperCase();
  if (!html.includes(reference)) return null;

  const payerName = readCellAfterLabel(html, 'Payer Name');
  const creditedPartyName = readCellAfterLabel(html, 'Credited Party name');
  const transactionStatus = readCellAfterLabel(html, 'transaction status');
  const payerTelebirrNo = readCellAfterLabel(html, 'Payer telebirr no.');
  const creditedPartyAccountNo = readCellAfterLabel(html, 'Credited party account no');

  const invoiceRow = html.match(
    new RegExp(
      `<td[^>]*>\\s*${reference}\\s*</td>\\s*<td[^>]*>\\s*([^<]+?)\\s*</td>\\s*<td[^>]*>\\s*([^<]+?)\\s*</td>`,
      'i',
    ),
  );
  const paymentDateRaw = invoiceRow?.[1]?.trim() ?? null;
  const settledAmountRaw = invoiceRow?.[2]?.trim() ?? null;
  const settledAmount = parseBirrAmount(settledAmountRaw);
  const totalPaidAmount = parseBirrAmount(readCellAfterLabel(html, 'Total Paid Amount')) ?? settledAmount;
  const paymentDate = paymentDateRaw ? parseTelebirrPaymentDate(paymentDateRaw) : null;

  if (!payerName || !creditedPartyName || settledAmount == null || !paymentDateRaw) {
    return null;
  }

  if (transactionStatus && !/completed/i.test(transactionStatus)) {
    return null;
  }

  return {
    reference,
    receiptUrl: `https://transactioninfo.ethiotelecom.et/receipt/${reference}`,
    payerName,
    payerTelebirrNo: payerTelebirrNo ?? '',
    payerAccountType: readCellAfterLabel(html, 'Payer account type') ?? '',
    creditedPartyName,
    creditedPartyAccountNo: creditedPartyAccountNo ?? '',
    transactionStatus: transactionStatus ?? 'Completed',
    paymentDateRaw,
    paymentDateIsoUtc: paymentDate?.toISOString() ?? '',
    settledAmount,
    totalPaidAmount: totalPaidAmount ?? settledAmount,
    serviceFee: parseBirrAmount(readCellAfterLabel(html, 'Service fee')) ?? 0,
    serviceFeeVat: parseBirrAmount(readCellAfterLabel(html, 'Service fee VAT')) ?? 0,
    discountAmount: parseBirrAmount(readCellAfterLabel(html, 'Discount Amount')) ?? 0,
    stampDuty: parseBirrAmount(readCellAfterLabel(html, 'Stamp Duty')) ?? 0,
    paymentMode: readCellAfterLabel(html, 'Payment Mode') ?? 'telebirr',
    paymentReason: readCellAfterLabel(html, 'Payment Reason') ?? '',
    totalAmountInWords: readCellAfterLabel(html, 'Total Amount in word') ?? '',
    currency: 'ETB',
  };
}
