import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { UnauthorizedError } from '../../shared/utils/errors';
import { getDefaultPlan } from '../catalog/catalog.service';
import { assertRegistrationOpen } from '../platform/platform.service';
import { LoginInput, RegisterInput } from './auth.schema';

/** Auth. Claims stored in the session token. */
export interface AuthTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

function signToken(user: User): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
  };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
}

/** Auth. Creates a subscriber on the free plan. */
export async function registerUser(input: RegisterInput) {
  await assertRegistrationOpen();

  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new UnauthorizedError('Email already registered');
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const defaultPlan = await getDefaultPlan();
  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      plan: defaultPlan.code,
      monthlyLimit: defaultPlan.monthlyLimit,
      credits: defaultPlan.monthlyLimit,
    },
  });

  return { user: sanitizeUser(user), token: signToken(user) };
}

/** Auth. Checks the password and signs a session token. */
export async function loginUser(input: LoginInput) {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new UnauthorizedError('Invalid email or password');
  }
  if (!user.isActive) {
    throw new UnauthorizedError('Account is suspended. Contact support.');
  }

  return { user: sanitizeUser(user), token: signToken(user) };
}

/** Auth. Reads a session token, or throws when it is missing or expired. */
export function verifyToken(token: string): AuthTokenPayload {
  try {
    return jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }
}

/** Auth. User fields safe to send to the browser. Password hash is removed. */
export function sanitizeUser(user: User) {
  const { passwordHash: _, ...safe } = user;
  return safe;
}
