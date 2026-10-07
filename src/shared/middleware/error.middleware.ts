import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

/** HTTP. Turns a thrown error into a JSON or page response. */
export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  const wantsHtml = !req.path.startsWith('/api') && req.accepts(['html', 'json']) === 'html';

  if (err instanceof ZodError) {
    if (wantsHtml) {
      return res.redirect(`${req.get('referer') || '/'}?error=${encodeURIComponent('Validation failed')}`);
    }
    return res.status(400).json({
      success: false,
      error: {
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: err.flatten().fieldErrors,
      },
    });
  }

  if (err instanceof AppError) {
    if (wantsHtml) {
      if (err.statusCode === 401) return res.redirect('/login');
      if (err.statusCode === 404) {
        return res.status(404).render('pages/not-found', {
          title: 'Page not found',
          user: req.user ?? null,
          path: req.originalUrl,
        });
      }
      const back = req.get('referer') || (req.user?.role === 'ADMIN' ? '/admin' : '/dashboard');
      return res.redirect(`${back.split('?')[0]}?error=${encodeURIComponent(err.message)}`);
    }
    return res.status(err.statusCode).json({
      success: false,
      error: { message: err.message, code: err.code },
    });
  }

  logger.error(err);
  if (wantsHtml) {
    return res.status(500).render('pages/error', {
      title: 'Error',
      user: req.user ?? null,
      message: 'Something went wrong. Please try again.',
    });
  }
  return res.status(500).json({
    success: false,
    error: { message: 'Internal server error', code: 'INTERNAL_ERROR' },
  });
}
