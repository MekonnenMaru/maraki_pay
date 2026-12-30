import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Prisma, User, UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { AppError, UnauthorizedError } from '../../shared/utils/errors';
import { getDefaultPlan } from '../catalog/catalog.service';
import { assertRegistrationOpen } from '../platform/platform.service';
import { LoginInput, RegisterInput } from './auth.schema';
import { checkEmailCode, replaceEmailCode, sendEmailCode } from './email-code.service';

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

async function prepareSignUp(input: RegisterInput) {
  await assertRegistrationOpen();
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new UnauthorizedError('Email already registered');
  }
  return { name: input.name, email: input.email, passwordHash: await bcrypt.hash(input.password, 12) };
}

async function createSubscriber(account: { name: string; email: string; passwordHash: string }) {
  const defaultPlan = await getDefaultPlan();
  try {
    const user = await prisma.user.create({
      data: {
        ...account,
        plan: defaultPlan.code,
        monthlyLimit: defaultPlan.monthlyLimit,
        credits: defaultPlan.monthlyLimit,
      },
    });
    return { user: sanitizeUser(user), token: signToken(user) };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new UnauthorizedError('Email already registered');
    }
    throw err;
  }
}

/** Auth. Creates a subscriber without checking the email. Used only when outgoing email is not set up. */
export async function registerUser(input: RegisterInput) {
  return createSubscriber(await prepareSignUp(input));
}

/** Auth. Emails a sign-up code. No account exists until `finishSignUp`. Returns the code's id. */
export async function startSignUp(input: RegisterInput): Promise<string> {
  return sendEmailCode({ purpose: 'SIGN_UP', ...(await prepareSignUp(input)) });
}

/** Auth. Creates the account once the emailed code is right. */
export async function finishSignUp(codeId: string, code: string) {
  await assertRegistrationOpen();
  const { name, email, passwordHash } = await checkEmailCode(codeId, 'SIGN_UP', code);
  return createSubscriber({ name: name!, email, passwordHash: passwordHash! });
}

/** Auth. Emails a new sign-up code. */
export async function resendSignUp(codeId: string): Promise<string> {
  await assertRegistrationOpen();
  return replaceEmailCode(codeId, 'SIGN_UP');
}

async function canReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  return Boolean(user?.isActive);
}

/** Auth. Emails a reset code. Behaves the same when no account uses the email, so it reveals nothing. */
export async function startPasswordReset(email: string): Promise<string> {
  return sendEmailCode({ purpose: 'RESET_PASSWORD', email }, { deliver: () => canReset(email) });
}

/** Auth. Emails a new reset code. */
export async function resendPasswordReset(codeId: string): Promise<string> {
  return replaceEmailCode(codeId, 'RESET_PASSWORD', { deliver: canReset });
}

/** Auth. Saves the new password once the emailed code is right, and signs in. */
export async function finishPasswordReset(codeId: string, code: string, password: string) {
  const { email } = await checkEmailCode(codeId, 'RESET_PASSWORD', code);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user?.isActive) {
    throw new UnauthorizedError('Account is suspended. Contact support.');
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, 12) },
  });
  return { user: sanitizeUser(updated), token: signToken(updated) };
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

/** Auth. Google account details, already checked by `readGoogleProfile`. */
export type GoogleProfile = { sub: string; email: string; name: string };

/** Auth. Signs in with Google, and creates a free-plan account the first time. */
export async function signInWithGoogle(profile: GoogleProfile) {
  const identity = await prisma.authIdentity.findUnique({
    where: { provider_providerUserId: { provider: 'GOOGLE', providerUserId: profile.sub } },
    include: { user: true },
  });
  if (identity) {
    if (!identity.user.isActive) {
      throw new UnauthorizedError('Account is suspended. Contact support.');
    }
    return { user: sanitizeUser(identity.user), token: signToken(identity.user) };
  }

  // Sign-up never proves who owns an email, so a matching address is not enough to link accounts:
  // whoever registered it first would keep password access to the Google user's account.
  const existing = await prisma.user.findUnique({ where: { email: profile.email } });
  if (existing) {
    throw new AppError('This email already has a password. Sign in with your password instead.', 409);
  }

  await assertRegistrationOpen();
  const defaultPlan = await getDefaultPlan();
  const user = await prisma.user.create({
    data: {
      name: profile.name,
      email: profile.email,
      // Nobody knows this password, so the account opens only through Google.
      passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12),
      plan: defaultPlan.code,
      monthlyLimit: defaultPlan.monthlyLimit,
      credits: defaultPlan.monthlyLimit,
      authIdentities: { create: { provider: 'GOOGLE', providerUserId: profile.sub } },
    },
  });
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
