import { describe, expect, it } from 'vitest';
import { extractNewCbeToken } from './cbe.reference';

const sms =
  'Dear  Suleyman Abdu Hassen You have successfully transferred ETB200.00 from account 1**8728 to account 1**8617 (Samuel Addis Abate). Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxNHXqWzsordyc9H0  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6';

describe('cbe reference', () => {
  it('keeps the receipt token case when it is inside an SMS', () => {
    expect(extractNewCbeToken(sms)).toBe('v2-hfHCxNHXqWzsordyc9H0');
    expect(extractNewCbeToken('https://mbreciept.cbe.com.et/v2-hfHCxNHXqWzsordyc9H0')).toBe(
      'v2-hfHCxNHXqWzsordyc9H0',
    );
  });
});
