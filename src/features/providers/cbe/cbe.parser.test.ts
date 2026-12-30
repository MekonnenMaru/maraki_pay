import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cbeProvider } from './cbe.adapter';
import { CbeReceiptResponse, isCbePaymentCompleted, parseCbeJsonReceipt, parseCbePdfText } from './cbe.parser';

const token = 'v2-hfHCxNHXqWzsordyc9H0';
const fixture = JSON.parse(
  readFileSync(join(process.cwd(), 'tests/fixtures/cbe-json-response.json'), 'utf8'),
) as CbeReceiptResponse;

describe('cbe json receipt', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the transfer, not the fees or the bank VAT receipt number', () => {
    expect(parseCbeJsonReceipt(fixture, token)).toMatchObject({
      reference: 'FT25211G11JQ',
      amount: 1250.75,
      payerName: 'John Doe',
      receiverName: 'Merchant Plc',
      receiverAccount: '1****5566',
      transactionDate: new Date('2026-12-30T10:17:00+03:00'),
      receiptUrl: `https://mbreciept.cbe.com.et/${token}`,
    });
  });

  it('reads the PDF payment date as Ethiopian time', () => {
    const receipt = parseCbePdfText(
      'Payer JOHN DOE Account 1****2233 Receiver MERCHANT PLC Account 1****5566 ' +
        'Payment Date & Time 12/30/2026, 7:48:00 AM Reference No. (VAT Invoice No) FT25211G11JQ ' +
        'Reason / Type of service Rent Transferred Amount 50.00 ETB',
    );
    expect(receipt?.transactionDate).toEqual(new Date('2026-12-30T07:48:00+03:00'));
  });

  it('returns null when the payment is missing', () => {
    expect(parseCbeJsonReceipt({}, token)).toBeNull();
  });

  it.each([
    [{ status: 'COMPLETED' }, true],
    [{ status: 'PENDING' }, false],
    [{ status: 'FAILED' }, false],
    [{ status: 'COMPLETED', statusDesc: 'FAILURE' }, false],
    [{ status: 'COMPLETED', thirdPartyStatus: 'PENDING' }, false],
    [{ status: 'COMPLETED', thirdPartyStatus: 'SUCCESS' }, true],
  ])('completed check for %j is %s', (payment, expected) => {
    expect(isCbePaymentCompleted({ payment })).toBe(expected);
  });

  it('calls the receipt endpoint and rejects a failed transfer', async () => {
    const failed = { payment: { ...fixture.payment, status: 'FAILED' } };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => failed });
    vi.stubGlobal('fetch', fetchMock);

    const result = await cbeProvider.verify({ reference: `https://mbreciept.cbe.com.et/${token}` });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`https://mbreciept.cbe.com.et/api/receipt/${token}`);
    expect(result.verified).toBe(false);
    expect(result.raw?.error).toBe('TRANSACTION_NOT_COMPLETED');
  });
});
