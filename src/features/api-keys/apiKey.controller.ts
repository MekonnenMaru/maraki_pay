import { Request, Response } from 'express';
import { z } from 'zod';
import {
  createApiKey,
  listApiKeys,
  lockApiKey,
  enableApiKey,
  disableApiKey,
  deleteApiKey,
} from './apiKey.service';
import { sendSuccess } from '../../shared/utils/apiResponse';
import { validate } from '../../shared/middleware/validate.middleware';

const createKeySchema = z.object({
  name: z.string().min(1).max(100),
  expiresAt: z.string().datetime().optional(),
});

/** API keys. Creates a key and returns the secret once. */
export async function create(req: Request, res: Response) {
  const result = await createApiKey(req.user!.id, req.body.name, {
    expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
    actorUserId: req.user!.id,
  });
  return sendSuccess(res, result, 201);
}

/** API keys. Keys for the signed-in account. Secrets are not included. */
export async function list(req: Request, res: Response) {
  const keys = await listApiKeys(req.user!.id);
  return sendSuccess(res, keys);
}

/** API keys. Locks a key so it cannot call verify. */
export async function lock(req: Request, res: Response) {
  const result = await lockApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

/** API keys. Turns a locked or disabled key back on. */
export async function enable(req: Request, res: Response) {
  const result = await enableApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

/** API keys. Turns a key off without deleting it. */
export async function disable(req: Request, res: Response) {
  const result = await disableApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

/** API keys. Deletes a key. */
export async function remove(req: Request, res: Response) {
  const result = await deleteApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

/** API keys. Checks the name sent when creating a key. */
export const createKeyValidator = validate(createKeySchema);
