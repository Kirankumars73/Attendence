import { Router } from 'express';
import type { AppContext } from '../../types.js';

export function createTimeRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/time', (_req, res) => {
    res.json({ serverTimeMs: ctx.clock.nowMs() });
  });

  return router;
}
