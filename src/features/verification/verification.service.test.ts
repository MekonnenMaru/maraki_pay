import { beforeEach, describe, expect, it, vi } from 'vitest';

const { verify, stopBeforeSave } = vi.hoisted(() => ({
  verify: vi.fn(),
  stopBeforeSave: vi.fn().mockRejectedValue(new Error('stop before save')),
}));

vi.mock('../../config/database', () => ({
  prisma: {
    verification: { findUnique: vi.fn().mockResolvedValue({ id: 'v1', userId: 'u1' }) },
    $transaction: stopBeforeSave,
  },
}));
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

describe('verifyTransaction reference handling', () => {
  beforeEach(() => {
    verify.mockReset().mockResolvedValue({ verified: false, status: 'NOT_FOUND', currency: 'ETB' });
  });

  it.each([link, sms])('keeps the account digits from a CBE link: %s', async (reference) => {
    const input = verifySchema.parse({ provider: 'CBE', reference });
    await expect(verifyTransaction('u1', input)).rejects.toThrow('stop before save');
    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({ reference: 'FT26364F1GTC', accountSuffix: '12345678' }),
    );
  });

  it('keeps the suffix sent with a CBE FT number', async () => {
    const input = { provider: 'CBE', reference: 'FT26364F1GTC', accountSuffix: '87654321' };
    await expect(verifyTransaction('u1', input)).rejects.toThrow('stop before save');
    expect(verify).toHaveBeenCalledWith(expect.objectContaining({ accountSuffix: '87654321' }));
  });

  it('rejects long text with no reference in it', async () => {
    await expect(
      verifyTransaction('u1', { provider: 'CBE', reference: 'hello there '.repeat(20) }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(verify).not.toHaveBeenCalled();
  });
});
