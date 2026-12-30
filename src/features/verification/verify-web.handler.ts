import { Request } from 'express';
import { AppError } from '../../shared/utils/errors';
import { getRequestMeta } from '../../shared/utils/requestMeta';
import { listProvidersFromDb } from '../providers/provider.service';
import { verifySchema } from './verification.schema';
import { isMissingField, verifyTransaction } from './verification.service';

/** Pages. Whether the verify form expects JSON (AJAX). */
export function verifyWantsJson(req: Request): boolean {
  return (
    req.get('X-Requested-With') === 'XMLHttpRequest' ||
    req.accepts(['json', 'html']) === 'json'
  );
}

function parseVerifyBody(req: Request) {
  const amountRaw = req.body.amount;
  return {
    provider: req.body.provider,
    reference: req.body.reference,
    amount:
      amountRaw != null && amountRaw !== '' ? Number(amountRaw) : undefined,
    sender: req.body.sender || undefined,
    receiver: req.body.receiver || undefined,
    merchantAccount: req.body.merchantAccount || undefined,
    accountSuffix: req.body.accountSuffix || undefined,
    phoneNumber: req.body.phoneNumber || undefined,
  };
}

/** Pages. Runs one verification for the signed-in user (subscriber or admin). */
export async function executeWebVerify(req: Request, endpoint: string) {
  const parsed = verifySchema.safeParse(parseVerifyBody(req));
  if (!parsed.success) {
    throw new AppError(
      parsed.error.errors[0]?.message || 'Invalid verification request',
      400,
    );
  }

  const meta = getRequestMeta(req);
  const result = await verifyTransaction(req.user!.id, parsed.data, {
    endpoint,
    method: 'POST',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  if (isMissingField(result)) {
    throw new AppError(result.errorMessage!, 400, result.errorCode!);
  }
  return result;
}

/** Pages. Active banks for the verify dropdown. */
export async function loadVerifyProviders() {
  return listProvidersFromDb({ activeOnly: true });
}
