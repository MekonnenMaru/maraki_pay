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

/** CBE. Body of `mbreciept.cbe.com.et/api/receipt/<token>`. */
export type CbeReceiptResponse = {
  payment?: {
    payer?: string;
    payerAccount?: string;
    receiver?: string;
    receiverAccount?: string;
    dateTime?: string;
    referenceNo?: string;
    reason?: string;
    amount?: string;
    status?: string;
    statusDesc?: string;
    thirdPartyStatus?: string;
  };
};

/** CBE. Same success rule as CBE's own receipt page: failed and pending transfers also have receipts. */
export function isCbePaymentCompleted(data: CbeReceiptResponse): boolean {
  const thirdPartyStatus = data.payment?.thirdPartyStatus?.toUpperCase();
  if (thirdPartyStatus) return thirdPartyStatus === 'SUCCESS';
  if (data.payment?.statusDesc?.toUpperCase() === 'FAILURE') return false;
  const status = data.payment?.status?.toUpperCase();
  return !status || status === 'COMPLETED';
}

/** CBE. Receipts show Ethiopian time with no offset, e.g. "Dec 30, 2026, 10:17 AM". */
function parseCbeDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const date = new Date(`${raw} GMT+0300`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** CBE. Receipt from the newer JSON API. */
export function parseCbeJsonReceipt(data: CbeReceiptResponse, token: string): CbeReceipt | null {
  const payment = data.payment;
  const amount = parseBirrAmount(payment?.amount);
  if (!payment?.payer || !payment.receiver || !payment.referenceNo || !amount) return null;

  return {
    reference: payment.referenceNo.toUpperCase(),
    payerName: titleCase(payment.payer),
    payerAccount: payment.payerAccount ?? '',
    receiverName: titleCase(payment.receiver),
    receiverAccount: payment.receiverAccount ?? '',
    amount,
    currency: 'ETB',
    transactionDate: parseCbeDate(payment.dateTime),
    reason: payment.reason || null,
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

  if (!payerName || !receiverName || !amount || !reference) return null;

  return {
    reference: reference.toUpperCase(),
    payerName: titleCase(payerName),
    payerAccount,
    receiverName: titleCase(receiverName),
    receiverAccount,
    amount,
    currency: 'ETB',
    transactionDate: parseCbeDate(dateRaw),
    reason,
    receiptUrl: '',
  };
}
