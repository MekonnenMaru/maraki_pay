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

const DASHEN_REFERENCE = /^\d{3}[A-Z0-9]{13}$/;
const DASHEN_RECEIPT_HOSTS = /(?:receipt\.dashensuperapp\.com|receipts\.dashenbanksc\.com)\/receipt\/([A-Z0-9]+)/i;

/** Dashen. Public receipt page. The Super App host no longer serves these slips. */
export function dashenReceiptUrl(reference: string): string {
  return `https://receipts.dashenbanksc.com/receipt/${reference}`;
}

const DASHEN_MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

/** Dashen. `Aug 29, 2026, 11:51:29 am` is Ethiopia local time. */
function parseDashenDate(raw: string): Date | null {
  const match = raw
    .trim()
    .match(/^([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4}),\s+(\d{1,2}):(\d{2}):(\d{2})\s*([ap]m)$/i);
  if (!match) return null;
  const month = DASHEN_MONTHS[match[1].slice(0, 3).toLowerCase()];
  if (!month) return null;
  let hour = Number(match[4]);
  const ampm = match[7].toLowerCase();
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;
  const date = new Date(
    `${match[3]}-${month}-${match[2].padStart(2, '0')}T${String(hour).padStart(2, '0')}:${match[5]}:${match[6]}+03:00`,
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function isDashenToken(token: string): boolean {
  return DASHEN_REFERENCE.test(token);
}

/** Dashen. Receipt number, or the id inside a Dashen receipt link. */
export function extractDashenReference(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(DASHEN_RECEIPT_HOSTS);
  if (urlMatch?.[1] && isDashenToken(urlMatch[1].toUpperCase())) return urlMatch[1].toUpperCase();

  const labeled = trimmed.match(/Transaction\s+Reference\s*:?\s*([A-Z0-9]+)/i);
  if (labeled?.[1] && isDashenToken(labeled[1].toUpperCase())) return labeled[1].toUpperCase();

  const compact = trimmed.replace(/\s/g, '').toUpperCase();
  if (isDashenToken(compact)) return compact;
  return null;
}

/** Dashen. True when the text is a Dashen receipt number or link. */
export function isDashenReference(input: string): boolean {
  return extractDashenReference(input) != null;
}

function fieldBefore(text: string, label: string, stops: string[]): string | undefined {
  const start = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stop = stops.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const match = text.match(new RegExp(`${start}\\s*:?\\s*(.*?)\\s*(?:${stop}|$)`, 'i'));
  const value = match?.[1]?.replace(/\s+/g, ' ').trim();
  return value || undefined;
}

/** Dashen. Receipt fields from the HTML page. */
export function parseDashenReceiptHtml(html: string, expectedReference: string): DashenReceipt | null {
  const reference = expectedReference.toUpperCase();
  const text = html.replace(/<[^>]+>/g, '\n').replace(/\s+/g, ' ');

  if (!text.toUpperCase().includes(reference)) return null;

  const senderName = fieldBefore(text, 'Sender Name', ['Sender Account']);
  const receiverName = fieldBefore(text, 'Receiver Name', [
    'Beneficiary Bank',
    'Receiver Account',
    'Institution Name',
  ]);
  const senderAccount = text.match(/Sender Account Number:\s*([A-Z0-9*]+)/i)?.[1]?.trim();
  const receiverAccount = text.match(/Receiver Account Number:\s*([A-Z0-9*]+)/i)?.[1]?.trim();
  const institutionName = fieldBefore(text, 'Institution Name', [
    'Receiver Account',
    'Transaction Reference',
  ]);
  const amountRaw = text.match(/Transaction Amount(?:\s*ETB)?\s*([\d,]+\.?\d*)/i)?.[1];
  const totalRaw = text.match(/Total(?:\s*ETB)?\s*([\d,]+\.?\d*)/i)?.[1];
  const dateRaw = fieldBefore(text, 'Transaction Date', ['Transaction Details', 'Transaction Amount']);

  const amount = parseBirrAmount(amountRaw ?? null);
  if (!senderName || !receiverName || amount == null) return null;

  const transactionDate = dateRaw ? parseDashenDate(dateRaw) : null;

  return {
    reference,
    receiptUrl: dashenReceiptUrl(reference),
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
    receiptUrl: dashenReceiptUrl(reference),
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
