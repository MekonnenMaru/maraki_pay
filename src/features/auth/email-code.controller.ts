import type { Request, Response } from 'express';
import type { EmailCodePurpose } from '@prisma/client';
import { env } from '../../config/env';
import { isMailEnabled } from '../../shared/mail/mailer';
import { AppError } from '../../shared/utils/errors';
import { logger } from '../../shared/utils/logger';
import { renderForgotPassword, renderResetPassword, renderVerifyEmail, setSessionCookie } from './auth.pages';
import { forgotPasswordSchema, resetPasswordSchema } from './auth.schema';
import {
  finishPasswordReset,
  finishSignUp,
  resendPasswordReset,
  resendSignUp,
  startPasswordReset,
} from './auth.service';
import { findEmailCode } from './email-code.service';

const COOKIES: Record<EmailCodePurpose, string> = { SIGN_UP: 'signup_code', RESET_PASSWORD: 'reset_code' };

function cookieOptions() {
  return { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax' as const };
}

/** Email codes. Ties a code to this browser, so nobody else can use it. */
export function rememberCode(res: Response, purpose: EmailCodePurpose, id: string) {
  res.cookie(COOKIES[purpose], id, { ...cookieOptions(), maxAge: 60 * 60 * 1000 });
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function currentCode(req: Request, purpose: EmailCodePurpose) {
  const id = text(req.cookies?.[COOKIES[purpose]]);
  return id ? findEmailCode(id, purpose) : null;
}

function readError(err: unknown): { status: number; error: string } {
  if (err instanceof AppError) return { status: err.statusCode, error: err.message };
  logger.error(err);
  return { status: 500, error: 'Something went wrong. Try again.' };
}

/** Pages. Asks for the code emailed at sign-up. */
export async function verifyEmailPage(req: Request, res: Response) {
  const row = await currentCode(req, 'SIGN_UP');
  if (!row) return res.redirect('/register');
  return renderVerifyEmail(res, { values: { email: row.email }, sent: req.query.sent === '1' });
}

/** Pages. Creates the account when the code is right, and signs in. */
export async function verifyEmailAction(req: Request, res: Response) {
  const row = await currentCode(req, 'SIGN_UP');
  if (!row) return res.redirect('/register');
  try {
    const result = await finishSignUp(row.id, text(req.body.code));
    res.clearCookie(COOKIES.SIGN_UP, cookieOptions());
    setSessionCookie(res, result.token);
    return res.redirect('/dashboard');
  } catch (err) {
    return renderVerifyEmail(res, { ...readError(err), values: { email: row.email } });
  }
}

/** Pages. Emails a new sign-up code. */
export async function resendSignUpAction(req: Request, res: Response) {
  const row = await currentCode(req, 'SIGN_UP');
  if (!row) return res.redirect('/register');
  try {
    rememberCode(res, 'SIGN_UP', await resendSignUp(row.id));
    return res.redirect('/register/verify?sent=1');
  } catch (err) {
    return renderVerifyEmail(res, { ...readError(err), values: { email: row.email } });
  }
}

/** Pages. Asks for the email of the account. */
export function forgotPasswordPage(_req: Request, res: Response) {
  if (!isMailEnabled()) return res.redirect('/login');
  return renderForgotPassword(res);
}

/** Pages. Emails a reset code. */
export async function forgotPasswordAction(req: Request, res: Response) {
  if (!isMailEnabled()) return res.redirect('/login');
  const values = { email: text(req.body.email) };
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return renderForgotPassword(res, { status: 400, error: 'Enter a valid email address.', values });
  }
  try {
    rememberCode(res, 'RESET_PASSWORD', await startPasswordReset(parsed.data.email));
    return res.redirect('/reset-password');
  } catch (err) {
    return renderForgotPassword(res, { ...readError(err), values });
  }
}

/** Pages. Asks for the reset code and a new password. */
export async function resetPasswordPage(req: Request, res: Response) {
  const row = await currentCode(req, 'RESET_PASSWORD');
  if (!row) return res.redirect('/forgot-password');
  return renderResetPassword(res, { values: { email: row.email }, sent: req.query.sent === '1' });
}

/** Pages. Saves the new password when the code is right, and signs in. */
export async function resetPasswordAction(req: Request, res: Response) {
  const row = await currentCode(req, 'RESET_PASSWORD');
  if (!row) return res.redirect('/forgot-password');
  const values = { email: row.email };
  // Checked first, so a short password doesn't use up the code.
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return renderResetPassword(res, { status: 400, error: parsed.error.errors[0]!.message, values });
  }
  try {
    const result = await finishPasswordReset(row.id, text(req.body.code), parsed.data.password);
    res.clearCookie(COOKIES.RESET_PASSWORD, cookieOptions());
    setSessionCookie(res, result.token);
    return res.redirect(result.user.role === 'ADMIN' ? '/admin' : '/dashboard');
  } catch (err) {
    return renderResetPassword(res, { ...readError(err), values });
  }
}

/** Pages. Emails a new reset code. */
export async function resendResetAction(req: Request, res: Response) {
  const row = await currentCode(req, 'RESET_PASSWORD');
  if (!row) return res.redirect('/forgot-password');
  try {
    rememberCode(res, 'RESET_PASSWORD', await resendPasswordReset(row.id));
    return res.redirect('/reset-password?sent=1');
  } catch (err) {
    return renderResetPassword(res, { ...readError(err), values: { email: row.email } });
  }
}
