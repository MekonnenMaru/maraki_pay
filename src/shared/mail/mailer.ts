import tls from 'node:tls';
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env';

let transporter: Transporter | null = null;

/** Email. True when the SMTP host, user and password are all set. */
export function isMailEnabled(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD);
}

type SocketCallback = (err: Error | null, socket?: { connection: tls.TLSSocket; secured: true }) => void;

const plainFingerprint = (value: string) => value.replace(/[^0-9a-f]/gi, '').toLowerCase();

/** Email. Connects only when the server shows the exact certificate named in SMTP_CERT_FINGERPRINT. */
function connectPinned(_options: unknown, callback: SocketCallback) {
  // Normal checks are off because the certificate expired. The fingerprint check below replaces them,
  // and runs before anything is sent.
  const socket = tls.connect({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    servername: env.SMTP_HOST,
    rejectUnauthorized: false,
  });
  const fail = (err: Error) => {
    socket.destroy();
    callback(err);
  };
  socket.setTimeout(10_000, () => fail(new Error('The mail server did not answer')));
  socket.once('error', fail);
  socket.once('secureConnect', () => {
    const shown = socket.getPeerCertificate().fingerprint256 ?? '';
    if (!shown || plainFingerprint(shown) !== plainFingerprint(env.SMTP_CERT_FINGERPRINT!)) {
      return fail(new Error(`The mail server shows a different certificate: ${shown || 'none'}`));
    }
    socket.setTimeout(0);
    socket.removeListener('error', fail);
    callback(null, { connection: socket, secured: true });
  });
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
    ...(env.SMTP_CERT_FINGERPRINT && env.SMTP_PORT === 465 ? { getSocket: connectPinned } : {}),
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
