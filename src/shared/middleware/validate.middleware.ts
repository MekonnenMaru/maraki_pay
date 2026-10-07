import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';

/** HTTP. Rejects a request when the body or query does not match the schema. */
export function validate(schema: ZodSchema, source: 'body' | 'query' = 'body') {
  return (req: Request, _res: Response, next: NextFunction) => {
    req[source] = schema.parse(req[source]);
    next();
  };
}
