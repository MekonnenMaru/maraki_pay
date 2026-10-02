export const FETCH_TIMEOUT_MS = 20_000;
export const USER_AGENT = 'MarakiPay/1.0 (+https://verify.feresbet.com)';

export function cleanToken(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function titleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

export function parseBirrAmount(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.match(/[\d,]+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number.parseFloat(match[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function readLabelValue(text: string, label: string): string | null {
  const pattern = new RegExp(
    `${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:?\\s*([^\\n\\r]+)`,
    'i',
  );
  const match = text.match(pattern);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || null;
}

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
