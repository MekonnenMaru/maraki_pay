import { Request, Response } from 'express';
import { verifyDirect, DirectProvider } from './direct.service';
import { prepareDirectReference } from '../providers/registry/registry';
import { getRequestMeta } from '../../shared/utils/requestMeta';
import { logger } from '../../shared/utils/logger';

function normalizeReference(raw: string, provider?: DirectProvider): string {
  return prepareDirectReference(raw, provider);
}

function readBody(req: Request, provider?: DirectProvider) {
  const rawReference = String(req.body.reference || req.body.receiptNumber || '').trim();
  const reference = normalizeReference(rawReference, provider);
  const suffix = req.body.accountSuffix ?? req.body.suffix ?? null;
  const phoneNumber = req.body.phoneNumber ?? null;

  return {
    reference,
    suffix: suffix != null ? String(suffix) : undefined,
    accountSuffix: suffix != null ? String(suffix) : undefined,
    phoneNumber: phoneNumber != null ? String(phoneNumber) : undefined,
  };
}

async function handleVerify(req: Request, res: Response, provider?: DirectProvider) {
  const body = readBody(req, provider);
   Object.entries(body).forEach(([key, value]) => {
    logger.error(`${key}: ${value}`);
  });
    
  if (!body.reference) {
    return res.status(400).json({
      success: false,
      error: 'Transaction/reference number is required.',
    });
  }

  const meta = getRequestMeta(req);
  logger.fatal( meta.userAgent,)
  const result = await verifyDirect(
    req.user!.id,
    { ...body, provider },
    {
      apiKeyId: req.apiKeyId,
      endpoint: req.path,
      method: req.method,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    },
  );
  return res.status(result.status).json(result.body);
}

/** Direct routes. Liveness check. No API key. */
export function health(_req: Request, res: Response) {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
}

/** Direct routes. Lists the flat verify paths. */
export function info(_req: Request, res: Response) {
  res.json({
    message: 'Verifier API is running',
    version: '1.0.0',
    endpoints: [
      '/verify',
      '/verify-cbe',
      '/verify-telebirr',
      '/verify-dashen',
      '/verify-abyssinia',
      '/verify-cbebirr',
      '/verify-mpesa',
    ],
    health: '/health',
    documentation: '/docs',
  });
}

/** Direct routes. `POST /verify`. Picks the bank from the reference shape. */
export function verifyUniversal(req: Request, res: Response) {
  return handleVerify(req, res, 'auto');
}

/** Direct routes. `POST /verify-cbe`. */
export function verifyCbe(req: Request, res: Response) {
  return handleVerify(req, res, 'cbe');
}

/** Direct routes. `POST /verify-telebirr`. */
export function verifyTelebirr(req: Request, res: Response) {
  return handleVerify(req, res, 'telebirr');
}

/** Direct routes. `POST /verify-dashen`. */
export function verifyDashen(req: Request, res: Response) {
  return handleVerify(req, res, 'dashen');
}

/** Direct routes. `POST /verify-abyssinia`. Bank of Abyssinia. */
export function verifyAbyssinia(req: Request, res: Response) {
  return handleVerify(req, res, 'abyssinia');
}

/** Direct routes. `POST /verify-cbebirr`. */
export function verifyCbeBirr(req: Request, res: Response) {
  return handleVerify(req, res, 'cbebirr');
}

/** Direct routes. `POST /verify-mpesa`. */
export function verifyMpesa(req: Request, res: Response) {
  return handleVerify(req, res, 'mpesa');
}
