import { Request, Response, NextFunction } from 'express';

/** Catch-all for unknown routes — HTML page or JSON for API clients. */
export function notFoundHandler(req: Request, res: Response, _next: NextFunction) {
  const isApi =
    req.path.startsWith('/api') ||
    req.path.startsWith('/api-docs') ||
    req.accepts(['html', 'json']) === 'json';

  if (isApi) {
    return res.status(404).json({
      success: false,
      error: {
        message: `Route not found: ${req.method} ${req.originalUrl}`,
        code: 'NOT_FOUND',
      },
    });
  }

  return res.status(404).render('pages/not-found', {
    title: 'Page not found',
    user: req.user ?? null,
    path: req.originalUrl,
  });
}
