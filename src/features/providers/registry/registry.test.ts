import { describe, it, expect } from 'vitest';
import {
  detectProvider,
  getProvider,
  listProviders,
  normalizeProviderCode,
  normalizeProviderReference,
  prepareDirectReference,
} from './registry';

describe('provider registry', () => {
  it('lists every bank adapter', () => {
    const providers = listProviders();
    expect(providers.map((provider) => provider.code)).toEqual([
      'CBE',
      'TELEBIRR',
      'CBE_BIRR',
      'DASHEN',
      'BOA',
      'AWASH',
      'MPESA',
    ]);
  });

  it('resolves aliases to the canonical code', () => {
    expect(normalizeProviderCode('abyssinia')).toBe('BOA');
    expect(normalizeProviderCode('boa')).toBe('BOA');
    expect(normalizeProviderCode('cbe-birr')).toBe('CBE_BIRR');
    expect(normalizeProviderCode('cbebirr')).toBe('CBE_BIRR');
    expect(normalizeProviderCode('TELEBIRR')).toBe('TELEBIRR');
    expect(normalizeProviderCode('cbe birr')).toBe('CBE_BIRR');
    expect(getProvider('abyssinia').code).toBe('BOA');
    expect(getProvider('cbe_birr').code).toBe('CBE_BIRR');
  });

  it('uppercases unknown catalog codes', () => {
    expect(normalizeProviderCode('foo bar')).toBe('FOO_BAR');
  });

  it('throws for an unknown adapter', () => {
    expect(() => getProvider('unknown')).toThrow('Unknown provider');
  });

  it('detects Telebirr, Dashen, and the CBE / Abyssinia split', () => {
    expect(detectProvider('DF79O7F16B')).toBe('telebirr');
    expect(detectProvider('641OBTS2518100WH')).toBe('dashen');
    expect(detectProvider('FT1234567890')).toBe('cbe');
    expect(detectProvider('FT1234567890', { suffix: '1234' })).toBe('cbe');
    expect(detectProvider('FT1234567890', { accountSuffix: '12345678' })).toBe('cbe');
    expect(detectProvider('FT1234567890', { suffix: '12345' })).toBe('abyssinia');
    expect(detectProvider('FT1234567890', { accountSuffix: '12-345' })).toBe('abyssinia');
    expect(detectProvider('https://cs.bankofabyssinia.com/slip/?trx=FT26288W5BJ423667')).toBe(
      'abyssinia',
    );
  });

  it('detects CBE Birr only when a phone number is present', () => {
    expect(detectProvider('CBB1234567', { phoneNumber: '251911000000' })).toBe('cbebirr');
    expect(detectProvider('DJE71RMZ7VT', { phoneNumber: '251918101037' })).toBe('cbebirr');
  });

  it('normalizes a Telebirr SMS to the transaction code', () => {
    expect(normalizeProviderReference('TELEBIRR', 'Your txn DF79O7F16B is done')).toBe('DF79O7F16B');
    expect(normalizeProviderReference('CBE', 'ft123abc')).toBe('FT123ABC');
  });

  it('pulls a Telebirr code on the auto route and leaves other banks unchanged', () => {
    const sms = 'Your transaction number is DF79O7F16B';
    expect(prepareDirectReference(sms, 'auto')).toBe('DF79O7F16B');
    expect(prepareDirectReference(sms, 'cbe')).toBe(sms);
    expect(prepareDirectReference('ft1234567890', 'cbe')).toBe('ft1234567890');
  });
});
