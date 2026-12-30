import { describe, it, expect } from 'vitest';
import { toDirectSuccessResponse, toDirectErrorResponse } from './direct.service';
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

  it('builds flat error response', () => {
    const body = toDirectErrorResponse('Invalid API key');
    expect(body).toEqual({ success: false, error: 'Invalid API key' });
  });
});
