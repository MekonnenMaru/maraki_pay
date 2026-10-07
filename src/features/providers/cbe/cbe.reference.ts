const NEW_CBE_URL_REGEX = /^https?:\/\/mbreciept\.cbe\.com\.et\/([A-Za-z0-9-]+)\/?$/i;
const NEW_CBE_TOKEN_REGEX = /^[A-Za-z0-9-]{15,40}$/;
const LEGACY_CBE_REFERENCE_REGEX = /^FT[A-Z0-9]{10}$/i;
const LEGACY_CBE_COMBINED_ID_REGEX = /^(FT[A-Z0-9]{10})(\d{8})$/i;

/** CBE. Token from the newer CBE receipt link. */
export function extractNewCbeToken(input: string): string | null {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(NEW_CBE_URL_REGEX);
  if (urlMatch) return urlMatch[1] ?? null;
  if (!trimmed.toUpperCase().startsWith('FT') && NEW_CBE_TOKEN_REGEX.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/** CBE. FT number and 8-digit suffix already present in an older receipt link. */
export function extractLegacyCbeUrlData(
  input: string,
): { reference: string; suffix: string } | null {
  const trimmed = input.trim();

  try {
    const url = new URL(trimmed);
    if (!/^https?:$/i.test(url.protocol)) return null;
    if (url.hostname.toLowerCase() !== 'apps.cbe.com.et') return null;
    if (url.port && url.port !== '100') return null;

    const combinedId = url.searchParams.get('id')?.trim();
    if (!combinedId) return null;

    const match = combinedId.match(LEGACY_CBE_COMBINED_ID_REGEX);
    if (!match) return null;

    return {
      reference: (match[1] ?? '').toUpperCase(),
      suffix: match[2] ?? '',
    };
  } catch {
    return null;
  }
}

/** CBE. FT number, receipt token, or the id inside a CBE link. */
export function extractCbeReference(input: string): string | null {
  const trimmed = input.trim();
  const legacy = extractLegacyCbeUrlData(trimmed);
  if (legacy) return legacy.reference;

  const urlMatch = trimmed.match(/mbreciept\.cbe\.com\.et\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) {
    const slug = urlMatch[1].toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (slug.startsWith('FT') && slug.length >= 12) return slug.slice(0, 12);
    return slug;
  }

  const token = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (LEGACY_CBE_REFERENCE_REGEX.test(token)) return token;
  return extractNewCbeToken(trimmed);
}

/** CBE. True when the text is an FT number or a CBE receipt link. */
export function isCbeReference(input: string): boolean {
  return extractCbeReference(input) != null || extractNewCbeToken(input) != null;
}

/** CBE. Last 8 account digits, from the receipt link or `accountSuffix`. */
export function resolveCbeSuffix(input: string, accountSuffix?: string): string | null {
  const legacy = extractLegacyCbeUrlData(input);
  if (legacy?.suffix) return legacy.suffix;
  const suffix = String(accountSuffix ?? '').replace(/\D/g, '');
  return suffix.length >= 8 ? suffix.slice(-8) : suffix || null;
}
