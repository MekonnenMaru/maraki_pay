import { normalizeProviderCode } from './provider.service';

/** Static logo paths keyed by provider code . Use a new file name when a logo changes: browsers cache these for 7 days. */
export const PROVIDER_LOGOS: Record<string, string> = {
  BOA: '/img/providers/boa.svg',
  CBE: '/img/providers/cbe.svg',
  CBE_BIRR: '/img/providers/cbebirr.svg',
  DASHEN: '/img/providers/dashen.svg',
  TELEBIRR: '/img/providers/telebirr-mark.svg',
  AWASH: '/img/providers/awash-bank.svg',
  MPESA: '/img/providers/mpesa-safaricom.webp',
  SIINQEE: '/img/providers/siinqee.svg',
  KAAFI_EBIRR: '/img/providers/kaafiebirr.svg',
};

/** Providers. Logo path for one bank, or null. */
export function getProviderLogoUrl(code: string): string | null {
  return PROVIDER_LOGOS[normalizeProviderCode(code)] ?? null;
}

/** Providers. Bank row plus its logo path. */
export type ProviderWithLogo = {
  id: string;
  code: string;
  name: string;
  logoUrl: string | null;
};

/** Providers. Adds `logoUrl` onto each bank row. */
export function attachProviderLogos<T extends { code: string }>(providers: T[]): Array<T & { logoUrl: string | null }> {
  return providers.map((provider) => ({
    ...provider,
    logoUrl: getProviderLogoUrl(provider.code),
  }));
}
