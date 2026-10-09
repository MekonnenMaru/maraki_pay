import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { assignCspNonce, createSecurityHeaders } from './security';

async function withServer(app: express.Express, run: (base: string) => Promise<void>) {
  const server: Server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

describe('content security policy', () => {
  it('allows inline script only when the nonce matches', async () => {
    const app = express();
    app.use(assignCspNonce);
    app.use(createSecurityHeaders('development'));
    app.get('/', (_req, res) => {
      res.type('html').send(`<script nonce="${res.locals.cspNonce}">window.__ok=1</script>`);
    });

    await withServer(app, async (base) => {
      const response = await fetch(base + '/');
      const csp = response.headers.get('content-security-policy') || '';
      const html = await response.text();
      const nonce = csp.match(/'nonce-([^']+)'/)?.[1];

      expect(nonce).toBeTruthy();
      expect(html).toContain(`nonce="${nonce}"`);
      expect(csp).toContain("script-src 'self'");
      expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
      expect(csp).not.toMatch(/script-src [^;]*unsafe-inline/);
      expect(csp).toContain("script-src-attr 'none'");
      expect(csp).toContain('https://fonts.googleapis.com');
      expect(csp).toContain("style-src-attr 'unsafe-inline'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain('upgrade-insecure-requests');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
    });
  });

  it('adds upgrade-insecure-requests in production', async () => {
    const app = express();
    app.use(assignCspNonce);
    app.use(createSecurityHeaders('production'));
    app.get('/', (_req, res) => res.send('ok'));

    await withServer(app, async (base) => {
      const response = await fetch(base + '/');
      expect(response.headers.get('content-security-policy')).toContain('upgrade-insecure-requests');
    });
  });
});
