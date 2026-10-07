/** Providers. How long a receipt request may run. */
export const FETCH_TIMEOUT_MS = 20_000;
/** Providers. User-Agent sent when fetching a receipt. */
export const USER_AGENT = 'MarakiPay/1.0 (+https://verify.feresbet.com)';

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

/** Providers. GET a receipt page as text, or null when the bank does not answer. */
export async function fetchText(url: string, accept = 'text/html,application/xhtml+xml,*/*'): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: accept, 'User-Agent': USER_AGENT },
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Providers. GET a receipt as bytes, used for PDF receipts. */
export async function fetchBuffer(
  url: string,
  accept = 'application/pdf,application/octet-stream,*/*',
): Promise<ArrayBuffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: accept, 'User-Agent': USER_AGENT },
    });
    if (!response.ok) return null;
    return await response.arrayBuffer();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Providers. GET a receipt JSON API, or null on failure. */
export async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': USER_AGENT,
        ...headers,
      },
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
