import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseTelebirrReceiptHtml, extractTelebirrReference, parseTelebirrPaymentDate } from './telebirr.parser';

const fixture = readFileSync(join(process.cwd(), 'tests/fixtures/telebirr-DI45FUX5QB.html'), 'utf8');

describe('telebirr parser', () => {
  it('extracts reference from SMS URL', () => {
    expect(
      extractTelebirrReference('https://transactioninfo.ethiotelecom.et/receipt/DI45FUX5QB'),
    ).toBe('DI45FUX5QB');
  });

  it('extracts reference from Telebirr SMS text', () => {
    const sms = `Dear Customer
You have transferred ETB 100.00 to Merchant (2519****0000) on 01/01/2026 12:00:00.
Your transaction number is DF79O7F16B.
Thank you for using telebirr`;
    expect(extractTelebirrReference(sms)).toBe('DF79O7F16B');
  });

  it('parses DI45FUX5QB receipt', () => {
    const receipt = parseTelebirrReceiptHtml(fixture, 'DI45FUX5QB');
    expect(receipt).not.toBeNull();
    expect(receipt?.settledAmount).toBe(11);
    expect(receipt?.totalPaidAmount).toBe(12);
    expect(receipt?.payerName).toBe('Mekonen Maru Asrat');
    expect(receipt?.creditedPartyName).toBe('Mekonen Maru Asrat');
    expect(receipt?.creditedPartyAccountNo).toBe('2519****1364');
    expect(receipt?.payerTelebirrNo).toBe('2519****1037');
    expect(receipt?.paymentDateRaw).toBe('04-09-2026 16:25:09');
  });

  it('parses payment date in Ethiopia local time', () => {
    const date = parseTelebirrPaymentDate('04-09-2026 16:25:09');
    expect(date?.toISOString()).toBe('2026-09-04T13:25:09.000Z');
  });
});
