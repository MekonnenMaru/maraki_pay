import { z } from 'zod';
import { isDeletedEmail } from '../../shared/utils/deletedEmail';

/** Auth. Name, email, and password for registration. */
export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(120, 'Use a shorter name.'),
  email: z.string().trim().email('Enter a valid email address.').max(191, 'Use a shorter email address.')
    .refine((email) => !isDeletedEmail(email), 'Enter a valid email address.'),
  password: z.string().min(8, 'Use at least 8 characters for your password.'),
});

/** Auth. Email and password for login. */
export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

/** Auth. Email address that forgot its password. */
export const forgotPasswordSchema = registerSchema.pick({ email: true });

/** Auth. New password for a reset. */
export const resetPasswordSchema = registerSchema.pick({ password: true });

/** Auth API. Code that finishes a sign-up. */
export const verifySignUpSchema = z.object({
  verificationId: z.string().uuid(),
  code: z.string().min(1).max(20),
});

/** Auth. Parsed registration body. */
export type RegisterInput = z.infer<typeof registerSchema>;
/** Auth. Parsed login body. */
export type LoginInput = z.infer<typeof loginSchema>;
