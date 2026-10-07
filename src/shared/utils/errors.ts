/** Errors. Expected failure with an HTTP status and a code. */
export class AppError extends Error {
  constructor(
    public message: string,
    public statusCode = 400,
    public code = 'BAD_REQUEST',
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Errors. 404. */
export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, 'NOT_FOUND');
  }
}

/** Errors. 401. */
export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

/** Errors. 403, including a paused account or a used-up quota. */
export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(message, 403, 'FORBIDDEN');
  }
}
