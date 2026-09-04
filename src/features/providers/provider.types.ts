import { VerificationStatus } from '@prisma/client';

export interface VerificationInput {
  reference: string;
  amount?: number;
  receiver?: string;
  sender?: string;
  transactionDate?: string;
}

export interface ProviderResult {
  verified: boolean;
  status: VerificationStatus;
  amount?: number;
  currency: string;
  sender?: string;
  receiver?: string;
  receiverName?: string;
  transactionDate?: Date;
  raw?: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly code: string;
  readonly name: string;
  verify(input: VerificationInput): Promise<ProviderResult>;
}
