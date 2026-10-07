import { describe, it, expect, vi } from 'vitest';
import { getProvider, listProviders, detectProvider } from './registry/registry';

describe('providers', () => {
  it('lists all providers', () => {
    const providers = listProviders();
    expect(providers.length).toBeGreaterThanOrEqual(6);
  });

  it('verifies CBE via new JSON API', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const fixture = readFileSync(
      join(process.cwd(), 'tests/fixtures/cbe-json-response.json'),
      'utf8',
    );
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => JSON.parse(fixture),
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = getProvider('cbe');
    const result = await adapter.verify({ reference: 'd1292e42-7400-49de-a2d3' });
    expect(result.verified).toBe(true);
    expect(result.amount).toBe(1250.75);
    expect(result.sender).toBe('John Doe');

    vi.unstubAllGlobals();
  });

  it('requires accountSuffix for legacy CBE FT reference', async () => {
    const adapter = getProvider('cbe');
    const result = await adapter.verify({ reference: 'FT1234567890' });
    expect(result.verified).toBe(false);
    expect(result.raw?.error).toBe('MISSING_ACCOUNT_SUFFIX');
  });

  it('verifies Telebirr 10-char reference against receipt page', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const fixture = readFileSync(
      join(process.cwd(), 'tests/fixtures/telebirr-DI45FUX5QB.html'),
      'utf8',
    );
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = getProvider('telebirr');
    const result = await adapter.verify({ reference: 'DI45FUX5QB' });
    expect(result.verified).toBe(true);
    expect(result.amount).toBe(11);
    expect(result.sender).toBe('Mekonen Maru Asrat');
    expect(result.receiver).toBe('2519****1364');

    vi.unstubAllGlobals();
  });

  it('verifies Dashen reference against receipt page', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const fixture = readFileSync(
      join(process.cwd(), 'tests/fixtures/dashen-641OBTS2518100WH.html'),
      'utf8',
    );
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => fixture,
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = getProvider('dashen');
    const result = await adapter.verify({ reference: '641OBTS2518100WH' });
    expect(result.verified).toBe(true);
    expect(result.amount).toBe(1600);
    expect(result.sender).toBe('Muluneh Wolde Deneke');

    vi.unstubAllGlobals();
  });

  it('returns not found for invalid CBE prefix', async () => {
    const adapter = getProvider('cbe');
    const result = await adapter.verify({ reference: 'INVALID123' });
    expect(result.verified).toBe(false);
    expect(result.status).toBe('NOT_FOUND');
  });

  it('auto-detects telebirr references', () => {
    expect(detectProvider('DF79O7F16B')).toBe('telebirr');
  });

  it('auto-detects cbe references', () => {
    expect(detectProvider('FT1234567890')).toBe('cbe');
    expect(detectProvider('FT1234567890', { suffix: '12345' })).toBe('abyssinia');
  });

  it('auto-detects dashen references', () => {
    expect(detectProvider('641OBTS2518100WH')).toBe('dashen');
  });

  it('throws for unknown provider', () => {
    expect(() => getProvider('unknown')).toThrow('Unknown provider');
  });
});
