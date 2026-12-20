import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@prisma/client';
import { ErrorCode } from '@presence/shared';
import type { Logger } from 'pino';
import { AppError, toProblemDetails } from '../lib/problem.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(ErrorCode.NOT_FOUND, `Route ${req.method} ${req.path} not found`));
};

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    const requestId = req.requestId;
    if (res.headersSent) {
      return;
    }

    if (err instanceof AppError) {
      res
        .status(err.status)
        .type('application/problem+json')
        .json(toProblemDetails(err, req.originalUrl, requestId));
      return;
    }

    // Body-parser JSON syntax error
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      const appErr = new AppError(ErrorCode.INVALID_JSON, 'Malformed JSON request body');
      res
        .status(appErr.status)
        .type('application/problem+json')
        .json(toProblemDetails(appErr, req.originalUrl, requestId));
      return;
    }

    // Multer / payload size limit
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
    ) {
      const appErr = new AppError(
        ErrorCode.PAYLOAD_TOO_LARGE,
        'Uploaded file exceeds maximum allowed size (2 MB)',
      );
      res
        .status(appErr.status)
        .type('application/problem+json')
        .json(toProblemDetails(appErr, req.originalUrl, requestId));
      return;
    }

    // Prisma connectivity / outage (E10)
    if (
      err instanceof Prisma.PrismaClientInitializationError ||
      err instanceof Prisma.PrismaClientRustPanicError ||
      (err instanceof Prisma.PrismaClientKnownRequestError &&
        (err.code === 'P1001' ||
          err.code === 'P1002' ||
          err.code === 'P1008' ||
          err.code === 'P1017'))
    ) {
      logger.error({ err, requestId }, 'Database unavailable');
      const appErr = new AppError(ErrorCode.DB_UNAVAILABLE, 'Database is temporarily unavailable');
      res
        .status(appErr.status)
        .type('application/problem+json')
        .json(toProblemDetails(appErr, req.originalUrl, requestId));
      return;
    }

    // Prisma unique constraint violation
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const appErr = new AppError(
        ErrorCode.CONFLICT,
        'A record with the same unique key already exists',
      );
      res
        .status(appErr.status)
        .type('application/problem+json')
        .json(toProblemDetails(appErr, req.originalUrl, requestId));
      return;
    }

    logger.error({ err, requestId }, 'Unhandled request error');
    const appErr = new AppError(ErrorCode.INTERNAL_ERROR, 'An unexpected server error occurred');
    res
      .status(appErr.status)
      .type('application/problem+json')
      .json(toProblemDetails(appErr, req.originalUrl, requestId));
  };
}
