import { afterEach, describe, expect, it, vi } from 'vitest';

describe('provider fetch retries', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.FETCH_RETRY_ATTEMPTS;
    delete process.env.FETCH_RETRY_BASE_DELAY_MS;
  });

  it('retries after network failure then returns text', async () => {
    process.env.FETCH_RETRY_ATTEMPTS = '3';
    process.env.FETCH_RETRY_BASE_DELAY_MS = '0';

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({
        ok: true,
        text: async () => '<html>ok</html>',
      });
    vi.stubGlobal('fetch', fetchMock);

    const { fetchText } = await import('./provider-utils');
    const html = await fetchText('https://example.test/receipt/ABC');
    expect(html).toBe('<html>ok</html>');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry on 404', async () => {
    process.env.FETCH_RETRY_ATTEMPTS = '3';
    process.env.FETCH_RETRY_BASE_DELAY_MS = '0';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { fetchText } = await import('./provider-utils');
    const html = await fetchText('https://example.test/receipt/missing');
    expect(html).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries on 503 then returns JSON', async () => {
    process.env.FETCH_RETRY_ATTEMPTS = '3';
    process.env.FETCH_RETRY_BASE_DELAY_MS = '0';

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: true }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const { fetchJson } = await import('./provider-utils');
    const data = await fetchJson<{ ok: boolean }>('https://example.test/api');
    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
