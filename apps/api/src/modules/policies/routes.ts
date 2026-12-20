import { Router } from 'express';
import { ErrorCode, policySchema, type Policy } from '@presence/shared';
import type { AppContext } from '../../types.js';
import { AppError } from '../../lib/problem.js';
import { authUser, requireRole } from '../../middleware/authUser.js';
import { validateBody } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { getEffectivePolicy, upsertPolicy } from './service.js';

export function createPoliciesRouter(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/policies/default',
    noStore,
    authUser(ctx),
    requireRole('admin'),
    async (_req, res, next) => {
      try {
        const result = await getEffectivePolicy(ctx.db, null);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/policies/default',
    noStore,
    authUser(ctx),
    requireRole('admin'),
    validateBody(policySchema),
    async (req, res, next) => {
      try {
        const saved = await upsertPolicy(ctx.db, null, req.body as Policy);
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: req.user?.id ?? 'system',
          action: 'policy.default_updated',
          entityType: 'policy',
          entityId: saved.id,
          meta: { version: saved.version },
          ip: req.ip,
        });
        res.json(saved);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/cohorts/:id/policy', noStore, authUser(ctx), async (req, res, next) => {
    try {
      const cohortId = String(req.params.id);
      const cohort = await ctx.db.cohort.findUnique({ where: { id: cohortId } });
      if (!cohort) throw new AppError(ErrorCode.NOT_FOUND, 'Cohort not found');
      if (req.user?.role !== 'admin' && cohort.ownerId !== req.user?.id) {
        throw new AppError(ErrorCode.FORBIDDEN, 'You do not own this cohort');
      }
      const result = await getEffectivePolicy(ctx.db, cohortId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/cohorts/:id/policy',
    noStore,
    authUser(ctx),
    validateBody(policySchema),
    async (req, res, next) => {
      try {
        const cohortId = String(req.params.id);
        const cohort = await ctx.db.cohort.findUnique({ where: { id: cohortId } });
        if (!cohort) throw new AppError(ErrorCode.NOT_FOUND, 'Cohort not found');
        if (!req.user) throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required');
        if (req.user.role !== 'admin' && cohort.ownerId !== req.user.id) {
          throw new AppError(ErrorCode.FORBIDDEN, 'You do not own this cohort');
        }
        const saved = await upsertPolicy(ctx.db, cohortId, req.body as Policy);
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: req.user.id,
          action: 'policy.cohort_updated',
          entityType: 'cohort',
          entityId: cohortId,
          meta: { version: saved.version },
          ip: req.ip,
        });
        res.json(saved);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
