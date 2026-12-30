import { describe, it, expect, vi } from 'vitest';

const { verifyTransaction } = vi.hoisted(() => ({ verifyTransaction: vi.fn() }));
vi.mock('../verification/verification.service', () => ({ verifyTransaction }));

import { toDirectSuccessResponse, toDirectErrorResponse, verifyDirect } from './direct.service';
import { VerificationStatus } from '@prisma/client';

describe('direct routes', () => {
  it('builds flat success response with amount fields', () => {
    const body = toDirectSuccessResponse('telebirr', 'DF79O7F16B', {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: 250,
      currency: 'ETB',
      sender: '0911223344',
      receiver: '251912345678',
      receiverName: 'Mekonnen Maru',
    });

    expect(body.success).toBe(true);
    expect(body.amount).toBe(250);
    expect(body.transactionAmount).toBe(250);
    expect(body.creditedPartyName).toBe('Mekonnen Maru');
    expect(body.creditedPartyAccountNo).toBe('251912345678');
  });

  it('does not invent a receiver name', () => {
    const body = toDirectSuccessResponse('cbe', 'FT25211G11JQ', {
      verified: true,
      status: VerificationStatus.VERIFIED,
      amount: 250,
      currency: 'ETB',
    });
    expect(body.receiverName).toBeNull();
    expect(body.creditedPartyName).toBeNull();
  });

  it.each(['mpesa', 'cbe'] as const)('returns names and accounts in their own fields for %s', async (provider) => {
    const name = provider === 'cbe' ? 'creditedPartyName' : 'receiverName';
    verifyTransaction.mockResolvedValue({
      verified: true,
      reference: 'ULU12ABCDE',
      amount: 100,
      currency: 'ETB',
      sender: 'Abebe Kebede',
      receiver: '251700000000',
      rawResponse: { [name]: 'Sara Alemu', payerAccount: '251711000000' },
    });
    const { status, body } = await verifyDirect('u1', { reference: 'ULU12ABCDE', provider });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      senderName: 'Abebe Kebede',
      senderAccount: '251711000000',
      receiverName: 'Sara Alemu',
      creditedPartyName: 'Sara Alemu',
      receiverAccount: '251700000000',
    });
  });

  it('builds flat error response', () => {
    const body = toDirectErrorResponse('Invalid API key');
    expect(body).toEqual({ success: false, error: 'Invalid API key' });
  });
});
