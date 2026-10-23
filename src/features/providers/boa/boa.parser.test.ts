import { describe, expect, it } from 'vitest';
import { extractBoaReference, parseBoaApiResponse, resolveBoaSuffix } from './boa.parser';

const sms = `Dear Mekonen, your account 1*67 was debited with ETB 1,000.00. Available Balance: ETB 549,418.61.
Receipt: https://cs.bankofabyssinia.com/slip/?trx=FT26288W5BJ423667
Feedback: https://cs.bankofabyssinia.com/cs/?trx=DFT26288W5BJ4`;

describe('boa parser', () => {
  it('reads the FT number and the 5 digits hidden in a slip link', () => {
    expect(extractBoaReference(sms)).toBe('FT26288W5BJ4');
    expect(resolveBoaSuffix(sms)).toBe('23667');
    expect(extractBoaReference('FT26288W5BJ423667')).toBe('FT26288W5BJ4');
    expect(resolveBoaSuffix('FT26288W5BJ423667')).toBe('23667');
  });

  it('does not treat the masked account in an SMS as the suffix', () => {
    expect(resolveBoaSuffix('FT26288W5BJ4', '1*67')).toBeNull();
    expect(resolveBoaSuffix('FT26288W5BJ4', '23667')).toBe('23667');
  });

  it('parses the slip date in Ethiopia local time', () => {
    const receipt = parseBoaApiResponse(
      {
        header: { status: 'success' },
        body: [
          {
            "Payer's Name": 'MEKONEN MARU ASRAT',
            "Receiver's Name": 'TSILATE MUSIE ESHETIE',
            "Receiver's Account": '1******73',
            'Transferred Amount': '1000.00',
            'Transaction Date': '14/10/26 21:13',
            'Transaction Reference': 'FT26288W5BJ4',
          },
        ],
      },
      'FT26288W5BJ4',
      '23667',
    );
    expect(receipt?.amount).toBe(1000);
    expect(receipt?.payerName).toBe('Mekonen Maru Asrat');
    expect(receipt?.receiverName).toBe('Tsilate Musie Eshetie');
    expect(receipt?.transactionDate?.toISOString()).toBe('2026-10-14T18:13:00.000Z');
  });
});
