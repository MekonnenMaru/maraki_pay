import { describe, expect, it } from 'vitest';
import { detectProvider, normalizeProviderReference, prepareDirectReference } from '../registry/registry';
import { extractMpesaReference, parseMpesaPdfText } from './mpesa.parser';

const link = 'https://m-pesabusiness.safaricom.et/receipt/ULU12ABCDE';
const sms = `Dear Abebe, you have sent 100.00 Birr to Sara Alemu 251700***000 on 30/12/26 at 5:57 PM. Transaction number ULU12ABCDE. Transaction fee 2.00 Birr. Get your receipt here: ${link}. Fayda : https://m-pesabusiness.safaricom.et/nid/login`;

const receipt = (total: string) =>
  'TRANSACTION INFORMATION / SENDER NAME Abebe Kebede 0084242753 22371880003 Addis Ababa, Arada Sub-City, +251 756 765434 ' +
  'Safaricom M-PESA Mobile Financial Services የላኪ ስም / PAYMENT METHOD M-PESA Main Account ' +
  '/ RECEIVER PHONE NUMBER TRANSACTION DETAIL / RECEIPT NO / PAYMENT DATE / SETTLED AMOUNT SCD3TKTLARPS 2026-12-30 17:57:25 ' +
  '100.00 2.00 Birr 0.30 Birr / SERVICE FEE / + 15% VAT / TOTAL AMOUNT IN WORDS One Hundred Birr Only ' +
  `/ TOTAL ${total} 251700000000 / TRANSACTION ID ULU12ABCDE የግብይት ቁጥር / SENDER PHONE NUMBER 251711000000 ` +
  '/ SENDER TIN NO - - - / RECEIVER NAME Sara Alemu Bekele የተቀባዩ ስም / THANK YOU FOR USING M-PESA';

describe('M-Pesa reference', () => {
  it.each(['ULU12ABCDE', ' ulu12abcde ', link, sms, `${link.replace('receipt/', 'api/receipt/getReceipt?trxNo=')}`])(
    'reads the transaction number from %s',
    (input) => {
      expect(extractMpesaReference(input)).toBe('ULU12ABCDE');
      expect(normalizeProviderReference('MPESA', input)).toBe('ULU12ABCDE');
    },
  );

  it.each([link, sms])('is detected as M-Pesa when no bank is given: %s', (input) => {
    expect(detectProvider(prepareDirectReference(input))).toBe('mpesa');
  });

  it('ignores text without a transaction number', () => {
    expect(extractMpesaReference('hello there, this is not a payment at all')).toBeNull();
  });
});

describe('M-Pesa receipt', () => {
  it('reads names, phones, time and the amount without fees', () => {
    expect(parseMpesaPdfText(receipt('102.30'), 'ULU12ABCDE')).toMatchObject({
      payerName: 'Abebe Kebede',
      payerAccount: '251711000000',
      receiverName: 'Sara Alemu Bekele',
      receiverAccount: '251700000000',
      amount: 100,
      serviceFee: 2,
      vat: 0.3,
      receiptNo: 'SCD3TKTLARPS',
      transactionId: 'ULU12ABCDE',
      transactionDate: new Date('2026-12-30T17:57:25+03:00'),
    });
  });

  it('uses the total when the parts do not add up', () => {
    expect(parseMpesaPdfText(receipt('150.00'), 'ULU12ABCDE')?.amount).toBe(150);
  });
});
