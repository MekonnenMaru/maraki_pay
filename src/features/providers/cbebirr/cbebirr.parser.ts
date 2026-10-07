import { parseBirrAmount } from '../shared/provider-utils';

/** CBE Birr. Fields read from a receipt PDF. */
export type CbeBirrReceipt = {
  reference: string;
  receiptNumber: string;
  receiptUrl: string;
  customerName: string;
  receiverName: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  totalPaidAmount: number;
  currency: string;
  transactionDate: Date | null;
  transactionStatus: string;
  paymentReason: string;
  paymentChannel: string;
};

/** CBE Birr. 10-character receipt number, or the id inside a receipt link. */
export function extractCbeBirrReference(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/[?&]TID=([A-Z0-9]+)/i);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();

  const token = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z0-9]{10}$/.test(token)) return token;
  return null;
}

/** CBE Birr. True when the text is a receipt number or link. */
export function isCbeBirrReference(input: string): boolean {
  return extractCbeBirrReference(input) != null;
}

/** CBE Birr. Payer phone rewritten to 251 format. */
export function normalizeCbeBirrPhone(phone?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('251') && digits.length >= 12) return digits;
  if (digits.startsWith('0') && digits.length >= 10) return `251${digits.slice(1)}`;
  if (digits.length >= 9) return `251${digits}`;
  return null;
}

function extractValue(text: string, pattern: RegExp): string {
  const match = text.match(pattern);
  const result = match?.[1]?.trim() ?? '';
  return result.replace(/\n/g, ' ').replace(/\s{2,}/g, ' ');
}

/** CBE Birr. Receipt fields from the PDF. */
export function parseCbeBirrPdfText(pdfText: string, receiptNumber: string): CbeBirrReceipt | null {
  const customerName = extractValue(
    pdfText,
    /Sub city:[\s\n]+([A-Z\s]+?)[\s\n]+Wereda\/kebele:/i,
  );
  const debitAccountMatch = pdfText.match(/Debit Account\s*(Org Account|[\s\S]*?)(?=\s*Credit Account)/i);
  const debitAccount = debitAccountMatch ? debitAccountMatch[1].replace(/\n/g, ' ').trim() : '';
  const creditAccount = extractValue(pdfText, /Credit Account\s*([\s\S]*?)(?=\s*Receiver Name)/i);
  const receiverName = extractValue(pdfText, /Receiver Name\s*([\s\S]*?)(?=\s*Order ID)/i);
  const transactionStatus = extractValue(pdfText, /Transaction Status\s*([a-zA-Z]+)/i);

  const refMatch = pdfText.match(/Reference[\s:]*([\s\S]*?)(?=\s*(?:Transaction Details|Receipt Number|የኢትዮጵያ|Commercial Bank))/i);
  let reference = refMatch ? refMatch[1].replace(/\n/g, ' ').trim().replace(/^[\s:]+|[\s:]+$/g, '') : receiptNumber;

  const receiptDataMatch = pdfText.match(/([A-Z0-9]{10})(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})([\d.]+)/);
  const parsedReceiptNumber = receiptDataMatch ? receiptDataMatch[1] : receiptNumber;
  const dateRaw = receiptDataMatch ? receiptDataMatch[2] : '';
  const amountRaw = receiptDataMatch ? receiptDataMatch[3] : '';

  const financialMatch = pdfText.match(/([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+Paid amount/i);
  const totalPaidRaw = financialMatch ? financialMatch[4] : amountRaw;

  const paymentMatch = pdfText.match(/Payment Channel[\s\n]+([^\n]+)[\s\n]+([^\n]+)[\s\n]+([^\n]+)/i);
  const paymentReason = paymentMatch ? paymentMatch[2].trim() : '';
  const paymentChannel = paymentMatch ? paymentMatch[3].trim() : '';

  const amount = parseBirrAmount(amountRaw) ?? parseBirrAmount(totalPaidRaw);
  if (!customerName && !parsedReceiptNumber && !amount) return null;

  const transactionDate = dateRaw ? new Date(dateRaw) : null;

  return {
    reference: reference || parsedReceiptNumber,
    receiptNumber: parsedReceiptNumber,
    receiptUrl: '',
    customerName,
    receiverName,
    debitAccount,
    creditAccount,
    amount: amount ?? 0,
    totalPaidAmount: parseBirrAmount(totalPaidRaw) ?? amount ?? 0,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
    transactionStatus: transactionStatus || 'success',
    paymentReason,
    paymentChannel,
  };
}
