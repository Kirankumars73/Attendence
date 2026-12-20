import { Router } from 'express';
import {
  ErrorCode,
  cohortSummaryQuerySchema,
  createCohortSchema,
  paginationQuerySchema,
  toCsvRow,
  updateCohortSchema,
} from '@presence/shared';
import type { AppContext, AuthenticatedUser } from '../../types.js';
import { newId } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';

export async function assertCohortAccess(
  ctx: AppContext,
  cohortId: string,
  user: AuthenticatedUser | undefined,
) {
  if (!user) throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required');
  const cohort = await ctx.db.cohort.findUnique({ where: { id: cohortId } });
  if (!cohort) throw new AppError(ErrorCode.NOT_FOUND, 'Cohort not found');
  if (user.role !== 'admin' && cohort.ownerId !== user.id) {
    throw new AppError(ErrorCode.FORBIDDEN, 'You do not have access to this cohort');
  }
  return cohort;
}

export function createCohortsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/cohorts', noStore, authUser(ctx));

  router.get('/cohorts', validateQuery(paginationQuerySchema), async (req, res, next) => {
    try {
      const limit = Number(req.query.limit ?? 50);
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
      const where = req.user?.role === 'admin' || !req.user ? {} : { ownerId: req.user.id };
      const rows = await ctx.db.cohort.findMany({
        where,
        take: limit + 1,
        orderBy: { id: 'desc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { _count: { select: { trainees: true, sessions: true } } },
      });
      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
    } catch (err) {
      next(err);
    }
  });

  router.post('/cohorts', validateBody(createCohortSchema), async (req, res, next) => {
    try {
      const body = req.body as { name: string; timezone: string };
      const ownerId = req.user?.id;
      if (!ownerId) throw new AppError(ErrorCode.UNAUTHORIZED, 'Authentication required');
      const cohort = await ctx.db.cohort.create({
        data: {
          id: newId(),
          name: body.name,
          timezone: body.timezone,
          ownerId,
          status: 'active',
        },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: ownerId,
        action: 'cohort.created',
        entityType: 'cohort',
        entityId: cohort.id,
        meta: { timezone: cohort.timezone },
        ip: req.ip,
      });
      res.status(201).json(cohort);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/cohorts/:id', validateBody(updateCohortSchema), async (req, res, next) => {
    try {
      const cohortId = String(req.params.id);
      await assertCohortAccess(ctx, cohortId, req.user);
      const body = req.body as {
        name?: string;
        timezone?: string;
        status?: 'active' | 'archived';
        ownerId?: string;
      };
      if (body.ownerId !== undefined && req.user?.role !== 'admin') {
        throw new AppError(ErrorCode.FORBIDDEN, 'Only admins can reassign cohort ownership');
      }
      const updated = await ctx.db.cohort.update({
        where: { id: cohortId },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.ownerId !== undefined ? { ownerId: body.ownerId } : {}),
        },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'cohort.updated',
        entityType: 'cohort',
        entityId: cohortId,
        meta: body as Record<string, unknown>,
        ip: req.ip,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  async function buildSummary(cohortId: string, from?: string, to?: string) {
    const sessions = await ctx.db.session.findMany({
      where: {
        cohortId,
        state: { in: ['ended', 'finalized'] },
        ...(from ? { startedAt: { gte: new Date(from) } } : {}),
        ...(to ? { endedAt: { lte: new Date(to) } } : {}),
      },
      select: { id: true },
    });
    const sessionIds = sessions.map((s) => s.id);
    const trainees = await ctx.db.trainee.findMany({
      where: { cohortId },
      orderBy: { externalId: 'asc' },
    });
    const records = sessionIds.length
      ? await ctx.db.attendanceRecord.findMany({
          where: { sessionId: { in: sessionIds } },
        })
      : [];

    const byTrainee = new Map<string, typeof records>();
    for (const r of records) {
      const list = byTrainee.get(r.traineeId) ?? [];
      list.push(r);
      byTrainee.set(r.traineeId, list);
    }

    return {
      cohortId,
      sessionCount: sessionIds.length,
      trainees: trainees.map((t) => {
        const list = byTrainee.get(t.id) ?? [];
        const attended = list.filter(
          (r) =>
            (r.overrideStatus ?? r.status) === 'present' ||
            (r.overrideStatus ?? r.status) === 'partial',
        ).length;
        const lateCount = list.filter((r) =>
          Array.isArray(r.flags) ? r.flags.includes('late') : false,
        ).length;
        const avgPercent =
          list.length > 0
            ? Math.round(
                (list.reduce((acc, r) => acc + Number(r.percent), 0) / list.length) * 100,
              ) / 100
            : 0;
        return {
          traineeId: t.id,
          externalId: t.externalId,
          fullName: t.fullName,
          status: t.status,
          sessionsRecorded: list.length,
          sessionsAttended: attended,
          lateCount,
          avgPercent,
        };
      }),
    };
  }

  router.get(
    '/cohorts/:id/summary',
    validateQuery(cohortSummaryQuerySchema),
    async (req, res, next) => {
      try {
        const cohortId = String(req.params.id);
        await assertCohortAccess(ctx, cohortId, req.user);
        const from = typeof req.query.from === 'string' ? req.query.from : undefined;
        const to = typeof req.query.to === 'string' ? req.query.to : undefined;
        res.json(await buildSummary(cohortId, from, to));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/cohorts/:id/export.csv',
    validateQuery(cohortSummaryQuerySchema),
    async (req, res, next) => {
      try {
        const cohortId = String(req.params.id);
        await assertCohortAccess(ctx, cohortId, req.user);
        const from = typeof req.query.from === 'string' ? req.query.from : undefined;
        const to = typeof req.query.to === 'string' ? req.query.to : undefined;
        const summary = await buildSummary(cohortId, from, to);
        const lines = [
          toCsvRow([
            'External ID',
            'Full Name',
            'Status',
            'Sessions Recorded',
            'Sessions Attended',
            'Late Count',
            'Average Percent',
          ]),
          ...summary.trainees.map((t) =>
            toCsvRow([
              t.externalId,
              t.fullName,
              t.status,
              t.sessionsRecorded,
              t.sessionsAttended,
              t.lateCount,
              t.avgPercent.toFixed(2),
            ]),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="cohort-${cohortId}-summary.csv"`,
        );
        res.send(lines.join('\r\n') + '\r\n');
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
