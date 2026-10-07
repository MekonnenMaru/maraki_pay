import { VerificationStatus } from '@prisma/client';

/** Providers. Fields passed into a bank adapter. */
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

/** Providers. Receipt result before quota, risk, and the HTTP shape. */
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

/** Providers. Extra fields used only to decide which bank a reference belongs to. */
export type ProviderMatchHints = {
  suffix?: string;
  accountSuffix?: string;
  phoneNumber?: string;
};

/** Providers. One bank: how to recognize a reference and how to verify it. */
export interface PaymentProviderAdapter {
  /** Bank code stored in the database, such as `CBE` or `TELEBIRR`. */
  readonly code: string;
  /** Name shown in the dashboard. */
  readonly name: string;
  /** Alternate codes callers may send, including the direct-route key. */
  readonly aliases: readonly string[];
  /** Whether this reference belongs to this bank. */
  matches(reference: string, hints?: ProviderMatchHints): boolean;
  /** Pull a reference out of surrounding text, such as an SMS. */
  extractReference?(reference: string): string | null;
  /** Reference stored for this bank. Telebirr reads the SMS code. */
  normalizeReference?(reference: string): string;
  /** Fetch the receipt and return whether the payment was found. */
  verify(input: VerificationInput): Promise<ProviderResult>;
}
