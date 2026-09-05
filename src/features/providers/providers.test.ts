import { describe, it, expect, vi } from 'vitest';
import { getProvider, listProviders, detectProvider } from './providers';

describe('providers', () => {
  it('lists all providers', () => {
    const providers = listProviders();
    expect(providers.length).toBeGreaterThanOrEqual(6);
  });

  it('verifies CBE reference with FT prefix', async () => {
    const adapter = getProvider('cbe');
    const result = await adapter.verify({ reference: 'FT1234567890' });
    expect(result.verified).toBe(true);
    expect(result.currency).toBe('ETB');
    expect(result.amount).toBeGreaterThan(0);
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

  it('returns not found for invalid prefix', async () => {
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

  it('throws for unknown provider', () => {
    expect(() => getProvider('unknown')).toThrow('Unknown provider');
  });
});
