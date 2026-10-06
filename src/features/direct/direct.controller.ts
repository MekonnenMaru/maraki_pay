import { Request, Response } from 'express';
import { verifyDirect, DirectProvider } from './direct.service';
import { extractTelebirrReference } from '../providers/telebirr/telebirr.parser';
import { getRequestMeta } from '../../shared/utils/requestMeta';

function normalizeReference(raw: string, provider?: DirectProvider): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (provider === 'telebirr' || provider === 'auto' || !provider) {
    const extracted = extractTelebirrReference(trimmed);
    if (extracted) return extracted;
  }
  return trimmed;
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
  if (!body.reference) {
    return res.status(400).json({
      success: false,
      error: 'Transaction/reference number is required.',
    });
  }

  const meta = getRequestMeta(req);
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

export function health(_req: Request, res: Response) {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
}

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

export function verifyUniversal(req: Request, res: Response) {
  return handleVerify(req, res, 'auto');
}

export function verifyCbe(req: Request, res: Response) {
  return handleVerify(req, res, 'cbe');
}

export function verifyTelebirr(req: Request, res: Response) {
  return handleVerify(req, res, 'telebirr');
}

export function verifyDashen(req: Request, res: Response) {
  return handleVerify(req, res, 'dashen');
}

export function verifyAbyssinia(req: Request, res: Response) {
  return handleVerify(req, res, 'abyssinia');
}

export function verifyCbeBirr(req: Request, res: Response) {
  return handleVerify(req, res, 'cbebirr');
}

export function verifyMpesa(req: Request, res: Response) {
  return handleVerify(req, res, 'mpesa');
}
