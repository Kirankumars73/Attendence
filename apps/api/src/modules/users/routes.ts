import { Router } from 'express';
import {
  ErrorCode,
  createTrainerSchema,
  paginationQuerySchema,
  updateTrainerSchema,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { hashPassword } from '../../lib/hash.js';
import { newId } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authUser, requireRole } from '../../middleware/authUser.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';

export function createUsersRouter(ctx: AppContext): Router {
  const router = Router();

  router.use('/trainers', noStore, authUser(ctx), requireRole('admin'));

  router.get('/trainers', validateQuery(paginationQuerySchema), async (req, res, next) => {
    try {
      const limit = Number(req.query.limit ?? 50);
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
      const rows = await ctx.db.user.findMany({
        where: { role: 'trainer' },
        take: limit + 1,
        orderBy: { id: 'asc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          status: true,
          createdAt: true,
          lastLoginAt: true,
        },
      });
      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
    } catch (err) {
      next(err);
    }
  });

  router.post('/trainers', validateBody(createTrainerSchema), async (req, res, next) => {
    try {
      const body = req.body as { email: string; name: string; password: string };
      const email = body.email.toLowerCase();
      const exists = await ctx.db.user.findUnique({ where: { email } });
      if (exists) {
        throw new AppError(ErrorCode.CONFLICT, 'A user with this email already exists');
      }
      const passwordHash = await hashPassword(body.password);
      const trainer = await ctx.db.user.create({
        data: {
          id: newId(),
          email,
          name: body.name,
          passwordHash,
          role: 'trainer',
          status: 'active',
        },
        select: { id: true, email: true, name: true, role: true, status: true, createdAt: true },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'trainer.created',
        entityType: 'user',
        entityId: trainer.id,
        ip: req.ip,
      });
      res.status(201).json(trainer);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/trainers/:id', validateBody(updateTrainerSchema), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const body = req.body as { name?: string; email?: string };
      const updated = await ctx.db.user.update({
        where: { id, role: 'trainer' },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.email !== undefined ? { email: body.email.toLowerCase() } : {}),
        },
        select: { id: true, email: true, name: true, role: true, status: true, createdAt: true },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'trainer.updated',
        entityType: 'user',
        entityId: id,
        ip: req.ip,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.post('/trainers/:id/disable', async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const now = ctx.clock.now();
      await ctx.db.$transaction([
        ctx.db.user.update({
          where: { id, role: 'trainer' },
          data: { status: 'disabled' },
        }),
        ctx.db.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: now },
        }),
      ]);
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'trainer.disabled',
        entityType: 'user',
        entityId: id,
        ip: req.ip,
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
