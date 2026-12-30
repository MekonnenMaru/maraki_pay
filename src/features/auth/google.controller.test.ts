import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { db, env, platform } = vi.hoisted(() => ({
  env: {
    NODE_ENV: 'test',
    JWT_SECRET: 'x'.repeat(40),
    JWT_EXPIRES_IN: '7d',
    PUBLIC_APP_URL: 'https://pay.example',
    GOOGLE_CLIENT_ID: 'client-id' as string | undefined,
    GOOGLE_CLIENT_SECRET: 'client-secret',
  },
  db: {
    authIdentity: { findUnique: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
  },
  platform: { open: true },
}));
vi.mock('../../config/env', () => ({ env }));
vi.mock('../../config/database', () => ({ prisma: db }));
vi.mock('../catalog/catalog.service', () => ({
  getDefaultPlan: async () => ({ code: 'FREE', monthlyLimit: 100 }),
}));
vi.mock('../platform/platform.service', async () => {
  const { ForbiddenError } = await import('../../shared/utils/errors');
  return {
    getPlatformSettings: async () => ({ registrationEnabled: true }),
    assertRegistrationOpen: async () => {
      if (!platform.open) throw new ForbiddenError('Sign-ups are closed.');
    },
  };
});

import { googleCallback, googleStart } from './google.controller';

const realFetch = globalThis.fetch;
const app = express();
app.use(cookieParser());
app.use((_req, res, next) => {
  res.render = ((_view: string, locals: { error: string }) => res.json({ error: locals.error })) as never;
  next();
});
app.get('/auth/google', googleStart);
app.get('/auth/google/callback', googleCallback);
const server = createServer(app);
let base = '';

const user = { id: 'u1', email: 'abebe@gmail.com', role: 'USER', isActive: true, passwordHash: 'secret' };

async function start() {
  const res = await realFetch(`${base}/auth/google`, { redirect: 'manual' });
  const url = new URL(res.headers.get('location')!);
  return { url, cookie: res.headers.get('set-cookie')!.split(';')[0]! };
}

async function finish(claims: Record<string, unknown> = {}, changes: { state?: string; cookie?: string } = {}) {
  const { url, cookie } = await start();
  const payload = {
    iss: 'https://accounts.google.com',
    aud: 'client-id',
    exp: Date.now() / 1000 + 600,
    nonce: url.searchParams.get('nonce'),
    sub: '123',
    email: 'abebe@gmail.com',
    email_verified: true,
    name: 'Abebe',
    ...claims,
  };
  const idToken = `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ id_token: idToken })));
  const state = changes.state ?? url.searchParams.get('state')!;
  const res = await realFetch(`${base}/auth/google/callback?code=abc&state=${state}`, {
    redirect: 'manual',
    headers: { cookie: changes.cookie ?? cookie },
  });
  const signedIn = (res.headers.get('set-cookie') ?? '').includes('token=ey');
  const error = res.status === 302 ? null : ((await res.json()) as { error: string }).error;
  return { status: res.status, location: res.headers.get('location'), signedIn, error };
}

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  vi.unstubAllGlobals();
  server.close();
});
beforeEach(() => {
  vi.unstubAllGlobals();
  env.GOOGLE_CLIENT_ID = 'client-id';
  platform.open = true;
  db.authIdentity.findUnique.mockReset().mockResolvedValue(null);
  db.user.findUnique.mockReset().mockResolvedValue(null);
  db.user.create.mockReset().mockResolvedValue(user);
});

describe('Google sign-in', () => {
  it('sends the visitor to Google with our callback address', async () => {
    const { url } = await start();
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe('https://pay.example/auth/google/callback');
    expect(url.searchParams.get('scope')).toBe('openid email');
  });

  it('does nothing without keys', async () => {
    env.GOOGLE_CLIENT_ID = undefined;
    const res = await realFetch(`${base}/auth/google`, { redirect: 'manual' });
    expect(res.headers.get('location')).toBe('/login');
  });

  it('creates a free account the first time', async () => {
    expect(await finish()).toMatchObject({ status: 302, location: '/dashboard', signedIn: true });
    expect(db.user.create.mock.calls[0]![0].data).toMatchObject({
      email: 'abebe@gmail.com',
      plan: 'FREE',
      credits: 100,
      authIdentities: { create: { provider: 'GOOGLE', providerUserId: '123' } },
    });
  });

  it.each([
    ['abebe.kebede12@gmail.com', 'Abebe Kebede'],
    ['12345@gmail.com', 'User'],
  ])('names %s as %s when Google sends no name', async (email, name) => {
    await finish({ email, name: undefined });
    expect(db.user.create.mock.calls[0]![0].data.name).toBe(name);
  });

  it('signs in a returning user without creating another account', async () => {
    db.authIdentity.findUnique.mockResolvedValue({ user });
    expect((await finish()).signedIn).toBe(true);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('refuses a suspended user', async () => {
    db.authIdentity.findUnique.mockResolvedValue({ user: { ...user, isActive: false } });
    expect(await finish()).toMatchObject({ status: 401, signedIn: false });
  });

  it('does not take over an account that has a password', async () => {
    db.user.findUnique.mockResolvedValue(user);
    const result = await finish();
    expect(result).toMatchObject({ status: 409, signedIn: false });
    expect(result.error).toContain('Sign in with your password');
  });

  it('respects closed sign-ups', async () => {
    platform.open = false;
    expect(await finish()).toMatchObject({ status: 403, signedIn: false });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it.each([
    ['another app', { aud: 'other' }],
    ['another issuer', { iss: 'https://evil.example' }],
    ['an expired token', { exp: 1 }],
    ['a replayed token', { nonce: 'other' }],
    ['an unverified email', { email_verified: false }],
  ])('rejects %s', async (_name, claims) => {
    const result = await finish(claims);
    expect(result.signedIn).toBe(false);
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it('rejects a callback this browser did not start', async () => {
    expect(await finish({}, { state: 'forged' })).toMatchObject({ status: 400, signedIn: false });
    expect(await finish({}, { cookie: 'a=b' })).toMatchObject({ status: 400, signedIn: false });
  });
});
