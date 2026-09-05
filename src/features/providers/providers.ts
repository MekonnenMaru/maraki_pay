import { VerificationStatus } from '@prisma/client';
import { PaymentProviderAdapter, ProviderResult, VerificationInput } from './provider.types';
import { telebirrProvider } from './telebirr/telebirr.adapter';

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function cleanToken(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function extractCbeCode(reference: string): string {
  const urlMatch = reference.match(/mbreciept\.cbe\.com\.et\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) {
    const slug = cleanToken(urlMatch[1]);
    if (slug.startsWith('FT') && slug.length >= 12) return slug.slice(0, 12);
    return slug;
  }
  return cleanToken(reference);
}

type RefValidator = (reference: string) => boolean;

function createMockAdapter(
  code: string,
  name: string,
  validateRef: RefValidator,
): PaymentProviderAdapter {
  return {
    code,
    name,
    async verify(input: VerificationInput): Promise<ProviderResult> {
      const ref = input.reference.trim();
      const normalized = code === 'CBE' || code === 'BOA' ? extractCbeCode(ref) : cleanToken(ref);

      if (!validateRef(ref) && !validateRef(normalized)) {
        return {
          verified: false,
          status: VerificationStatus.NOT_FOUND,
          currency: 'ETB',
        };
      }

      const seed = hashCode(normalized || ref);
      const amount = input.amount ?? (seed % 50000) / 100 + 100;
      const daysAgo = seed % 30;
      const transactionDate = input.transactionDate
        ? new Date(input.transactionDate)
        : new Date(Date.now() - daysAgo * 86400000);

      const senderPhone = `09${String(seed).slice(0, 8).padStart(8, '1')}`;
      const receiverAccount =
        input.receiver ??
        (code === 'TELEBIRR'
          ? `2519${String(seed).slice(0, 7).padStart(7, '0')}`
          : `${name.replace(/\s/g, '').toUpperCase()}-ACC-${seed % 10000}`);

      return {
        verified: true,
        status: VerificationStatus.VERIFIED,
        amount,
        currency: 'ETB',
        sender: input.sender ?? senderPhone,
        receiver: receiverAccount,
        receiverName: 'Mekonnen Maru',
        transactionDate,
        raw: { provider: name, reference: normalized || ref, mock: true },
      };
    },
  };
}

const isCbeRef: RefValidator = (ref) => {
  if (/mbreciept\.cbe\.com\.et/i.test(ref)) return true;
  const token = extractCbeCode(ref);
  return /^FT[A-Z0-9]{10}$/i.test(token);
};

const isTelebirrRef: RefValidator = (ref) => {
  const token = cleanToken(ref);
  if (!/^[A-Z0-9]{10}$/.test(token)) return false;
  if (token.startsWith('FT')) return false;
  if (/^\d{10}$/.test(token)) return false;
  return /[A-Z]/.test(token) && /\d/.test(token);
};

const isDashenRef: RefValidator = (ref) => /^\d{3}[A-Z0-9]{13}$/i.test(ref.replace(/\s/g, ''));

const isBoaRef: RefValidator = (ref) => {
  const token = extractCbeCode(ref);
  return /^FT[A-Z0-9]{10}$/i.test(token);
};

const isCbeBirrRef: RefValidator = (ref) => /^[A-Z0-9]{10}$/i.test(cleanToken(ref));

const isMpesaRef: RefValidator = (ref) => cleanToken(ref).length >= 8;

export const cbeProvider = createMockAdapter('CBE', 'Commercial Bank of Ethiopia', isCbeRef);
export { telebirrProvider };
export const cbeBirrProvider = createMockAdapter('CBE_BIRR', 'CBE Birr', isCbeBirrRef);
export const dashenProvider = createMockAdapter('DASHEN', 'Dashen Bank', isDashenRef);
export const boaProvider = createMockAdapter('BOA', 'Bank of Abyssinia', isBoaRef);
export const awashProvider = createMockAdapter('AWASH', 'Awash Bank', isMpesaRef);
export const mpesaProvider = createMockAdapter('MPESA', 'M-Pesa', isMpesaRef);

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
    return createMockAdapter(code.toUpperCase(), name, (ref) => cleanToken(ref).length >= 6);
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

export function detectProvider(
  reference: string,
  options: { suffix?: string; accountSuffix?: string; phoneNumber?: string } = {},
): string {
  const suffix = String(options.accountSuffix || options.suffix || '').replace(/\D/g, '');
  const ref = reference.trim();
  const token = cleanToken(ref);

  if (/mbreciept\.cbe\.com\.et/i.test(ref) || /^FT[A-Z0-9]{10}$/i.test(token)) {
    return suffix.length === 5 ? 'abyssinia' : 'cbe';
  }

  if (isDashenRef(ref)) return 'dashen';
  if (options.phoneNumber && isCbeBirrRef(ref)) return 'cbebirr';
  if (isTelebirrRef(ref)) return 'telebirr';
  if (isMpesaRef(ref) && token.length > 10) return 'mpesa';
  if (isTelebirrRef(token)) return 'telebirr';
  if (isCbeBirrRef(token) && options.phoneNumber) return 'cbebirr';

  return 'telebirr';
}
