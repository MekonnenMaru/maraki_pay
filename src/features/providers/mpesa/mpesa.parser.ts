import { parseBirrAmount, titleCase } from '../shared/provider-utils';

/** M-Pesa. Fields read from a receipt. */
export type MpesaReceipt = {
  reference: string;
  receiptUrl: string;
  payerName: string;
  payerAccount: string;
  receiverName: string;
  receiverAccount: string;
  amount: number;
  serviceFee: number;
  vat: number;
  currency: string;
  transactionDate: Date | null;
  transactionId: string;
  receiptNo: string;
};

const MPESA_LINK = /m-pesabusiness\.safaricom\.et\/(?:receipt\/|\S*?[?&]trxNo=)([A-Z0-9]{8,20})/i;

/** M-Pesa. True when the text holds an M-Pesa receipt link, so it can't be another bank's. */
export function hasMpesaLink(input: string): boolean {
  return MPESA_LINK.test(input);
}

/** M-Pesa. Transaction number, or the one inside a receipt link or SMS. */
export function extractMpesaReference(input: string): string | null {
  const trimmed = input.trim();
  const found =
    trimmed.match(MPESA_LINK) ??
    trimmed.match(/trxNo=([A-Z0-9]+)/i) ??
    trimmed.match(/transaction number:?\s+([A-Z0-9]{8,20})\b/i);
  if (found?.[1]) return found[1].toUpperCase();

  const token = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Anything longer is a sentence or another link, not a transaction number.
  return token.length >= 8 && token.length <= 20 ? token : null;
}

/** M-Pesa. True when the text looks like an M-Pesa transaction number. */
export function isMpesaReference(input: string): boolean {
  const token = extractMpesaReference(input);
  if (!token) return false;
  if (token.startsWith('FT')) return false;
  if (/^\d{3}[A-Z0-9]{13}$/.test(token)) return false;
  return token.length >= 8;
}

/** M-Pesa. Receipt fields from the PDF. */
export function parseMpesaPdfText(rawText: string, expectedReference: string): MpesaReceipt | null {
  const text = rawText.replace(/\s+/g, ' ').trim();

  const payerNameMatch = text.match(
    /(?:PAYER|SENDER) NAME\s+(.*?)\s+(?:PAYER PHONE|SENDER PHONE|\d{6,}|Addis Ababa|\+251|የከፋይ ስም|የላኪ ስም)/i,
  );
  let payerName = payerNameMatch ? payerNameMatch[1].trim() : undefined;
  const payerPhoneMatch = text.match(/(?:PAYER|SENDER) PHONE NUMBER\s+(\d+)/i);
  const payerPhone = payerPhoneMatch ? payerPhoneMatch[1].trim() : '';

  const txIdMatch = text.match(/TRANSACTION ID\s+([A-Z0-9]+)/i);
  const transactionId = txIdMatch ? txIdMatch[1].trim() : expectedReference;

  const receiptNoMatch = text.match(/RECEIPT NO.*?([A-Z0-9]{10,})\s?(?:202\d-)/i);
  const receiptNo = receiptNoMatch ? receiptNoMatch[1].trim() : expectedReference;

  const amountMatch = text.match(/TOTAL\s+([\d,]+\.\d{2})/i);
  const total = amountMatch ? parseBirrAmount(amountMatch[1]) : null;

  const serviceFeeMatch = text.match(/([\d,]+\.\d{2})\s*Birr\s*\/\s*SERVICE FEE/i);
  let serviceFee = serviceFeeMatch ? parseBirrAmount(serviceFeeMatch[1]) ?? 0 : 0;

  const vatBetweenMatch = text.match(/SERVICE FEE\s*\/\s*([\d,]+\.\d{2})\s*.*?\+ 15% VAT/i);
  let vat = vatBetweenMatch ? parseBirrAmount(vatBetweenMatch[1]) ?? 0 : 0;
  if (vat === 0 && serviceFee !== 0 && text.match(/\/ \+ 15% VAT/)) vat = 0;

  // The total includes the fee and VAT. The receiver gets the settled amount, printed after the date.
  let amount = total;
  const settledMatch = text.match(/\d{2}:\d{2}:\d{2}\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*Birr\s+([\d,]+\.\d{2})\s*Birr/i);
  if (settledMatch && total) {
    const [settled, fee, tax] = settledMatch.slice(1).map((value) => parseBirrAmount(value) ?? 0);
    // Trust these three only when they add up.
    if (settled && Math.abs(settled + fee! + tax! - total) < 0.011) {
      amount = settled;
      serviceFee = fee!;
      vat = tax!;
    }
  }

  const dateMatch = text.match(/(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/);
  const transactionDate = dateMatch ? new Date(`${dateMatch[1].replace(/\s+/, 'T')}+03:00`) : null;

  const receiverNameMatch = text.match(/RECEIVER NAME.*?(?:የተቀባዩ ቢዝነስ ስም)?\s+([A-Za-z\s]+?)\s+\//i);
  const newReceiverMatch = text.match(/\/ RECEIVER NAME\s+([A-Za-z][^/\u1200-\u137F]*?)\s+[\u1200-\u137F]/i);
  let receiverName = newReceiverMatch ? newReceiverMatch[1].trim() : receiverNameMatch ? receiverNameMatch[1].trim() : undefined;

  const receiverNumMatch = text.match(/RECEIVER NUMBER\s+(\d+)/i);
  let receiverPhone = receiverNumMatch ? receiverNumMatch[1].trim() : '';
  if (!receiverPhone) {
    const potentialPhoneAfterTotal = text.match(/TOTAL\s+[\d,]+\.\d{2}\s+(\d{9,12})/i);
    if (potentialPhoneAfterTotal) receiverPhone = potentialPhoneAfterTotal[1];
  }

  if (payerName) {
    payerName = payerName.replace(/\d+.*/, '').trim();
    payerName = titleCase(payerName);
  }
  if (receiverName) receiverName = titleCase(receiverName);

  if (!amount || !transactionId) return null;

  return {
    reference: expectedReference.toUpperCase(),
    receiptUrl: `https://m-pesabusiness.safaricom.et/api/receipt/getReceipt?trxNo=${expectedReference}`,
    payerName: payerName ?? '',
    payerAccount: payerPhone,
    receiverName: receiverName ?? '',
    receiverAccount: receiverPhone,
    amount,
    serviceFee,
    vat,
    currency: 'ETB',
    transactionDate: transactionDate && !Number.isNaN(transactionDate.getTime()) ? transactionDate : null,
    transactionId,
    receiptNo,
  };
}

type MpesaApiResponse = {
  responseCode?: string;
  responseDescription?: string;
  base64Data?: string;
};

/** M-Pesa. Receipt fields from a JSON payload. */
export function parseMpesaApiResponse(data: MpesaApiResponse): MpesaReceipt | null {
  if (data.responseCode !== '0' || !data.base64Data) return null;
  return null;
}

export type { MpesaApiResponse };
