import { describe, expect, it } from 'vitest';
import {
  extractCbeBirrPhone,
  extractCbeBirrReference,
  parseCbeBirrPdfText,
} from './cbebirr.parser';

const sms =
  'Dear mekonen, you received 3,300.00Br. from 0915676438 - BALOMA UTALO UKA on 14/10/26 13:46,Txn ID DJE71RMZ7VT.Your CBE Birr account balance is 7,723.40Br. Thank you! For invoice https://cbepay1.cbe.com.et/aureceipt?TID=DJE71RMZ7VT&PH=251918101037';

const pdfText =
  'Sub city: mekonen asrat maru Wereda/kebele: Debit Account 0915676438 - BALOMA UTALO UKA Credit Account 0918101037 - mekonen asrat maru Receiver Name 0918101037 - mekonen asrat maru Order ID DJE71RMZ7VT Transaction Status Completed Reference gift : Transaction Details Receipt Number Transaction Date Amount DJE71RMZ7VT 2026-10-14 13:46 3300.00 3300.00 0.00 0.00 3300.00 Paid amount';

describe('cbebirr parser', () => {
  it('reads an 11-character receipt number', () => {
    expect(extractCbeBirrReference('DJE71RMZ7VT')).toBe('DJE71RMZ7VT');
    expect(extractCbeBirrReference('CBB1234567')).toBe('CBB1234567');
  });

  it('reads the receipt number and phone from an SMS', () => {
    expect(extractCbeBirrReference(sms)).toBe('DJE71RMZ7VT');
    expect(extractCbeBirrPhone(sms)).toBe('251918101037');
  });

  it('parses the spaced receipt line from the PDF', () => {
    const receipt = parseCbeBirrPdfText(pdfText, 'DJE71RMZ7VT');
    expect(receipt?.amount).toBe(3300);
    expect(receipt?.receiptNumber).toBe('DJE71RMZ7VT');
    expect(receipt?.transactionDate?.toISOString()).toBe('2026-10-14T10:46:00.000Z');
    expect(receipt?.receiverName).toContain('mekonen asrat maru');
  });
});
