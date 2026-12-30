import crypto from 'crypto';
import type { EmailCode, EmailCodePurpose } from '@prisma/client';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { sendMail } from '../../shared/mail/mailer';
import { AppError } from '../../shared/utils/errors';
import { logger } from '../../shared/utils/logger';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const CODE_LIFETIME = 10 * MINUTE;
const RESEND_WAIT = MINUTE;
const MAX_TRIES = 5;
const MAX_PER_DAY = 10;

type NewCode = { purpose: EmailCodePurpose; email: string; name?: string | null; passwordHash?: string | null };

const EMAIL_TEXT: Record<EmailCodePurpose, { intro: string; ignore: string }> = {
  SIGN_UP: {
    intro: 'Enter this code to finish creating your Maraki Pay account:',
    ignore: "If you didn't sign up, ignore this email. No account will be created.",
  },
  RESET_PASSWORD: {
    intro: 'Enter this code to choose a new Maraki Pay password:',
    ignore: "If you didn't ask for this, ignore this email. Your password stays the same.",
  },
};

function hashCode(id: string, code: string): string {
  return crypto.createHmac('sha256', env.JWT_SECRET).update(`${id}:${code}`).digest('hex');
}

function expiredError() {
  return new AppError('That code has expired. Send a new one.', 400, 'CODE_EXPIRED');
}

async function deliverCode(purpose: EmailCodePurpose, email: string, code: string) {
  const { intro, ignore } = EMAIL_TEXT[purpose];
  const expiry = 'It works for 10 minutes. Never share it with anyone.';
  await sendMail({
    to: email,
    subject: `${code} is your Maraki Pay code`,
    text: `${intro}\n\n${code}\n\n${expiry}\n\n${ignore}\n`,
    html: `<div style="max-width:440px;margin:0 auto;padding:24px;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">
<p style="margin:0 0 20px;font-size:17px;font-weight:bold;color:#095c40">Maraki Pay</p>
<p style="margin:0 0 12px">${intro}</p>
<p style="margin:0 0 12px;padding:14px;background:#e8f7f0;border-radius:8px;text-align:center;font-size:30px;font-weight:bold;letter-spacing:6px">${code}</p>
<p style="margin:0 0 20px">${expiry}</p>
<p style="margin:0;font-size:13px;color:#64748b">${ignore}</p>
</div>`,
  });
}

/**
 * Email codes. Stores a new code and emails it. Returns its id, which only the asking browser should hold.
 * With `deliver`, the email goes out in the background and only when it resolves to true,
 * so neither the answer nor its timing shows whether an account exists.
 */
export async function sendEmailCode(
  input: NewCode,
  options: { deliver?: (email: string) => Promise<boolean> } = {},
): Promise<string> {
  const { purpose, email } = input;
  const now = Date.now();
  await prisma.emailCode.deleteMany({ where: { createdAt: { lt: new Date(now - DAY) } } });

  const recent = await prisma.emailCode.findMany({
    where: { email, purpose },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (recent[0] && now - recent[0].createdAt.getTime() < RESEND_WAIT) {
    throw new AppError('We just sent a code. Wait a minute before asking for another.', 429, 'CODE_TOO_SOON');
  }
  if (recent.length >= MAX_PER_DAY) {
    throw new AppError('Too many codes were sent to this email. Try again tomorrow.', 429, 'CODE_LIMIT');
  }

  const id = crypto.randomUUID();
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
  await prisma.emailCode.create({
    data: {
      id,
      purpose,
      email,
      name: input.name,
      passwordHash: input.passwordHash,
      codeHash: hashCode(id, code),
      expiresAt: new Date(now + CODE_LIFETIME),
    },
  });

  if (options.deliver) {
    const { deliver } = options;
    void (async () => {
      if (await deliver(email)) await deliverCode(purpose, email, code);
    })().catch((err) => logger.error({ err }, 'Could not send a password reset code'));
    return id;
  }

  try {
    await deliverCode(purpose, email, code);
  } catch (err) {
    logger.error({ err }, 'Could not send a sign-up code');
    // Nothing arrived, so the person may try again at once.
    await prisma.emailCode.deleteMany({ where: { id } });
    throw new AppError("We couldn't send the email. Check the address, or try again later.", 502, 'EMAIL_NOT_SENT');
  }
  return id;
}

/** Email codes. Finds an unused request, expired or not, for showing its page or sending a new code. */
export async function findEmailCode(id: string, purpose: EmailCodePurpose): Promise<EmailCode | null> {
  const row = await prisma.emailCode.findUnique({ where: { id } });
  if (!row || row.purpose !== purpose) return null;
  // A replaced sign-up code no longer holds the account details.
  if (purpose === 'SIGN_UP' && !row.passwordHash) return null;
  return row;
}

/** Email codes. Sends a new code for the same request and stops the old one from working. */
export async function replaceEmailCode(
  id: string,
  purpose: EmailCodePurpose,
  options: { deliver?: (email: string) => Promise<boolean> } = {},
): Promise<string> {
  const old = await findEmailCode(id, purpose);
  if (!old) throw new AppError('This page has expired. Start again.', 400, 'CODE_GONE');
  const newId = await sendEmailCode(
    { purpose, email: old.email, name: old.name, passwordHash: old.passwordHash },
    options,
  );
  await prisma.emailCode.updateMany({ where: { id }, data: { expiresAt: new Date(0), passwordHash: null } });
  return newId;
}

/** Email codes. Uses up a right code and returns its request. Throws when it is wrong, expired or used. */
export async function checkEmailCode(id: string, purpose: EmailCodePurpose, typed: string): Promise<EmailCode> {
  // Count the try before comparing, so many requests at once can't get extra guesses.
  const counted = await prisma.emailCode.updateMany({
    where: { id, purpose, attempts: { lt: MAX_TRIES }, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  const row = counted.count === 1 ? await findEmailCode(id, purpose) : null;
  if (!row) throw expiredError();

  const expected = Buffer.from(row.codeHash);
  const actual = Buffer.from(hashCode(id, typed.replace(/\s/g, '')));
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new AppError('That code is not right. Check the email and try again.', 400, 'CODE_WRONG');
  }

  const used = await prisma.emailCode.deleteMany({ where: { id } });
  if (used.count !== 1) throw expiredError();
  return row;
}
