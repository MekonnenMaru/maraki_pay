import { PaymentProviderAdapter, ProviderMatchHints } from '../provider.types';
import { telebirrProvider } from '../telebirr/telebirr.adapter';
import { cbeProvider } from '../cbe/cbe.adapter';
import { cbeBirrProvider } from '../cbebirr/cbebirr.adapter';
import { dashenProvider } from '../dashen/dashen.adapter';
import { boaProvider } from '../boa/boa.adapter';
import { resolveBoaSuffix } from '../boa/boa.parser';
import { awashProvider } from '../awash/awash.adapter';
import { mpesaProvider } from '../mpesa/mpesa.adapter';
import { hasMpesaLink } from '../mpesa/mpesa.parser';

const adapters = [
  cbeProvider,
  telebirrProvider,
  cbeBirrProvider,
  dashenProvider,
  boaProvider,
  awashProvider,
  mpesaProvider,
] as const;

const providerMap = new Map<string, PaymentProviderAdapter>();
const canonicalByAlias = new Map<string, string>();

for (const adapter of adapters) {
  register(adapter.code, adapter);
  for (const alias of adapter.aliases) {
    register(alias, adapter);
  }
}

function register(key: string, adapter: PaymentProviderAdapter) {
  providerMap.set(key, adapter);
  providerMap.set(key.toLowerCase(), adapter);
  providerMap.set(key.toUpperCase(), adapter);
  canonicalByAlias.set(key.toLowerCase(), adapter.code);
}

/** Registry. Stored code for an alias such as `abyssinia` or `cbe-birr`. */
export function normalizeProviderCode(code: string): string {
  const key = code.trim().toLowerCase();
  const canonical = canonicalByAlias.get(key);
  if (canonical) return canonical;
  return code.trim().toUpperCase().replace(/[\s-]+/g, '_');
}

/** Registry. Adapter for a bank code or alias. Throws if the bank is unknown. */
export function getProvider(code: string): PaymentProviderAdapter {
  const adapter =
    providerMap.get(code) ||
    providerMap.get(code.toLowerCase()) ||
    providerMap.get(code.toUpperCase());
  if (!adapter) {
    throw new Error(`Unknown provider: ${code}`);
  }
  return adapter;
}

/** Registry. Same lookup as `getProvider`, with the bank name in the error. */
export function getProviderAdapter(code: string, name = code): PaymentProviderAdapter {
  try {
    return getProvider(code);
  } catch {
    throw new Error(`Unknown provider: ${code} (${name})`);
  }
}

/** Registry. Code and name of every built-in bank adapter. */
export function listProviders() {
  return adapters.map((adapter) => ({
    code: adapter.code,
    name: adapter.name,
  }));
}

/**
 * Direct-route key for a reference. The CBE / Abyssinia split stays here:
 * an FT number is CBE unless the account suffix is exactly 5 digits.
 */
export function detectProvider(
  reference: string,
  options: ProviderMatchHints = {},
): string {
  const suffix = String(options.accountSuffix || options.suffix || '').replace(/\D/g, '');
  const ref = reference.trim();
  const hints: ProviderMatchHints = { ...options, suffix, accountSuffix: suffix || options.accountSuffix };

  if (hasMpesaLink(ref)) return 'mpesa';
  if (awashProvider.matches(ref, hints)) return 'awash';
  if (dashenProvider.matches(ref, hints)) return 'dashen';
  if (cbeProvider.matches(ref, hints)) {
    return suffix.length === 5 ? 'abyssinia' : 'cbe';
  }
  if (boaProvider.matches(ref, hints) && (suffix.length === 5 || resolveBoaSuffix(ref))) return 'abyssinia';
  if (options.phoneNumber && cbeBirrProvider.matches(ref, hints)) return 'cbebirr';
  if (telebirrProvider.matches(ref, hints)) return 'telebirr';
  if (cbeBirrProvider.matches(ref, hints) && options.phoneNumber) return 'cbebirr';
  if (mpesaProvider.matches(ref, hints)) return 'mpesa';

  return 'telebirr';
}

/** Registry. Reference to store. Telebirr reads an SMS code; other banks are uppercased. */
export function normalizeProviderReference(code: string, reference: string): string {
  const trimmed = String(reference || '').trim();
  try {
    const adapter = getProvider(code);
    if (adapter.normalizeReference) return adapter.normalizeReference(trimmed);
  } catch {
    // Unknown catalog codes keep the previous uppercase path.
  }
  return trimmed.toUpperCase();
}

/** Flat routes pull an embedded reference (Telebirr SMS) before detection. */
export function prepareDirectReference(raw: string, provider?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;

  if (provider && provider !== 'auto') {
    try {
      const extracted = getProvider(provider).extractReference?.(trimmed);
      if (extracted) return extracted;
    } catch {
      return trimmed;
    }
    return trimmed;
  }

  // Keep the link: it is what tells M-Pesa apart from Telebirr.
  if (hasMpesaLink(trimmed)) return trimmed;

  const extracted = telebirrProvider.extractReference?.(trimmed);
  return extracted ?? trimmed;
}
