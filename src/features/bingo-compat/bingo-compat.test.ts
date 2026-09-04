import { describe, it, expect } from 'vitest';
import { toBingoSuccessResponse, toBingoErrorResponse } from './bingo-compat.service';
import { VerificationStatus } from '@prisma/client';

describe('bingo-compat', () => {
  it('builds flat success response with amount fields', () => {
    const body = toBingoSuccessResponse('telebirr', 'DF79O7F16B', {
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

  it('builds flat error response', () => {
    const body = toBingoErrorResponse('Invalid API key');
    expect(body).toEqual({ success: false, error: 'Invalid API key' });
  });
});
