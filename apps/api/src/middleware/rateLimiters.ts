import rateLimit from 'express-rate-limit';
import { ErrorCode } from '@presence/shared';
import { AppError, toProblemDetails } from '../lib/problem.js';

function problemHandler(message: string) {
  return (
    req: { originalUrl?: string; requestId?: string },
    res: { status: (c: number) => { type: (t: string) => { json: (b: unknown) => void } } },
  ) => {
    const err = new AppError(ErrorCode.RATE_LIMITED, message);
    res
      .status(err.status)
      .type('application/problem+json')
      .json(toProblemDetails(err, req.originalUrl, req.requestId));
  };
}

export function createRateLimiters(disabled = false) {
  const skip = () => disabled;

  return {
    login: rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: true,
      legacyHeaders: false,
      skip,
      handler: problemHandler('Too many login attempts. Please wait 15 minutes.'),
    }),
    enroll: rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: true,
      legacyHeaders: false,
      skip,
      handler: problemHandler('Too many enrollment attempts. Please wait 15 minutes.'),
    }),
    sightings: rateLimit({
      windowMs: 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      skip,
      keyGenerator: (req) => req.device?.id ?? req.ip ?? 'unknown',
      handler: problemHandler('Sighting upload rate limit exceeded.'),
    }),
    heartbeat: rateLimit({
      windowMs: 60 * 1000,
      max: 6,
      standardHeaders: true,
      legacyHeaders: false,
      skip,
      keyGenerator: (req) => req.device?.id ?? req.ip ?? 'unknown',
      handler: problemHandler('Heartbeat rate limit exceeded.'),
    }),
    trainer: rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      skip,
      keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
      handler: problemHandler('API rate limit exceeded.'),
    }),
  };
}
