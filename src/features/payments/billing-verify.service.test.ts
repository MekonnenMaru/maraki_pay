import { describe, expect, it } from 'vitest';
import { yearlySavingsBreakdown } from '../catalog/catalog.service';
import { normalizeBillingReference, normalizeBillingAccount } from './billing-verify.service';

describe('normalizeBillingReference', () => {
  it('normalizes Telebirr codes from SMS text', () => {
    expect(normalizeBillingReference('TELEBIRR', 'Your txn DF79O7F16B is done')).toBe('DF79O7F16B');
  });

  it('uppercases other provider references', () => {
    expect(normalizeBillingReference('CBE', 'ft123abc')).toBe('FT123ABC');
  });
});

describe('yearlySavingsBreakdown', () => {
  it('computes percent and ETB saved', () => {
    const monthly = {
      id: 'm',
      code: 'MONTHLY',
      label: 'Monthly',
      priceEtb: 999,
      periodDays: 30,
    };
    const yearly = {
      id: 'y',
      code: 'YEARLY',
      label: 'Yearly',
      priceEtb: 9990,
      periodDays: 365,
    };
    expect(yearlySavingsBreakdown(monthly, yearly)).toEqual({ percent: 17, etbSaved: 1998 });
  });

  it('returns null when yearly price equals monthly (misconfiguration)', () => {
    const t = {
      id: 'm',
      code: 'MONTHLY',
      label: 'Monthly',
      priceEtb: 999,
      periodDays: 30,
    };
    const y = { ...t, id: 'y', code: 'YEARLY', periodDays: 365 };
    expect(yearlySavingsBreakdown(t, y)).toBeNull();
  });
});

describe('normalizeBillingAccount', () => {
  it('strips spaces from account numbers', () => {
    expect(normalizeBillingAccount('0911 000 000')).toBe('0911000000');
  });
});
