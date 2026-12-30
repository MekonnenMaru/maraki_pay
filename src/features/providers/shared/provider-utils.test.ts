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

describe('why a bank gave no receipt', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.FETCH_RETRY_BASE_DELAY_MS;
  });

  const fails = (cause: object, name = 'TypeError') => async () => {
    throw Object.assign(new Error('fetch failed'), { name, cause });
  };
  it.each([
    ['PROVIDER_TIMEOUT', fails({}, 'AbortError')],
    ['PROVIDER_TIMEOUT', fails({ code: 'UND_ERR_CONNECT_TIMEOUT' })],
    ['PROVIDER_UNREACHABLE', fails({ code: 'ENOTFOUND' })],
    ['PROVIDER_UNREACHABLE', fails({ code: 'ECONNRESET' })],
    ['PROVIDER_ACCESS_DENIED', async () => new Response('', { status: 403 })],
    ['PROVIDER_BUSY', async () => new Response('', { status: 429 })],
    ['PROVIDER_ERROR', async () => new Response('', { status: 502 })],
    ['PROVIDER_BAD_RESPONSE', async () => new Response('<html>blocked</html>')],
    ['NOT_FOUND', async () => new Response('', { status: 404 })],
    [null, async () => Response.json({ ok: true })],
  ])('reports %s', async (expected, answer) => {
    process.env.FETCH_RETRY_BASE_DELAY_MS = '0';
    vi.stubGlobal('fetch', vi.fn(answer));
    const { fetchJson, withFetchFailure } = await import('./provider-utils');
    const { result, failure } = await withFetchFailure(() => fetchJson('https://example.test'));
    expect(failure).toBe(expected);
    expect(result).toEqual(expected ? null : { ok: true });
  });
});
