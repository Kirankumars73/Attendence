import { Router } from 'express';
import { paginationQuerySchema } from '@presence/shared';
import type { AppContext } from '../../types.js';
import { authUser, requireRole } from '../../middleware/authUser.js';
import { validateQuery } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';

export function createAuditRouter(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/audit',
    noStore,
    authUser(ctx),
    requireRole('admin'),
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        const limit = Number(req.query.limit ?? 50);
        const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
        const rows = await ctx.db.auditLog.findMany({
          take: limit + 1,
          orderBy: { id: 'desc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        const hasMore = rows.length > limit;
        const items = hasMore ? rows.slice(0, limit) : rows;
        const nextCursor = hasMore ? (items[items.length - 1]?.id ?? null) : null;
        res.json({ items, nextCursor });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
