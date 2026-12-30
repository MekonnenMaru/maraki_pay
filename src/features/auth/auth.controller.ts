import { Request, Response } from 'express';
import { finishSignUp, registerUser, loginUser, startSignUp } from './auth.service';
import { setSessionCookie } from './auth.pages';
import { isMailEnabled } from '../../shared/mail/mailer';
import { sendSuccess } from '../../shared/utils/apiResponse';

/** Auth API. Emails a sign-up code, or creates the account at once when outgoing email is not set up. */
export async function register(req: Request, res: Response) {
  if (isMailEnabled()) {
    return sendSuccess(res, { verificationId: await startSignUp(req.body), email: req.body.email }, 202);
  }
  const result = await registerUser(req.body);
  res.cookie('token', result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return sendSuccess(res, result, 201);
}

/** Auth API. Creates the account once the emailed code is right, and returns a session token. */
export async function verifySignUp(req: Request, res: Response) {
  const result = await finishSignUp(req.body.verificationId, req.body.code);
  setSessionCookie(res, result.token);
  return sendSuccess(res, result, 201);
}

/** Auth API. Checks email and password and returns a session token. */
export async function login(req: Request, res: Response) {
  const result = await loginUser(req.body);
  res.cookie('token', result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return sendSuccess(res, result);
}

/** Auth API. Clears the session cookie. */
export function logout(_req: Request, res: Response) {
  res.clearCookie('token');
  return sendSuccess(res, { message: 'Logged out' });
}

/** Auth API. The signed-in user. */
export function me(req: Request, res: Response) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: { message: 'Not authenticated' } });
  }
  const { passwordHash: _, ...user } = req.user;
  return sendSuccess(res, user);
}
