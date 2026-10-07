import { parseBirrAmount, readLabelValue, titleCase } from '../shared/provider-utils';

/** Awash. Fields read from a receipt page. */
export type AwashReceipt = {
  reference: string;
  receiptUrl: string;
  payerName: string;
  payerAccount: string;
  receiverName: string;
  receiverAccount: string;
  amount: number;
  currency: string;
  transactionDate: Date | null;
};

/** Awash. Receipt id, or the path of an Awash receipt link. */
export function extractAwashReference(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/awashpay\.awashbank\.com(?::\d+)?\/(.+)/i);
  if (urlMatch?.[1]) return urlMatch[1].replace(/^\/+/, '');

  const compact = trimmed.replace(/\s/g, '');
  if (/^[-A-Z0-9]{10,}$/i.test(compact) && compact.startsWith('-')) return compact;
  return null;
}

/** Awash. True when the text is an Awash receipt id or link. */
export function isAwashReference(input: string): boolean {
  return extractAwashReference(input) != null;
}

function readHtmlRowValue(html: string, label: string): string | null {
  const rowPattern = new RegExp(
    `<tr[^>]*>[\\s\\S]*?${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?<td[^>]*>\\s*([^<]+?)\\s*</td>`,
    'i',
  );
  const match = html.match(rowPattern);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || null;
}

/** Awash. Receipt fields from the HTML page. */
export function parseAwashReceiptHtml(html: string, receiptId: string): AwashReceipt | null {
  const payerName =
    readHtmlRowValue(html, 'Sender Name') ??
    readLabelValueFromText(html, 'Sender Name');
  const payerAccount =
    readHtmlRowValue(html, 'Sender Account') ??
    readLabelValueFromText(html, 'Sender Account');
  const receiverName =
    readHtmlRowValue(html, 'Beneficiary name') ??
    readHtmlRowValue(html, 'Receiver Name') ??
    readLabelValueFromText(html, 'Beneficiary name');
  const receiverAccount =
    readHtmlRowValue(html, 'Beneficiary Account') ??
    readHtmlRowValue(html, 'Receiver Account') ??
    readLabelValueFromText(html, 'Beneficiary Account');
  const amountRaw =
    readHtmlRowValue(html, 'Amount') ?? readLabelValueFromText(html, 'Amount');
  const dateRaw =
    readHtmlRowValue(html, 'Transaction Date') ??
    readHtmlRowValue(html, 'Transaction Time') ??
    readLabelValueFromText(html, 'Transaction Date');
  const reference =
    readHtmlRowValue(html, 'Transaction ID') ??
    readLabelValueFromText(html, 'Transaction ID') ??
    receiptId;

  const amount = parseBirrAmount(amountRaw);
  if (!payerName || !receiverName || amount == null) return null;

  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  return {
    reference,
    receiptUrl: `https://awashpay.awashbank.com:8225/${receiptId}`,
    payerName: titleCase(payerName),
    payerAccount: payerAccount ?? '',
    receiverName: titleCase(receiverName),
    receiverAccount: receiverAccount ?? '',
    amount,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
  };
}

function readLabelValueFromText(html: string, label: string): string | null {
  const text = html.replace(/<[^>]+>/g, '\n');
  return readLabelValue(text, label);
}
