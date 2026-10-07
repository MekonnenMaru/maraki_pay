import { parseBirrAmount, titleCase } from '../shared/provider-utils';

/** Dashen. Fields read from a Dashen receipt. */
export type DashenReceipt = {
  reference: string;
  receiptUrl: string;
  senderName: string;
  senderAccount: string;
  receiverName: string;
  receiverAccount: string;
  institutionName: string;
  amount: number;
  total: number;
  currency: string;
  transactionDate: Date | null;
};

/** Dashen. Receipt number, or the id inside a Dashen receipt link. */
export function extractDashenReference(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/receipt\.dashensuperapp\.com\/receipt\/([A-Z0-9]+)/i);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();

  const compact = trimmed.replace(/\s/g, '').toUpperCase();
  if (/^\d{3}[A-Z0-9]{13}$/.test(compact)) return compact;
  return null;
}

/** Dashen. True when the text is a Dashen receipt number or link. */
export function isDashenReference(input: string): boolean {
  return extractDashenReference(input) != null;
}

/** Dashen. Receipt fields from the HTML page. */
export function parseDashenReceiptHtml(html: string, expectedReference: string): DashenReceipt | null {
  const reference = expectedReference.toUpperCase();
  const text = html.replace(/<[^>]+>/g, '\n').replace(/\s+/g, ' ');

  if (!text.toUpperCase().includes(reference)) return null;

  const senderName = text.match(/Sender Name:\s*(.*?)\s*Sender Account/i)?.[1]?.trim();
  const receiverName = text.match(/Receiver Name:\s*(.*?)\s*Receiver Account/i)?.[1]?.trim();
  const senderAccount = text.match(/Sender Account Number:\s*([A-Z0-9*]+)/i)?.[1]?.trim();
  const receiverAccount = text.match(/Receiver Account Number:\s*([A-Z0-9*]+)/i)?.[1]?.trim();
  const institutionName = text.match(/Institution Name:\s*(.*?)\s*Transaction Reference/i)?.[1]?.trim();
  const amountRaw = text.match(/Transaction Amount ETB\s*([\d,]+\.?\d*)/i)?.[1];
  const totalRaw = text.match(/Total ETB\s*([\d,]+\.?\d*)/i)?.[1];
  const dateRaw = text.match(/Transaction Date:\s*(.*?)\s*Transaction Amount/i)?.[1]?.trim();

  const amount = parseBirrAmount(amountRaw ?? null);
  if (!senderName || !receiverName || amount == null) return null;

  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  return {
    reference,
    receiptUrl: `https://receipt.dashensuperapp.com/receipt/${reference}`,
    senderName: titleCase(senderName),
    senderAccount: senderAccount ?? '',
    receiverName: titleCase(receiverName),
    receiverAccount: receiverAccount ?? '',
    institutionName: institutionName ? titleCase(institutionName) : '',
    amount,
    total: parseBirrAmount(totalRaw ?? null) ?? amount,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
  };
}

/** Dashen. Receipt fields from the PDF. */
export function parseDashenReceiptPdfText(rawText: string, expectedReference: string): DashenReceipt | null {
  const text = rawText.replace(/\s+/g, ' ').trim();
  const reference = expectedReference.toUpperCase();
  if (!text.includes(reference)) return null;

  const senderName = text.match(/Sender\s*Name\s*:?\s*(.*?)\s+(?:Sender\s*Account|Account)/i)?.[1]?.trim();
  const receiverName = text.match(/Receiver\s*Name\s*:?\s*(.*?)\s+(?:Phone|Institution|Receiver)/i)?.[1]?.trim();
  const senderAccount = text.match(/Sender\s*Account\s*(?:Number)?\s*:?\s*([A-Z0-9\*\-]+)/i)?.[1]?.trim();
  const receiverAccount = text.match(/Receiver\s*Account\s*(?:Number)?\s*:?\s*([A-Z0-9\*\-]+)/i)?.[1]?.trim();
  const institutionName = text.match(/Institution\s*Name\s*:?\s*(.*?)\s+(?:Transaction|Reference)/i)?.[1]?.trim();
  const amountRaw = text.match(/Transaction\s*Amount\s*(?:ETB|Birr)?\s*([\d,]+\.?\d*)/i)?.[1];
  const totalRaw = text.match(/Total\s*(?:ETB|Birr)?\s*([\d,]+\.?\d*)/i)?.[1];
  const dateRaw = text.match(/Transaction\s*Date\s*(?:&\s*Time)?\s*:?\s*([\d\/\-,: ]+(?:[APM]{2})?)/i)?.[1]?.trim();

  const amount = parseBirrAmount(amountRaw ?? null);
  if (!senderName || !receiverName || amount == null) return null;

  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  return {
    reference,
    receiptUrl: `https://receipt.dashensuperapp.com/receipt/${reference}`,
    senderName: titleCase(senderName),
    senderAccount: senderAccount ?? '',
    receiverName: titleCase(receiverName),
    receiverAccount: receiverAccount ?? '',
    institutionName: institutionName ? titleCase(institutionName) : '',
    amount,
    total: parseBirrAmount(totalRaw ?? null) ?? amount,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
  };
}
