/** Providers. How long a receipt request may run. */
export const FETCH_TIMEOUT_MS = 20_000;
/** Providers. User-Agent sent when fetching a receipt. */
export const USER_AGENT = 'MarakiPay/1.0 (+https://verify.feresbet.com)';

/** Providers. Attempts per receipt fetch (network/5xx/429 only). Override with `FETCH_RETRY_ATTEMPTS`. */
export const FETCH_RETRY_ATTEMPTS_DEFAULT = 3;

/** Providers. Base delay before retry. Override with `FETCH_RETRY_BASE_DELAY_MS`. */
export const FETCH_RETRY_BASE_DELAY_MS_DEFAULT = 400;

function fetchRetryAttempts(): number {
  return Math.max(
    1,
    Number.parseInt(process.env.FETCH_RETRY_ATTEMPTS ?? String(FETCH_RETRY_ATTEMPTS_DEFAULT), 10) ||
      FETCH_RETRY_ATTEMPTS_DEFAULT,
  );
}

function fetchRetryBaseDelayMs(): number {
  return Math.max(
    0,
    Number.parseInt(
      process.env.FETCH_RETRY_BASE_DELAY_MS ?? String(FETCH_RETRY_BASE_DELAY_MS_DEFAULT),
      10,
    ) || FETCH_RETRY_BASE_DELAY_MS_DEFAULT,
  );
}

/** Providers. Uppercases a reference and drops spaces and punctuation. */
export function cleanToken(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Providers. Name casing for text read from a receipt. */
export function titleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Providers. Reads an ETB amount out of receipt text. */
export function parseBirrAmount(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.match(/[\d,]+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number.parseFloat(match[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Providers. Text after a label such as `Sender Name:`. */
export function readLabelValue(text: string, label: string): string | null {
  const pattern = new RegExp(
    `${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:?\\s*([^\\n\\r]+)`,
    'i',
  );
  const match = text.match(pattern);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

async function fetchResponse(
  url: string,
  headers: Record<string, string>,
): Promise<Response | 'retry' | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, ...headers },
    });
    if (response.ok) return response;
    if (isRetryableHttpStatus(response.status)) return 'retry';
    return null;
  } catch {
    return 'retry';
  } finally {
    clearTimeout(timer);
  }
}

async function withFetchRetries<T>(
  url: string,
  headers: Record<string, string>,
  readBody: (response: Response) => Promise<T | null>,
): Promise<T | null> {
  const maxAttempts = fetchRetryAttempts();
  const baseDelayMs = fetchRetryBaseDelayMs();

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const outcome = await fetchResponse(url, headers);
    if (outcome === null) return null;
    if (outcome === 'retry') {
      if (attempt < maxAttempts - 1) {
        await sleep(baseDelayMs * (attempt + 1));
      }
      continue;
    }
    try {
      return await readBody(outcome);
    } catch {
      if (attempt < maxAttempts - 1) {
        await sleep(baseDelayMs * (attempt + 1));
        continue;
      }
      return null;
    }
  }
  return null;
}

/** Providers. GET a receipt page as text, or null when the bank does not answer. */
export async function fetchText(url: string, accept = 'text/html,application/xhtml+xml,*/*'): Promise<string | null> {
  return withFetchRetries(url, { Accept: accept }, (response) => response.text());
}

/** Providers. GET a receipt as bytes, used for PDF receipts. */
export async function fetchBuffer(
  url: string,
  accept = 'application/pdf,application/octet-stream,*/*',
): Promise<ArrayBuffer | null> {
  return withFetchRetries(url, { Accept: accept }, (response) => response.arrayBuffer());
}

/** Providers. GET a receipt JSON API, or null on failure. */
export async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T | null> {
  return withFetchRetries(
    url,
    {
      Accept: 'application/json, text/plain, */*',
      ...headers,
    },
    async (response) => (await response.json()) as T,
  );
}
