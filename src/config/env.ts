import { z } from 'zod';

// My application expects these variables, and they must follow these rules
// we can say its rule or blue print for our environment variables
// every variable from process.env is treated as a string
const envSchema = z.object({
  // coerce tells Zod:
  // Convert the value to a number first, then validate it.
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000), 
  

  MYSQL_HOST: z.string().default('localhost'),
  MYSQL_PORT: z.coerce.number().default(3306),
  MYSQL_USER: z.string().default('root'),
  MYSQL_PASSWORD: z.string().min(1),
  MYSQL_NAME: z.string().default('verify_payment'),

  DATABASE_URL: z.string().optional(),

  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('7d'),

  DEFAULT_CREDITS: z.coerce.number().default(1000),
  RATE_LIMIT_MAX: z.coerce.number().default(100),

  /** Public HTTPS origin for docs examples, e.g. https://pay.maraki.et */
  PUBLIC_APP_URL: z.string().url().optional(),

  /** Google sign-in. The button shows only when both are set. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  /** Outgoing email. Sign-up codes and password resets turn on when host, user and password are set. */
  SMTP_HOST: z.string().optional(),
  /** 465 is encrypted from the start; any other port must upgrade with STARTTLS. */
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  /**
   * SHA-256 fingerprint of the mail server's certificate, for a server whose certificate expired.
   * Only that exact certificate is then accepted. Works with port 465.
   */
  SMTP_CERT_FINGERPRINT: z.string().optional(),
  /** Sender address. Defaults to SMTP_USER. */
  MAIL_FROM: z.string().optional(),

  /** Express trust proxy hops — required behind nginx/Caddy (set to 1). */
  TRUST_PROXY: z.string().optional(),

});

const config = envSchema.parse(process.env);

function resolveTrustProxy(raw: string | undefined, nodeEnv: string): boolean | number {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw != null && raw.trim() !== '') {
    const hops = Number(raw);
    if (Number.isFinite(hops)) return hops;
  }
  return nodeEnv === 'production' ? 1 : false;
}

const databaseUrl =
  config.DATABASE_URL ||
  `mysql://${config.MYSQL_USER}:${encodeURIComponent(config.MYSQL_PASSWORD)}@${config.MYSQL_HOST}:${config.MYSQL_PORT}/${config.MYSQL_NAME}`;

/** Config. Environment values read at startup. */
export const env = {
  ...config,
  DATABASE_URL: databaseUrl,
  trustProxy: resolveTrustProxy(config.TRUST_PROXY, config.NODE_ENV),
};