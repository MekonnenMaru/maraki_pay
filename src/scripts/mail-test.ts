import 'dotenv/config';
import net from 'node:net';
import { env } from '../config/env';
import { isMailEnabled, sendMail } from '../shared/mail/mailer';

/** Resolves to true when the mail server accepts a connection on this port. */
function answers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: env.SMTP_HOST!, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(8000, () => done(false));
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
  });
}

async function main() {
  if (!isMailEnabled()) {
    console.error('Email is off. Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD in .env first.');
    process.exit(1);
  }
  const to = process.argv[2] || env.SMTP_USER!;
  console.log(`Mail server: ${env.SMTP_HOST}, using port ${env.SMTP_PORT}`);
  const ports = [465, 587, 25];
  const open = await Promise.all(ports.map(answers));
  ports.forEach((port, i) => console.log(`  port ${port}: ${open[i] ? 'answers' : 'no answer'}`));

  const text = 'This is a test from Maraki Pay. Outgoing email works.';
  await sendMail({ to, subject: 'Maraki Pay test email', text, html: `<p>${text}</p>` });
  console.log(`Sent to ${to}. Check the inbox and the spam folder.`);
}

main()
  .then(() => process.exit(0))
  .catch((err: { code?: string; message?: string }) => {
    console.error(`Not sent: ${err.code ?? 'ERROR'} ${err.message ?? ''}`);
    process.exit(1);
  });
