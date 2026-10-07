import { Request, Response } from 'express';
import { registerUser, loginUser } from './auth.service';
import { sendSuccess } from '../../shared/utils/apiResponse';

/** Auth API. Creates an account and returns a session token. */
export async function register(req: Request, res: Response) {
  const result = await registerUser(req.body);
  res.cookie('token', result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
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
