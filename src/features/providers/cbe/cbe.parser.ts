import { titleCase, parseBirrAmount } from '../shared/provider-utils';

/** CBE. Fields read from a CBE receipt. */
export type CbeReceipt = {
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

type CbeTransactionResponse = {
  id?: string;
  debitAccountHolder?: string;
  debitAccountNo?: string;
  creditAccountHolder?: string;
  creditAccountNo?: string;
  amountCredited?: string;
  dateTimes?: string[];
  paymentDetails?: string[];
};

/** CBE. Receipt from the newer JSON API. */
export function parseCbeJsonReceipt(data: CbeTransactionResponse, token: string): CbeReceipt | null {
  const amount = parseBirrAmount(data.amountCredited ?? null);
  if (!amount || !data.debitAccountHolder || !data.creditAccountHolder) return null;

  const dateRaw = data.dateTimes?.[0];
  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  return {
    reference: (data.id ?? token).toUpperCase(),
    payerName: titleCase(data.debitAccountHolder),
    payerAccount: data.debitAccountNo ?? '',
    receiverName: titleCase(data.creditAccountHolder),
    receiverAccount: data.creditAccountNo ?? '',
    amount,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
    reason: data.paymentDetails?.join(' ') || null,
    receiptUrl: `https://mbreciept.cbe.com.et/${token}`,
  };
}

/** CBE. Receipt from the older PDF. */
export function parseCbePdfText(rawText: string): CbeReceipt | null {
  const text = rawText.replace(/\s+/g, ' ').trim();

  const payerName = text.match(/Payer\s*:?\s*(.*?)\s+Account/i)?.[1]?.trim();
  const receiverName = text.match(/Receiver\s*:?\s*(.*?)\s+Account/i)?.[1]?.trim();
  const accountMatches = [...text.matchAll(/Account\s*:?\s*([A-Z0-9]?\*{4}\d{4})/gi)];
  const payerAccount = accountMatches?.[0]?.[1] ?? '';
  const receiverAccount = accountMatches?.[1]?.[1] ?? '';
  const reason = text.match(/Reason\s*\/\s*Type of service\s*:?\s*(.*?)\s+Transferred Amount/i)?.[1]?.trim() ?? null;
  const amountText = text.match(/Transferred Amount\s*:?\s*([\d,]+\.\d{2})\s*ETB/i)?.[1];
  const reference = text.match(/Reference No\.?\s*\(VAT Invoice No\)\s*:?\s*([A-Z0-9]+)/i)?.[1]?.trim();
  const dateRaw = text.match(/Payment Date & Time\s*:?\s*([\d\/,: ]+[APM]{2})/i)?.[1]?.trim();
  const amount = parseBirrAmount(amountText ?? null);
  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  if (!payerName || !receiverName || !amount || !reference) return null;

  return {
    reference: reference.toUpperCase(),
    payerName: titleCase(payerName),
    payerAccount,
    receiverName: titleCase(receiverName),
    receiverAccount,
    amount,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
    reason,
    receiptUrl: '',
  };
}
