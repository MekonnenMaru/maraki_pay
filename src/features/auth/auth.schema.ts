import { z } from 'zod';

/** Auth. Name, email, and password for registration. */
export const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
});

/** Auth. Email and password for login. */
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

/** Auth. Parsed registration body. */
export type RegisterInput = z.infer<typeof registerSchema>;
/** Auth. Parsed login body. */
export type LoginInput = z.infer<typeof loginSchema>;
