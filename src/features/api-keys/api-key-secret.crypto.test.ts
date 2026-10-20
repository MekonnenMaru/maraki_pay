import { beforeAll, describe, expect, it } from 'vitest';
import { decryptApiKeySecret, encryptApiKeySecret } from './api-key-secret.crypto';

describe('api-key-secret.crypto', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'x'.repeat(32);
  });

  it('round-trips a key secret', () => {
    const plain = 'mp_' + 'a'.repeat(48);
    const enc = encryptApiKeySecret(plain);
    expect(enc).not.toContain(plain);
    expect(decryptApiKeySecret(enc)).toBe(plain);
  });
});
