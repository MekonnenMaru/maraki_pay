import { describe, expect, it } from 'vitest';
import { extractCbeReference, extractLegacyCbeUrlData, extractNewCbeToken } from './cbe.reference';

const sms =
  'Dear  Suleyman Abdu Hassen You have successfully transferred ETB200.00 from account 1**8728 to account 1**8617 (Samuel Addis Abate). Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxNHXqWzsordyc9H0  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6';

describe('cbe reference', () => {
  it('keeps the receipt token case when it is inside an SMS', () => {
    expect(extractNewCbeToken(sms)).toBe('v2-hfHCxNHXqWzsordyc9H0');
    expect(extractNewCbeToken('https://mbreciept.cbe.com.et/v2-hfHCxNHXqWzsordyc9H0')).toBe(
      'v2-hfHCxNHXqWzsordyc9H0',
    );
  });

  it.each([
    'https://apps.cbe.com.et:100/?id=FT26364F1GTC12345678',
    'You have transferred ETB 50.00. https://apps.cbe.com.et:100/?id=FT26364F1GTC12345678. Thanks for Banking with CBE',
  ])('reads the FT number and suffix from the older link in %j', (input) => {
    expect(extractLegacyCbeUrlData(input)).toEqual({ reference: 'FT26364F1GTC', suffix: '12345678' });
    expect(extractCbeReference(input)).toBe('FT26364F1GTC');
  });

  it('ignores older links with a malformed id', () => {
    expect(extractLegacyCbeUrlData('https://apps.cbe.com.et:100/?id=FT26364F1GTC123456789')).toBeNull();
    expect(extractLegacyCbeUrlData('https://apps.cbe.com.et:100/?id=FT26364F1GTC')).toBeNull();
  });
});
