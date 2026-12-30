import { Prisma } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; userId: string; reference: string; createdAt: Date } & Record<string, unknown>;

const { verify, rows, user, charge } = vi.hoisted(() => ({
  verify: vi.fn(),
  rows: [] as Row[],
  user: { isActive: true, credits: 5, monthlyLimit: 100 },
  charge: vi.fn(),
}));

vi.mock('../../config/database', () => ({
  prisma: {
    user: { findUnique: async () => user },
    verification: {
      count: async () => 0,
      findUnique: async ({ where }: { where: { providerId_reference: { reference: string } } }) =>
        rows.find((row) => row.reference === where.providerId_reference.reference) ?? null,
    },
    $transaction: (run: (tx: unknown) => unknown) =>
      run({
        verification: {
          create: async ({ data }: { data: Row }) => {
            if (rows.some((row) => row.reference === data.reference)) {
              throw new Prisma.PrismaClientKnownRequestError('taken', { code: 'P2002', clientVersion: 'test' });
            }
            const row = { ...data, id: `v${rows.length + 1}`, createdAt: new Date() };
            rows.push(row);
            return row;
          },
          update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
            Object.assign(rows.find((row) => row.id === where.id)!, data),
        },
        verificationAttempt: { create: async () => ({}) },
      }),
  },
}));
vi.mock('../credits/credit.service', () => ({
  applyCreditChange: charge,
  getPurchasedTopUpThisMonth: async () => 0,
}));
vi.mock('../subscription/subscription.service', () => ({ ensureActiveSubscription: async () => {} }));
vi.mock('../usage/usage.service', () => ({ recordApiUsage: async () => {} }));
vi.mock('../providers/provider.service', () => ({
  getActiveProviderByCode: async (code: string) => ({ id: 'p1', code, name: code }),
}));
vi.mock('../providers/registry/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../providers/registry/registry')>()),
  getProviderAdapter: () => ({ verify }),
}));

import { verifyTransaction } from './verification.service';
import { verifySchema } from './verification.schema';

const link = 'https://apps.cbe.com.et:100/?id=FT26364F1GTC12345678';
const sms = `Dear Customer, ${'you have transferred ETB 50.00 '.repeat(5)}${link} Thanks for Banking with CBE.`;

beforeEach(() => {
  rows.length = 0;
  user.credits = 5;
  charge.mockReset();
});

describe('verifyTransaction reference handling', () => {
  beforeEach(() => {
    verify.mockReset().mockResolvedValue({ verified: false, status: 'NOT_FOUND', currency: 'ETB' });
  });

  it.each([link, sms])('keeps the account digits from a CBE link: %s', async (reference) => {
    const input = verifySchema.parse({ provider: 'CBE', reference });
    await verifyTransaction('u1', input);
    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({ reference: 'FT26364F1GTC', accountSuffix: '12345678' }),
    );
  });

  it('keeps the suffix sent with a CBE FT number', async () => {
    const input = { provider: 'CBE', reference: 'FT26364F1GTC', accountSuffix: '87654321' };
    await verifyTransaction('u1', input);
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ accountSuffix: '87654321' }));
  });

  it('rejects long text with no reference in it', async () => {
    await expect(
      verifyTransaction('u1', { provider: 'CBE', reference: 'hello there '.repeat(20) }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(verify).not.toHaveBeenCalled();
  });
});

describe('one CBE payment sent as a link and as an FT number', () => {
  const token = 'v2-hfHCxNHXqWzsordyc9H0';
  const byLink = { provider: 'CBE', reference: `https://mbreciept.cbe.com.et/${token}` };
  const byFt = { provider: 'CBE', reference: 'FT26364F1GTC', accountSuffix: '12345678' };

  beforeEach(() => {
    verify.mockReset().mockResolvedValue({
      verified: true,
      status: 'VERIFIED',
      amount: 50,
      currency: 'ETB',
      raw: { reference: 'FT26364F1GTC' },
    });
  });

  it.each([
    ['link then FT', byLink, byFt],
    ['FT then link', byFt, byLink],
    ['link twice', byLink, byLink],
  ])('%s: one row, one charge, and a warning', async (_name, first, second) => {
    const a = await verifyTransaction('u1', first);
    const b = await verifyTransaction('u2', second);
    expect(a.previouslyVerified).toBeUndefined();
    expect(a.reference).toBe('FT26364F1GTC');
    expect(b.previouslyVerified).toBe(true);
    expect(b.verifiedByAnotherAccount).toBe(true);
    expect(rows).toHaveLength(1);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('moves a row saved earlier under the link to the FT number', async () => {
    rows.push({ id: 'old', userId: 'u1', reference: token, createdAt: new Date() });
    const result = await verifyTransaction('u1', byLink);
    expect(result.previouslyVerified).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.reference).toBe('FT26364F1GTC');
  });

  it('still blocks a new link when credits run out', async () => {
    user.credits = 0;
    await expect(verifyTransaction('u1', byLink)).rejects.toMatchObject({ statusCode: 403 });
    expect(rows).toHaveLength(0);
  });
});

describe('a check that did not reach the bank', () => {
  it('is not charged or logged when the account digits are missing', async () => {
    verify.mockReset().mockResolvedValue({
      verified: false,
      status: 'FAILED',
      currency: 'ETB',
      raw: { error: 'MISSING_ACCOUNT_SUFFIX', message: 'CBE needs the last 8 digits' },
    });
    const result = await verifyTransaction('u1', { provider: 'CBE', reference: 'FT26364F1GTC' });
    expect(result).toMatchObject({
      verified: false,
      errorCode: 'MISSING_ACCOUNT_SUFFIX',
      errorMessage: 'CBE needs the last 8 digits',
    });
    expect(rows).toHaveLength(0);
    expect(charge).not.toHaveBeenCalled();
  });
});

describe('checking a confirmed payment again', () => {
  const input = { provider: 'CBE', reference: 'FT26364F1GTC', accountSuffix: '12345678' };
  const paid = { verified: true, status: 'VERIFIED', amount: 50, currency: 'ETB', raw: {} };

  it('keeps the confirmed record when the new check fails', async () => {
    verify.mockReset().mockResolvedValueOnce(paid);
    await verifyTransaction('u1', input, { apiKeyId: 'key1' });
    verify.mockResolvedValueOnce({ verified: false, status: 'FAILED', currency: 'ETB' });
    const again = await verifyTransaction('u2', { ...input, accountSuffix: '00000000' });
    expect(again.verified).toBe(false);
    expect(again.amount).toBeNull();
    expect(rows[0]).toMatchObject({ status: 'VERIFIED', amount: 50 });
  });

  it("does not put another account's API key on the record", async () => {
    verify.mockReset().mockResolvedValue(paid);
    await verifyTransaction('u1', input, { apiKeyId: 'key1' });
    await verifyTransaction('u2', input, { apiKeyId: 'key2' });
    expect(rows[0]).toMatchObject({ userId: 'u1', apiKeyId: 'key1' });
  });
});

describe('a full account number instead of the last digits', () => {
  it.each([
    ['CBE', '1000059984592', '59984592'],
    ['CBE', '1000 0599 84592', '59984592'],
    ['BOA', '123456789', '56789'],
  ])('%s cuts %s to %s', async (provider, accountSuffix, expected) => {
    verify.mockReset().mockResolvedValue({ verified: false, status: 'FAILED', currency: 'ETB' });
    const input = verifySchema.parse({ provider, reference: 'FT26364D14SZ', accountSuffix });
    await verifyTransaction('u1', input);
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ accountSuffix: expected }));
  });
});

describe('the same new payment sent several times at once', () => {
  it('saves and charges once, and marks the others as repeats', async () => {
    verify.mockReset().mockResolvedValue({ verified: true, status: 'VERIFIED', amount: 50, currency: 'ETB', raw: {} });
    const input = { provider: 'MPESA', reference: 'ULU12ABCDE' };
    const results = await Promise.all([1, 2, 3].map(() => verifyTransaction('u1', input)));
    expect(results.every((r) => r.verified)).toBe(true);
    expect(results.filter((r) => r.previouslyVerified)).toHaveLength(2);
    expect(rows).toHaveLength(1);
    expect(charge).toHaveBeenCalledTimes(1);
  });
});

describe('when the bank gives no answer', () => {
  const input = { provider: 'MPESA', reference: 'ULU12ABCDE' };
  const noReceipt = { verified: false, status: 'FAILED', currency: 'ETB', raw: { error: 'RECEIPT_FETCH_FAILED' } };
  const answer = (status: number) => async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status }));
    const { fetchText } = await import('../providers/shared/provider-utils');
    await fetchText('https://example.test');
    return noReceipt;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('does not charge or save a new payment', async () => {
    verify.mockReset().mockImplementation(answer(403));
    const result = await verifyTransaction('u1', input);
    expect(result).toMatchObject({ verified: false, errorCode: 'PROVIDER_ACCESS_DENIED' });
    expect(result.errorMessage).toContain('refused our request');
    expect(rows).toHaveLength(0);
    expect(charge).not.toHaveBeenCalled();
  });

  it('charges and saves when the bank says the payment does not exist', async () => {
    verify.mockReset().mockImplementation(answer(400));
    expect(await verifyTransaction('u1', input)).toMatchObject({ status: 'NOT_FOUND', errorCode: 'NOT_FOUND' });
    expect(rows).toHaveLength(1);
    expect(charge).toHaveBeenCalledTimes(1);
  });

  it('keeps a confirmed payment and still reports the outage', async () => {
    verify.mockReset().mockResolvedValueOnce({ verified: true, status: 'VERIFIED', amount: 50, currency: 'ETB', raw: {} });
    await verifyTransaction('u1', input);
    verify.mockImplementation(answer(403));
    const again = await verifyTransaction('u1', input);
    expect(again).toMatchObject({ verified: false, errorCode: 'PROVIDER_ACCESS_DENIED', previouslyVerified: true });
    expect(rows[0]).toMatchObject({ status: 'VERIFIED', amount: 50 });
  });
});
