import crypto from 'crypto';
import { Request, Response } from 'express';
import { env } from '../../config/env';
import { AppError } from '../../shared/utils/errors';
import { logger } from '../../shared/utils/logger';
import { getRequestOrigin } from '../../shared/utils/publicUrl';
import { GoogleProfile, signInWithGoogle } from './auth.service';
import { isGoogleEnabled, renderLogin, setSessionCookie } from './auth.pages';

const STATE_COOKIE = 'google_oauth';
const COOKIE_PATH = '/auth/google';

function redirectUri(req: Request): string {
  const base = env.PUBLIC_APP_URL?.replace(/\/$/, '') ?? getRequestOrigin(req);
  return `${base}/auth/google/callback`;
}

/** `abebe.kebede12@gmail.com` → `Abebe Kebede`. Google sends no name without the `profile` scope. */
function nameFromEmail(email: string): string {
  const words = (email.split('@')[0] ?? '').split(/[^\p{L}]+/u).filter(Boolean);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ') || 'User';
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** Google sign-in. Sends the visitor to Google. */
export function googleStart(req: Request, res: Response) {
  if (!isGoogleEnabled()) return res.redirect('/login');

  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  res.cookie(STATE_COOKIE, `${state}.${nonce}`, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: COOKIE_PATH,
    maxAge: 10 * 60 * 1000,
  });
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(req),
    response_type: 'code',
    // No `profile`: Google repeats the scopes in the callback address, and server firewalls
    // (ModSecurity) answer 403 to `userinfo.profile` because `.profile` is a system file name.
    scope: 'openid email',
    state,
    nonce,
    prompt: 'select_account',
  });
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

/**
 * Google sign-in. Reads the ID token from Google's token endpoint. It comes straight from Google
 * over HTTPS, so its claims are checked here without a separate signature check.
 */
export function readGoogleProfile(idToken: string, nonce: string): GoogleProfile {
  const claims = JSON.parse(
    Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8'),
  ) as Record<string, unknown>;
  const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (
    !issuerOk ||
    claims.aud !== env.GOOGLE_CLIENT_ID ||
    typeof claims.exp !== 'number' ||
    claims.exp * 1000 < Date.now() ||
    claims.nonce !== nonce ||
    typeof claims.sub !== 'string' ||
    typeof claims.email !== 'string'
  ) {
    throw new Error('Google ID token did not pass the checks');
  }
  if (claims.email_verified !== true) {
    throw new AppError('Verify your email with Google first, then try again.', 403);
  }
  const name = typeof claims.name === 'string' ? claims.name.trim() : '';
  return {
    sub: claims.sub,
    email: claims.email,
    name: (name || nameFromEmail(claims.email)).slice(0, 120),
  };
}

async function fetchIdToken(code: string, uri: string): Promise<string> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: uri,
      grant_type: 'authorization_code',
    }),
  });
  const body = (await response.json()) as { id_token?: string; error?: string };
  if (!response.ok || !body.id_token) {
    throw new Error(`Google token request failed: ${response.status} ${body.error ?? ''}`);
  }
  return body.id_token;
}

/** Google sign-in. Google sends the visitor back here. */
export async function googleCallback(req: Request, res: Response) {
  if (!isGoogleEnabled()) return res.redirect('/login');

  const [state = '', nonce = ''] = String(req.cookies?.[STATE_COOKIE] ?? '').split('.');
  res.clearCookie(STATE_COOKIE, { path: COOKIE_PATH });

  if (req.query.error) {
    return renderLogin(res, { status: 400, error: 'Google sign-in was cancelled.' });
  }
  const { code, state: returnedState } = req.query;
  if (typeof code !== 'string' || typeof returnedState !== 'string' || !state || !sameText(state, returnedState)) {
    return renderLogin(res, { status: 400, error: 'Google sign-in expired. Please try again.' });
  }

  try {
    const profile = readGoogleProfile(await fetchIdToken(code, redirectUri(req)), nonce);
    const result = await signInWithGoogle(profile);
    setSessionCookie(res, result.token);
    return res.redirect(result.user.role === 'ADMIN' ? '/admin' : '/dashboard');
  } catch (err) {
    if (err instanceof AppError) {
      return renderLogin(res, { status: err.statusCode, error: err.message });
    }
    logger.error({ err }, 'Google sign-in failed');
    return renderLogin(res, {
      status: 502,
      error: 'Google sign-in is not working right now. Try again, or use your email and password.',
    });
  }
}
