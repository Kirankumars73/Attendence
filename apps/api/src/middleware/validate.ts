import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { ErrorCode } from '@presence/shared';
import { AppError } from '../lib/problem.js';

export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(ErrorCode.VALIDATION_ERROR, 'Request body failed validation', {
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        }),
      );
      return;
    }
    req.body = parsed.data as unknown;
    next();
  };
}

export function validateQuery(schema: ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(
        new AppError(ErrorCode.VALIDATION_ERROR, 'Query parameters failed validation', {
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        }),
      );
      return;
    }
    req.query = parsed.data as Record<string, never>;
    next();
  };
}
