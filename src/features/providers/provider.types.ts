import { VerificationStatus } from '@prisma/client';

export interface VerificationInput {
  reference: string;
  amount?: number;
  receiver?: string;
  sender?: string;
  transactionDate?: string;
  /** Last 8 digits of CBE account, or last 5 for Bank of Abyssinia */
  accountSuffix?: string;
  suffix?: string;
  /** Payer phone for CBE Birr (251…) */
  phoneNumber?: string;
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
