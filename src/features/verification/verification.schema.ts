import { z } from 'zod';

export const verifySchema = z.object({
  provider: z.string().min(2).max(40),
  reference: z.string().min(3).max(120),
  amount: z.number().positive().optional(),
  receiver: z.string().max(120).optional(),
  sender: z.string().max(120).optional(),
  transactionDate: z.string().datetime().optional(),
  merchantAccount: z.string().max(120).optional(),
  accountSuffix: z.string().max(20).optional(),
  suffix: z.string().max(20).optional(),
  phoneNumber: z.string().max(20).optional(),
});

export const batchVerifySchema = z.object({
  items: z.array(verifySchema).min(1).max(50),
});

export type VerifyInput = z.infer<typeof verifySchema>;
