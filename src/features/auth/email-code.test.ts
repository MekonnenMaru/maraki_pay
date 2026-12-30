import 'express-async-errors';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const { db, env, mail, codes, users } = vi.hoisted(() => {
  const codes: Row[] = [];
  const users: Row[] = [];
  const matches = (row: Row, where: Row) =>
    Object.entries(where).every(([key, want]) => {
      if (want?.lt !== undefined) return row[key] < want.lt;
      if (want?.gt !== undefined) return row[key] > want.gt;
      return row[key] === want;
    });
  return {
    codes,
    users,
    mail: { on: true, send: vi.fn() },
    env: { NODE_ENV: 'test', JWT_SECRET: 'x'.repeat(40), JWT_EXPIRES_IN: '7d' },
    db: {
      emailCode: {
        create: async ({ data }: Row) => void codes.push({ attempts: 0, createdAt: new Date(), ...data }),
        findUnique: async ({ where }: Row) => ({ ...codes.find((r) => r.id === where.id) }).id
          ? { ...codes.find((r) => r.id === where.id) }
          : null,
        findMany: async ({ where }: Row) => codes.filter((r) => matches(r, where)).reverse(),
        deleteMany: async ({ where }: Row) => {
          const gone = codes.filter((r) => matches(r, where));
          gone.forEach((r) => codes.splice(codes.indexOf(r), 1));
          return { count: gone.length };
        },
        updateMany: async ({ where, data }: Row) => {
          const hit = codes.filter((r) => matches(r, where));
          hit.forEach((r) => {
            const { attempts, ...rest } = data;
            if (attempts) r.attempts += attempts.increment;
            Object.assign(r, rest);
          });
          return { count: hit.length };
        },
      },
      user: {
        findUnique: async ({ where }: Row) => users.find((u) => matches(u, where)) ?? null,
        create: async ({ data }: Row) => {
          const user = { id: `u${users.length + 1}`, role: 'USER', isActive: true, ...data };
          users.push(user);
          return user;
        },
        update: async ({ where, data }: Row) => Object.assign(users.find((u) => u.id === where.id)!, data),
      },
    },
  };
});
vi.mock('../../config/env', () => ({ env }));
vi.mock('../../config/database', () => ({ prisma: db }));
vi.mock('../../shared/mail/mailer', () => ({ isMailEnabled: () => mail.on, sendMail: mail.send }));
vi.mock('../catalog/catalog.service', () => ({ getDefaultPlan: async () => ({ code: 'FREE', monthlyLimit: 100 }) }));
vi.mock('../platform/platform.service', () => ({
  getPlatformSettings: async () => ({ registrationEnabled: true }),
  assertRegistrationOpen: async () => undefined,
}));

import { errorHandler } from '../../shared/middleware/error.middleware';
import { loginLimiters } from './auth.limits';
import authRoutes from './auth.routes';
import * as pages from './email-code.controller';
import { startSignUp } from './auth.service';

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.resolve('views'));
app.locals.cspNonce = 'test';
app.use(express.json(), express.urlencoded({ extended: true }), cookieParser());
app.get('/register/verify', pages.verifyEmailPage);
app.post('/register/verify', pages.verifyEmailAction);
app.post('/register/resend', pages.resendSignUpAction);
app.get('/forgot-password', pages.forgotPasswordPage);
app.post('/forgot-password', pages.forgotPasswordAction);
app.get('/reset-password', pages.resetPasswordPage);
app.post('/reset-password', pages.resetPasswordAction);
app.post('/login', loginLimiters, (req: express.Request, res: express.Response) =>
  res.sendStatus(req.body.password === 'right' ? 200 : 401),
);
app.use('/api/v1/auth', authRoutes);
app.use(errorHandler);
const server = createServer(app);
let base = '';

const person = { name: 'Abebe Kebede', email: 'abebe@example.com', password: 'long-enough' };
const lastCode = () => /^\d{6}/.exec(mail.send.mock.lastCall![0].subject)![0];
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
const post = (url: string, body: Row, cookie = '') =>
  fetch(base + url, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
/** Makes earlier codes old enough to ask for another. */
const passMinute = () => codes.forEach((r) => (r.createdAt = new Date(Date.now() - 61_000)));

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  codes.length = 0;
  users.length = 0;
  mail.on = true;
  mail.send.mockReset().mockResolvedValue(undefined);
});

describe('sign-up code', () => {
  it('creates the account only after the right code', async () => {
    const cookie = `signup_code=${await startSignUp(person)}`;
    expect(users).toHaveLength(0);
    expect(mail.send.mock.lastCall![0].to).toBe(person.email);
    expect(JSON.stringify(codes)).not.toContain(lastCode());

    const page = await fetch(`${base}/register/verify`, { headers: { cookie } });
    expect(await page.text()).toContain(person.email);

    const bad = await post('/register/verify', { code: wrong(lastCode()) }, cookie);
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain('That code is not right');
    expect(users).toHaveLength(0);

    const typed = `${lastCode().slice(0, 3)} ${lastCode().slice(3)}`;
    const good = await post('/register/verify', { code: typed }, cookie);
    expect(good.headers.get('location')).toBe('/dashboard');
    expect(good.headers.get('set-cookie')).toContain('token=');
    expect(users).toMatchObject([{ email: person.email, credits: 100 }]);

    const again = await post('/register/verify', { code: typed }, cookie);
    expect(again.headers.get('location')).toBe('/register');
  });

  it('stops after 5 wrong tries, even with the right code', async () => {
    const cookie = `signup_code=${await startSignUp(person)}`;
    const tries = Array.from({ length: 8 }, () => post('/register/verify', { code: wrong(lastCode()) }, cookie));
    const texts = await Promise.all((await Promise.all(tries)).map((r) => r.text()));
    expect(texts.filter((t) => t.includes('not right'))).toHaveLength(5);
    const res = await post('/register/verify', { code: lastCode() }, cookie);
    expect(await res.text()).toContain('expired');
    expect(users).toHaveLength(0);
  });

  it('refuses a code after 10 minutes', async () => {
    const cookie = `signup_code=${await startSignUp(person)}`;
    codes[0]!.expiresAt = new Date(Date.now() - 1);
    expect((await post('/register/verify', { code: lastCode() }, cookie)).status).toBe(400);
    expect(users).toHaveLength(0);
  });

  it('waits a minute between codes, and a new code replaces the old one', async () => {
    const oldCookie = `signup_code=${await startSignUp(person)}`;
    const oldCode = lastCode();
    expect((await post('/register/resend', {}, oldCookie)).status).toBe(429);

    passMinute();
    const res = await post('/register/resend', {}, oldCookie);
    expect(res.headers.get('location')).toBe('/register/verify?sent=1');
    const newCookie = res.headers.get('set-cookie')!.split(';')[0]!;
    expect((await post('/register/verify', { code: oldCode }, oldCookie)).headers.get('location')).toBe('/register');
    await post('/register/verify', { code: lastCode() }, newCookie);
    expect(users).toHaveLength(1);
    expect(await bcrypt.compare(person.password, users[0]!.passwordHash)).toBe(true);
  });

  it('sends at most 10 codes a day to one email', async () => {
    for (let i = 0; i < 10; i++) {
      codes.push({ id: `c${i}`, purpose: 'SIGN_UP', email: person.email, createdAt: new Date(Date.now() - 3_600_000) });
    }
    await expect(startSignUp(person)).rejects.toThrow('Try again tomorrow');
  });

  it('allows another try at once when the email could not be sent', async () => {
    mail.send.mockRejectedValueOnce(new Error('refused'));
    await expect(startSignUp(person)).rejects.toThrow("couldn't send");
    await expect(startSignUp(person)).resolves.toBeTruthy();
  });

  it('is needed on the API too', async () => {
    const res = await post('/api/v1/auth/register', person);
    expect(res.status).toBe(202);
    expect(users).toHaveLength(0);
    const { verificationId } = ((await res.json()) as Row).data;
    const done = await post('/api/v1/auth/register/verify', { verificationId, code: lastCode() });
    expect(done.status).toBe(201);
    expect(((await done.json()) as Row).data.token).toBeTruthy();
  });

  it('is skipped when outgoing email is not set up', async () => {
    mail.on = false;
    expect((await post('/api/v1/auth/register', person)).status).toBe(201);
    expect(users).toHaveLength(1);
  });
});

describe('password reset', () => {
  it('saves the new password after the right code', async () => {
    users.push({ id: 'u1', email: person.email, role: 'USER', isActive: true, passwordHash: 'old' });
    const sent = await post('/forgot-password', { email: person.email });
    expect(sent.headers.get('location')).toBe('/reset-password');
    const cookie = sent.headers.get('set-cookie')!.split(';')[0]!;
    await vi.waitFor(() => expect(mail.send).toHaveBeenCalled());

    const short = await post('/reset-password', { code: lastCode(), password: 'short' }, cookie);
    expect(short.status).toBe(400);
    const done = await post('/reset-password', { code: lastCode(), password: 'brand-new-one' }, cookie);
    expect(done.headers.get('location')).toBe('/dashboard');
    expect(await bcrypt.compare('brand-new-one', users[0]!.passwordHash)).toBe(true);
  });

  it('answers the same for an unknown email, but sends nothing', async () => {
    const res = await post('/forgot-password', { email: 'nobody@example.com' });
    expect(res.headers.get('location')).toBe('/reset-password');
    const cookie = res.headers.get('set-cookie')!.split(';')[0]!;
    expect((await fetch(`${base}/reset-password`, { headers: { cookie } })).status).toBe(200);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('does not accept a sign-up code', async () => {
    users.push({ id: 'u1', email: person.email, role: 'USER', isActive: true, passwordHash: 'old' });
    const id = await startSignUp({ ...person, email: 'other@example.com' });
    const res = await post('/reset-password', { code: lastCode(), password: 'brand-new-one' }, `reset_code=${id}`);
    expect(res.headers.get('location')).toBe('/forgot-password');
  });
});

describe('login', () => {
  it('stops after 10 wrong passwords for one account, but not for others', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await post('/login', { email: 'a@example.com', password: 'no' })).status).toBe(401);
    }
    const blocked = await post('/login', { email: 'A@example.com ', password: 'right' });
    expect(blocked.status).toBe(429);
    expect(await blocked.text()).toContain('Too many wrong passwords');
    expect((await post('/login', { email: 'b@example.com', password: 'right' })).status).toBe(200);
  });

  it('answers 401 on the API and keeps running', async () => {
    expect((await post('/api/v1/auth/login', { email: 'x@example.com', password: 'no' })).status).toBe(401);
    expect((await post('/api/v1/auth/login', { email: 'x@example.com', password: 'no' })).status).toBe(401);
  });
});
