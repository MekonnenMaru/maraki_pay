import { AsyncLocalStorage } from 'node:async_hooks';

/** Providers. How long a receipt request may run. */
export const FETCH_TIMEOUT_MS = 20_000;
/** Providers. Limit for all tries of one request together, so callers get an answer before they give up. */
const FETCH_TOTAL_MS = 25_000;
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

/** Providers. Why a bank gave no receipt. `NOT_FOUND` is the bank's own answer; the rest are outages. */
export type FetchFailure =
  | 'NOT_FOUND'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_UNREACHABLE'
  | 'PROVIDER_ACCESS_DENIED'
  | 'PROVIDER_BUSY'
  | 'PROVIDER_ERROR'
  | 'PROVIDER_BAD_RESPONSE';

const failureStore = new AsyncLocalStorage<{ failure: FetchFailure | null }>();

/** Providers. Runs a bank check and also reports why its last request failed, or null when it worked. */
export async function withFetchFailure<T>(run: () => Promise<T>): Promise<{ result: T; failure: FetchFailure | null }> {
  const store: { failure: FetchFailure | null } = { failure: null };
  const result = await failureStore.run(store, run);
  return { result, failure: store.failure };
}

function failureFromStatus(status: number): FetchFailure {
  if (status === 429) return 'PROVIDER_BUSY';
  if (status >= 500) return 'PROVIDER_ERROR';
  if (status === 401 || status === 403 || status === 451) return 'PROVIDER_ACCESS_DENIED';
  if (status === 408) return 'PROVIDER_TIMEOUT';
  return 'NOT_FOUND';
}

function failureFromError(err: unknown): FetchFailure {
  const { name, cause } = err as { name?: string; cause?: { code?: string } };
  const isTimeout = name === 'AbortError' || /TIMEOUT|ETIMEDOUT/.test(cause?.code ?? '');
  return isTimeout ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNREACHABLE';
}

const FINAL_FAILURES: FetchFailure[] = ['NOT_FOUND', 'PROVIDER_ACCESS_DENIED'];

async function fetchOnce<T>(
  url: string,
  headers: Record<string, string>,
  readBody: (response: Response) => Promise<T | null>,
  timeoutMs: number,
): Promise<{ body: T | null; failure: FetchFailure | null }> {
  const controller = new AbortController();
  // Covers the body too: a bank can send headers and then stall.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, ...headers },
    });
    if (!response.ok) return { body: null, failure: failureFromStatus(response.status) };
    try {
      return { body: await readBody(response), failure: null };
    } catch (err) {
      return { body: null, failure: controller.signal.aborted ? 'PROVIDER_TIMEOUT' : err instanceof SyntaxError ? 'PROVIDER_BAD_RESPONSE' : failureFromError(err) };
    }
  } catch (err) {
    return { body: null, failure: failureFromError(err) };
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
  const deadline = Date.now() + FETCH_TOTAL_MS;
  let failure: FetchFailure | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const timeoutMs = Math.min(FETCH_TIMEOUT_MS, deadline - Date.now());
    if (timeoutMs <= 0) break;
    const outcome = await fetchOnce(url, headers, readBody, timeoutMs);
    failure = outcome.failure;
    if (!failure) {
      const store = failureStore.getStore();
      if (store) store.failure = null;
      return outcome.body;
    }
    if (FINAL_FAILURES.includes(failure)) break;
    if (attempt < maxAttempts - 1) await sleep(baseDelayMs * (attempt + 1));
  }

  const store = failureStore.getStore();
  if (store) store.failure = failure;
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
