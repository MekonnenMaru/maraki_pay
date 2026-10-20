import crypto from 'crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

function storageKey(): Buffer {
  const material =
    process.env.API_KEY_ENCRYPTION_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    '';
  if (material.length < 32) {
    throw new Error('Set JWT_SECRET or API_KEY_ENCRYPTION_SECRET (min 32 chars) to store API keys');
  }
  return crypto.createHash('sha256').update(`maraki-api-key-v1:${material}`).digest();
}

/** API keys. Encrypts the full secret for admin copy/reveal. */
export function encryptApiKeySecret(plain: string): string {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, storageKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

/** API keys. Decrypts a stored secret, or null when corrupt/legacy. */
export function decryptApiKeySecret(payload: string): string | null {
  try {
    const buf = Buffer.from(payload, 'base64');
    if (buf.length <= IV_LEN + TAG_LEN) return null;
    const iv = buf.subarray(0, IV_LEN);
    const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
    const encrypted = buf.subarray(IV_LEN + TAG_LEN);
    const decipher = crypto.createDecipheriv(ALGO, storageKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return plain || null;
  } catch {
    return null;
  }
}
