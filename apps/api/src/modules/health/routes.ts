import { Router } from 'express';
import type { AppContext } from '../../types.js';

export function createHealthRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/healthz', (_req, res) => {
    res.json({ ok: true, status: 'up', time: ctx.clock.now().toISOString() });
  });

  router.get('/readyz', async (_req, res) => {
    try {
      const appNowMs = ctx.clock.nowMs();
      const rows = await ctx.db.$queryRaw<Array<{ dbNow: Date }>>`SELECT UTC_TIMESTAMP(3) AS dbNow`;
      const dbNow = rows[0]?.dbNow;
      const clockSkewMs = dbNow ? Math.abs(appNowMs - dbNow.getTime()) : null;
      const clockSkewWarning = clockSkewMs !== null && clockSkewMs > 2_000;
      if (clockSkewWarning) {
        ctx.logger.warn({ clockSkewMs }, 'App and database clocks differ by more than 2 seconds');
      }
      res.json({
        ok: true,
        status: 'ready',
        clockSkewMs,
        ...(clockSkewWarning ? { warning: 'CLOCK_SKEW_GT_2S' } : {}),
      });
    } catch (err) {
      ctx.logger.error({ err }, 'Readiness probe failed');
      res.status(503).json({
        ok: false,
        status: 'unavailable',
        code: 'DB_UNAVAILABLE',
      });
    }
  });

  return router;
}
