import { describe, expect, it } from 'vitest';
import { normalizeBillingReference, normalizeBillingAccount } from './billing-verify.service';

describe('normalizeBillingReference', () => {
  it('normalizes Telebirr codes from SMS text', () => {
    expect(normalizeBillingReference('TELEBIRR', 'Your txn DF79O7F16B is done')).toBe('DF79O7F16B');
  });

  it('uppercases other provider references', () => {
    expect(normalizeBillingReference('CBE', 'ft123abc')).toBe('FT123ABC');
  });
});

describe('normalizeBillingAccount', () => {
  it('strips spaces from account numbers', () => {
    expect(normalizeBillingAccount('0911 000 000')).toBe('0911000000');
  });
});
