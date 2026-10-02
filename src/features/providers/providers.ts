import { PaymentProviderAdapter } from './provider.types';
import { telebirrProvider } from './telebirr/telebirr.adapter';
import { cbeProvider } from './cbe/cbe.adapter';
import { cbeBirrProvider } from './cbebirr/cbebirr.adapter';
import { dashenProvider } from './dashen/dashen.adapter';
import { boaProvider } from './boa/boa.adapter';
import { awashProvider } from './awash/awash.adapter';
import { mpesaProvider } from './mpesa/mpesa.adapter';
import { extractTelebirrReference } from './telebirr/telebirr.parser';
import { isCbeReference } from './cbe/cbe.reference';
import { isDashenReference } from './dashen/dashen.parser';
import { isBoaReference } from './boa/boa.parser';
import { isAwashReference } from './awash/awash.parser';
import { isCbeBirrReference } from './cbebirr/cbebirr.parser';
import { isMpesaReference } from './mpesa/mpesa.parser';

export { telebirrProvider, cbeProvider, cbeBirrProvider, dashenProvider, boaProvider, awashProvider, mpesaProvider };

const providerMap: Record<string, PaymentProviderAdapter> = {
  CBE: cbeProvider,
  TELEBIRR: telebirrProvider,
  CBE_BIRR: cbeBirrProvider,
  DASHEN: dashenProvider,
  BOA: boaProvider,
  AWASH: awashProvider,
  MPESA: mpesaProvider,
  cbe: cbeProvider,
  telebirr: telebirrProvider,
  cbe_birr: cbeBirrProvider,
  cbebirr: cbeBirrProvider,
  'cbe-birr': cbeBirrProvider,
  dashen: dashenProvider,
  boa: boaProvider,
  abyssinia: boaProvider,
  awash: awashProvider,
  mpesa: mpesaProvider,
};

export function getProvider(code: string): PaymentProviderAdapter {
  const adapter = providerMap[code] || providerMap[code.toLowerCase()] || providerMap[code.toUpperCase()];
  if (!adapter) {
    throw new Error(`Unknown provider: ${code}`);
  }
  return adapter;
}

export function getProviderAdapter(code: string, name = code): PaymentProviderAdapter {
  try {
    return getProvider(code);
  } catch {
    throw new Error(`Unknown provider: ${code} (${name})`);
  }
}

export function listProviders() {
  return [
    cbeProvider,
    telebirrProvider,
    cbeBirrProvider,
    dashenProvider,
    boaProvider,
    awashProvider,
    mpesaProvider,
  ].map((adapter) => ({
    code: adapter.code,
    name: adapter.name,
  }));
}

const isTelebirrRef = (ref: string) => extractTelebirrReference(ref) != null;

export function detectProvider(
  reference: string,
  options: { suffix?: string; accountSuffix?: string; phoneNumber?: string } = {},
): string {
  const suffix = String(options.accountSuffix || options.suffix || '').replace(/\D/g, '');
  const ref = reference.trim();

  if (isAwashReference(ref)) return 'awash';
  if (isDashenReference(ref)) return 'dashen';
  if (isCbeReference(ref)) {
    return suffix.length === 5 ? 'abyssinia' : 'cbe';
  }
  if (isBoaReference(ref) && suffix.length === 5) return 'abyssinia';
  if (options.phoneNumber && isCbeBirrReference(ref)) return 'cbebirr';
  if (isTelebirrRef(ref)) return 'telebirr';
  if (isCbeBirrReference(ref) && options.phoneNumber) return 'cbebirr';
  if (isMpesaReference(ref)) return 'mpesa';

  return 'telebirr';
}
