import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';

type ResponseWithLocals = ServerResponse & { locals?: { cspNonce?: string } };

/** Security headers. Builds one random nonce for this response’s inline scripts and styles. */
export function assignCspNonce(_req: Request, res: Response, next: NextFunction) {
  res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
  next();
}

function nonceValue(res: ServerResponse): string {
  return (res as ResponseWithLocals).locals?.cspNonce ?? '';
}

function pageDirectives(nodeEnv: string | undefined) {
  const nonce = (_req: IncomingMessage, res: ServerResponse) => `'nonce-${nonceValue(res)}'`;
  return {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    frameSrc: ["'none'"],
    objectSrc: ["'none'"],
    scriptSrc: ["'self'", nonce],
    scriptSrcAttr: ["'none'"],
    styleSrc: ["'self'", 'https://fonts.googleapis.com', nonce],
    // style="" attributes and element.style in app.js. A nonce on style-src
    // makes browsers ignore 'unsafe-inline' there, so attributes need their own directive.
    styleSrcAttr: ["'unsafe-inline'"],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
    connectSrc: ["'self'"],
    workerSrc: ["'none'"],
    manifestSrc: ["'self'"],
    upgradeInsecureRequests: nodeEnv === 'production' ? [] : null,
  };
}

/** Security headers. Helmet CSP for pages and JSON. Inline script is allowed only with this request’s nonce. */
export function createSecurityHeaders(nodeEnv: string | undefined = process.env.NODE_ENV) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: pageDirectives(nodeEnv),
    },
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
  });
}

export const securityHeaders = createSecurityHeaders();
