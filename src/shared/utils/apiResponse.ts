import { Response } from 'express';

/** HTTP. `{ success: true, data }` for the v1 API. */
export function sendSuccess<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({ success: true, data });
}

/** HTTP. `{ success: false, error: { message, code } }` for the v1 API. */
export function sendError(res: Response, message: string, status = 400, code?: string) {
  return res.status(status).json({ success: false, error: { message, code } });
}
