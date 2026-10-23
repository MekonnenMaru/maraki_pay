import { describe, expect, it } from 'vitest';
import { extractDashenReference, parseDashenReceiptHtml } from './dashen.parser';

const html = `
<p><strong>Sender Name:</strong> Zerihun Tesfaye Tsige</p>
<p><strong>Sender Account Number:</strong> 5052******001</p>
<p><strong>Receiver Name:</strong> Mekonen Maru Asrat</p>
<p><strong>Beneficiary Bank Name:</strong> Dashen Bank Sc</p>
<p><strong>Institution Name:</strong> Dashen Bank sc</p>
<p><strong>Receiver Account Number:</strong> 5252******011</p>
<p><strong>Transaction Reference:</strong> 052WDTS2624108KC</p>
<p><strong>Transaction Date:</strong> Aug 29, 2026, 11:51:29 am</p>
<table><tr><td>Transaction Amount</td><td>ETB 5000.00</td></tr>
<tr><td>Total</td><td>ETB 5,000.00</td></tr></table>
`;

describe('dashen parser', () => {
  it('reads the receipt id from the bank host', () => {
    expect(
      extractDashenReference('https://receipts.dashenbanksc.com/receipt/052WDTS2624108KC'),
    ).toBe('052WDTS2624108KC');
  });

  it('parses the current electronic receipt page', () => {
    const receipt = parseDashenReceiptHtml(html, '052WDTS2624108KC');
    expect(receipt?.amount).toBe(5000);
    expect(receipt?.senderName).toBe('Zerihun Tesfaye Tsige');
    expect(receipt?.receiverName).toBe('Mekonen Maru Asrat');
    expect(receipt?.receiverAccount).toBe('5252******011');
    expect(receipt?.transactionDate?.toISOString()).toBe('2026-08-29T08:51:29.000Z');
  });
});
