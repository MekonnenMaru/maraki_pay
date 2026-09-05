import { normalizeProviderCode } from './provider.service';

/** Static logo paths keyed by provider code (matches verify.et assets). */
export const PROVIDER_LOGOS: Record<string, string> = {
  BOA: '/img/providers/boa.svg',
  CBE: '/img/providers/cbe.svg',
  CBE_BIRR: '/img/providers/cbebirr.svg',
  DASHEN: '/img/providers/dashen.svg',
  TELEBIRR: '/img/providers/telebirr.svg',
  AWASH: '/img/providers/awash.svg',
  MPESA: '/img/providers/mpesa.svg',
  SIINQEE: '/img/providers/siinqee.svg',
  KAAFI_EBIRR: '/img/providers/kaafiebirr.svg',
};

export function getProviderLogoUrl(code: string): string | null {
  return PROVIDER_LOGOS[normalizeProviderCode(code)] ?? null;
}

export type ProviderWithLogo = {
  id: string;
  code: string;
  name: string;
  logoUrl: string | null;
};

export function attachProviderLogos<T extends { code: string }>(providers: T[]): Array<T & { logoUrl: string | null }> {
  return providers.map((provider) => ({
    ...provider,
    logoUrl: getProviderLogoUrl(provider.code),
  }));
}
