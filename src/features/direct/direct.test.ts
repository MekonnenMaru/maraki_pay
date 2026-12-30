import { describe, it, expect, vi } from 'vitest';

const { verifyTransaction } = vi.hoisted(() => ({ verifyTransaction: vi.fn() }));
vi.mock('../verification/verification.service', () => ({
  verifyTransaction,
  isBankOutage: (result: { errorCode?: string | null }) => Boolean(result.errorCode?.startsWith('PROVIDER_')),
}));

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

  const failed = { verified: false, reference: 'ULU12ABCDE', riskFlags: [], rawResponse: {}, errorMessage: 'why' };

  it('answers 503 and asks for a manual check when the bank is down', async () => {
    verifyTransaction.mockResolvedValue({ ...failed, errorCode: 'PROVIDER_TIMEOUT' });
    const { status, body } = await verifyDirect('u1', { reference: 'ULU12ABCDE', provider: 'telebirr' });
    expect(status).toBe(503);
    expect(body).toMatchObject({ success: false, verified: false, code: 'PROVIDER_TIMEOUT', needsManualReview: true });
  });

  it.each([
    [{}, 'NOT_FOUND'],
    [{ riskFlags: ['RECEIVER_MISMATCH'] }, 'RECEIVER_MISMATCH'],
    [{ rawResponse: { error: 'TRANSACTION_NOT_COMPLETED' } }, 'TRANSACTION_NOT_COMPLETED'],
  ])('answers 404 with a reason when the bank did answer: %j', async (extra, code) => {
    verifyTransaction.mockResolvedValue({ ...failed, errorCode: 'NOT_FOUND', ...extra });
    const { status, body } = await verifyDirect('u1', { reference: 'ULU12ABCDE', provider: 'mpesa' });
    expect(status).toBe(404);
    expect(body).toMatchObject({ code, needsManualReview: false });
  });

  it('asks for a manual check when our own side fails', async () => {
    verifyTransaction.mockRejectedValue(new Error('database down'));
    const { status, body } = await verifyDirect('u1', { reference: 'ULU12ABCDE', provider: 'mpesa' });
    expect(status).toBe(500);
    expect(body).toMatchObject({ code: 'INTERNAL_ERROR', needsManualReview: true });
  });

  it('builds flat error response', () => {
    const body = toDirectErrorResponse('Invalid API key');
    expect(body).toEqual({ success: false, error: 'Invalid API key' });
  });
});
