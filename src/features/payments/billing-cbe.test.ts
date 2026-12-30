import { beforeEach, describe, expect, it, vi } from 'vitest';

const { verify, resolveFt } = vi.hoisted(() => ({ verify: vi.fn(), resolveFt: vi.fn() }));

vi.mock('../../config/database', () => ({ prisma: {} }));
vi.mock('../providers/provider.service', () => ({
  getActiveProviderByCode: async (code: string) => ({ id: 'p1', code, name: code }),
}));
vi.mock('../providers/registry/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../providers/registry/registry')>()),
  getProviderAdapter: () => ({ verify }),
}));
vi.mock('../providers/cbe/cbe.adapter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../providers/cbe/cbe.adapter')>()),
  resolveCbeFtNumber: resolveFt,
}));

import {
  billingReceiverHints,
  maskedAccountMatches,
  resolveBillingReference,
  verifyPaymentForBilling,
} from './billing-verify.service';

const account = '1000512341157';
const link = 'https://mbreciept.cbe.com.et/v2-hfHCxNHXqWzsordyc9H0';

function check(receiver: string, source: string, amount = 50) {
  verify.mockResolvedValue({ verified: true, status: 'VERIFIED', amount, receiver, currency: 'ETB', raw: { source } });
  return verifyPaymentForBilling({
    providerCode: 'CBE',
    reference: 'FT26364F1GTC',
    amountEtb: 50,
    receiverAccount: account,
    accountSuffix: billingReceiverHints(account).accountSuffix,
  });
}

describe('CBE checkout', () => {
  beforeEach(() => vi.clearAllMocks());

  it('approves a masked receiver when the receipt opened with our account digits', async () => {
    expect((await check('1****1157', 'cbe_legacy_pdf')).verified).toBe(true);
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ accountSuffix: '12341157' }));
  });

  it('rejects another receiver, a wrong amount, and a masked receiver from the link API', async () => {
    expect((await check('1****9999', 'cbe_legacy_pdf')).riskFlags).toEqual(['RECEIVER_MISMATCH']);
    expect((await check('1****1157', 'cbe_legacy_pdf', 49)).riskFlags).toEqual(['AMOUNT_MISMATCH']);
    expect((await check('1****1157', 'cbe_json_api')).riskFlags).toEqual(['RECEIVER_MISMATCH']);
  });

  it('compares only well-formed masked accounts', () => {
    expect(maskedAccountMatches(account, '1****1157')).toBe(true);
    expect(maskedAccountMatches(account, '2****1157')).toBe(false);
    expect(maskedAccountMatches(account, '****')).toBe(false);
    expect(maskedAccountMatches(account, null)).toBe(false);
  });

  it('stores a link under its FT number, and keeps the link when CBE does not confirm it', async () => {
    resolveFt.mockResolvedValueOnce('FT26364F1GTC').mockResolvedValueOnce(null);
    expect(await resolveBillingReference('CBE', link)).toBe('FT26364F1GTC');
    expect(await resolveBillingReference('CBE', link)).toBe('v2-hfHCxNHXqWzsordyc9H0');
    expect(await resolveBillingReference('CBE', 'ft26364f1gtc')).toBe('FT26364F1GTC');
    expect(resolveFt).toHaveBeenCalledTimes(2);
  });
});
