import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/database', () => ({ prisma: {} }));

import { getProviderLogoUrl, PROVIDER_LOGOS } from './provider-logos';
import { listProviders } from './registry/registry';

const read = (url: string) => readFileSync(join(process.cwd(), 'public', url));

describe('provider logos', () => {
  it('has a logo for every bank adapter', () => {
    for (const { code } of listProviders()) expect(getProviderLogoUrl(code), code).toBeTruthy();
  });

  it('points to existing files, each used by one bank', () => {
    const hashes = Object.values(PROVIDER_LOGOS).map((url) =>
      createHash('sha256').update(read(url)).digest('hex'),
    );
    expect(new Set(hashes).size).toBe(hashes.length);
  });

  it('has the WebP copy the landing page uses for each SVG', () => {
    for (const url of Object.values(PROVIDER_LOGOS)) {
      expect(read(url.replace(/\.svg$/, '.webp')).length).toBeGreaterThan(0);
    }
  });
});
