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

export async function create(req: Request, res: Response) {
  const result = await createApiKey(req.user!.id, req.body.name, {
    expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
    actorUserId: req.user!.id,
  });
  return sendSuccess(res, result, 201);
}

export async function list(req: Request, res: Response) {
  const keys = await listApiKeys(req.user!.id);
  return sendSuccess(res, keys);
}

export async function lock(req: Request, res: Response) {
  const result = await lockApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

export async function enable(req: Request, res: Response) {
  const result = await enableApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

export async function disable(req: Request, res: Response) {
  const result = await disableApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

export async function remove(req: Request, res: Response) {
  const result = await deleteApiKey(req.user!.id, String(req.params.id));
  return sendSuccess(res, result);
}

export const createKeyValidator = validate(createKeySchema);
