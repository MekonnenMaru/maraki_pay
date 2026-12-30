import { Response } from 'express';
import { env } from '../../config/env';
import { attachProviderLogos } from '../providers/provider-logos';
import { listProviders } from '../providers/registry/registry';
import { getPlatformSettings } from '../platform/platform.service';

type FormState = { status?: number; error?: string | null; values?: { name?: string; email?: string } };

/** Google sign-in. True when both keys are set. */
export function isGoogleEnabled(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/** Auth pages. Stores the session for 7 days. */
export function setSessionCookie(res: Response, token: string) {
  res.cookie('token', token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function sharedLocals(form: FormState) {
  return {
    error: form.error ?? null,
    values: { name: form.values?.name ?? '', email: form.values?.email ?? '' },
    banks: attachProviderLogos(listProviders()),
    googleEnabled: isGoogleEnabled(),
  };
}

/** Auth pages. Sign-in form. */
export function renderLogin(res: Response, form: FormState = {}) {
  res.status(form.status ?? 200).render('pages/login', { title: 'Sign in', ...sharedLocals(form) });
}

/** Auth pages. Create-account form, or the closed message when sign-ups are off. */
export async function renderRegister(res: Response, form: FormState = {}) {
  const platform = await getPlatformSettings();
  res.status(form.status ?? 200).render('pages/register', {
    title: 'Create account',
    ...sharedLocals(form),
    registrationEnabled: platform.registrationEnabled,
    registrationMessage: platform.registrationDisabledMessage,
  });
}
