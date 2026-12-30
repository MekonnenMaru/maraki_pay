import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env';

let transporter: Transporter | null = null;

/** Email. True when the SMTP host, user and password are all set. */
export function isMailEnabled(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD);
}

function getTransporter(): Transporter {
  const isLocal = env.SMTP_HOST === 'localhost' || env.SMTP_HOST === '127.0.0.1';
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    // Never send the mailbox password over the network unencrypted.
    requireTLS: !isLocal,
    ignoreTLS: isLocal,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transporter;
}

/** Email. Sends one message, or throws when the mail server refuses it. */
export async function sendMail(message: { to: string; subject: string; text: string; html: string }) {
  await getTransporter().sendMail({
    ...message,
    // An object, so an address with odd characters can't add more recipients.
    to: { name: '', address: message.to },
    from: { name: 'Maraki Pay', address: env.MAIL_FROM || env.SMTP_USER! },
  });
}
