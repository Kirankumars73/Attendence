import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import type { AppContext } from './types.js';
import { requestId } from './middleware/requestId.js';
import { minAppVersion } from './middleware/minAppVersion.js';
import { createRateLimiters } from './middleware/rateLimiters.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './modules/health/routes.js';
import { createTimeRouter } from './modules/time/routes.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { createUsersRouter } from './modules/users/routes.js';
import { createAuditRouter } from './modules/audit/routes.js';
import { createPoliciesRouter } from './modules/policies/routes.js';
import { createCohortsRouter } from './modules/cohorts/routes.js';
import { createTraineesRouter } from './modules/trainees/routes.js';
import { createEnrollmentRouter } from './modules/enrollment/routes.js';
import { createDevicesRouter } from './modules/devices/routes.js';
import { createSessionsRouter } from './modules/sessions/routes.js';
import { createSightingsRouter } from './modules/sightings/routes.js';
import { createLiveRouter } from './modules/live/routes.js';
import { createReportsRouter } from './modules/reports/routes.js';
import { createPrivacyRouter } from './modules/privacy/routes.js';

export interface CreateAppOptions {
  disableRateLimits?: boolean;
}

export function createApp(ctx: AppContext, options: CreateAppOptions = {}): Express {
  const app = express();
  app.set('trust proxy', ctx.env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(
    helmet({
      hsts: ctx.env.NODE_ENV === 'production',
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || ctx.env.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: false,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-App-Version',
        'X-Platform',
        'X-Request-Id',
        'Last-Event-ID',
      ],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );
  app.use(
    pinoHttp({
      logger: ctx.logger,
      genReqId: (req) => req.requestId ?? '',
      autoLogging: {
        ignore: (req) => req.url === '/healthz' || req.url === '/readyz',
      },
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const limiters = createRateLimiters(options.disableRateLimits ?? false);

  // Unversioned probes
  app.use(createHealthRouter(ctx));

  // /v1 API surface
  const v1 = express.Router();
  v1.use(minAppVersion(ctx.env));
  v1.use(createTimeRouter(ctx));
  v1.use(createHealthRouter(ctx));
  v1.use(createAuthRouter(ctx, limiters.login));
  v1.use(createEnrollmentRouter(ctx, limiters.enroll));
  v1.use(createSightingsRouter(ctx, limiters.sightings));
  v1.use(createDevicesRouter(ctx, limiters.heartbeat));
  v1.use(limiters.trainer);
  v1.use(createUsersRouter(ctx));
  v1.use(createAuditRouter(ctx));
  v1.use(createPoliciesRouter(ctx));
  v1.use(createCohortsRouter(ctx));
  v1.use(createTraineesRouter(ctx));
  v1.use(createSessionsRouter(ctx));
  v1.use(createLiveRouter(ctx));
  v1.use(createReportsRouter(ctx));
  v1.use(createPrivacyRouter(ctx));

  app.use('/v1', v1);
  app.use(notFoundHandler);
  app.use(createErrorHandler(ctx.logger));

  return app;
}
