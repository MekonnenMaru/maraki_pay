import { Request, Response } from 'express';
import {
  verifyTransaction,
  batchVerify,
  getVerificationHistory,
  getVerificationByRequestId,
} from './verification.service';
import { sendSuccess } from '../../shared/utils/apiResponse';
import { listProvidersFromDb } from '../providers/provider.service';
import { getRequestMeta } from '../../shared/utils/requestMeta';
import { formatVerification } from './verification.service';

/** v1 verification. One check. Wraps the result in `data`. */
export async function verify(req: Request, res: Response) {
  const meta = getRequestMeta(req);
  const result = await verifyTransaction(req.user!.id, req.body, {
    apiKeyId: req.apiKeyId,
    endpoint: req.originalUrl.split('?')[0],
    method: req.method,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  return sendSuccess(res, result);
}

/** v1 verification. Several checks. Each result is under `data.items`. */
export async function verifyBatch(req: Request, res: Response) {
  const meta = getRequestMeta(req);
  const results = await batchVerify(req.user!.id, req.body.items, {
    apiKeyId: req.apiKeyId,
    endpoint: req.originalUrl.split('?')[0],
    method: req.method,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  return sendSuccess(res, { items: results });
}

/** v1 verification. Paged checks for the signed-in account. */
export async function history(req: Request, res: Response) {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const result = await getVerificationHistory(req.user!.id, page, limit);
  return sendSuccess(res, {
    items: result.items.map((item) => formatVerification(item)),
    pagination: result.pagination,
  });
}

/** v1 verification. One stored check by its request id. */
export async function getByRequestId(req: Request, res: Response) {
  const record = await getVerificationByRequestId(req.user!.id, String(req.params.requestId));
  return sendSuccess(res, formatVerification(record));
}

/** v1 verification. Active banks: code and name. */
export async function providers(_req: Request, res: Response) {
  const rows = await listProvidersFromDb({ activeOnly: true });
  return sendSuccess(
    res,
    rows.map((p) => ({ code: p.code, name: p.name })),
  );
}
