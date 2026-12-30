import { z } from 'zod';

/** v1 verification. Body for one check: `provider`, `reference`, and the bank’s extra fields. */
export const verifySchema = z.object({
  provider: z.string().min(2).max(40),
  /** Long enough for a whole bank SMS. */
  reference: z.string().min(3).max(1000),
  amount: z.number().positive().optional(),
  receiver: z.string().max(120).optional(),
  sender: z.string().max(120).optional(),
  transactionDate: z.string().datetime().optional(),
  merchantAccount: z.string().max(120).optional(),
  accountSuffix: z.string().max(20).optional(),
  suffix: z.string().max(20).optional(),
  phoneNumber: z.string().max(20).optional(),
});

/** v1 verification. Up to 50 checks in one call. */
export const batchVerifySchema = z.object({
  items: z.array(verifySchema).min(1).max(50),
});

/** v1 verification. Parsed body of one check. */
export type VerifyInput = z.infer<typeof verifySchema>;
