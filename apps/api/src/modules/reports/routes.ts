import { Router } from 'express';
import {
  ErrorCode,
  manualOverrideSchema,
  recomputeSessionSchema,
  toCsvRow,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { assertCohortAccess } from '../cohorts/routes.js';
import { getEffectivePolicy } from '../policies/service.js';
import { recomputeSessionAttendance } from '../presence/service.js';

export function createReportsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(noStore, authUser(ctx));

  async function buildSessionReport(sessionId: string, user: Express.Request['user']) {
    const session = await ctx.db.session.findUnique({
      where: { id: sessionId },
      include: {
        cohort: { select: { id: true, name: true, timezone: true } },
        breaks: { orderBy: { startsAt: 'asc' } },
        pauses: { orderBy: { pausedAt: 'asc' } },
        outages: { orderBy: { startsAt: 'asc' } },
      },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');
    await assertCohortAccess(ctx, session.cohortId, user);

    const records = await ctx.db.attendanceRecord.findMany({
      where: { sessionId },
      include: {
        trainee: { select: { id: true, externalId: true, fullName: true, status: true } },
      },
      orderBy: { trainee: { externalId: 'asc' } },
    });

    const intervals = await ctx.db.presenceInterval.findMany({
      where: { sessionId },
      orderBy: { startsAt: 'asc' },
    });
    const ivByTrainee = new Map<string, typeof intervals>();
    for (const iv of intervals) {
      const list = ivByTrainee.get(iv.traineeId) ?? [];
      list.push(iv);
      ivByTrainee.set(iv.traineeId, list);
    }

    return {
      session: {
        id: session.id,
        title: session.title,
        state: session.state,
        provisional: session.state !== 'finalized',
        startedAt: session.startedAt?.toISOString() ?? null,
        endedAt: session.endedAt?.toISOString() ?? null,
        finalizedAt: session.finalizedAt?.toISOString() ?? null,
        cohort: session.cohort,
        breaks: session.breaks,
        pauses: session.pauses,
        outages: session.outages,
      },
      records: records.map((r) => ({
        traineeId: r.traineeId,
        externalId: r.trainee.externalId,
        fullName: r.trainee.fullName,
        computedStatus: r.status,
        overrideStatus: r.overrideStatus,
        effectiveStatus: r.overrideStatus ?? r.status,
        overrideReason: r.overrideReason,
        presentSeconds: Number(r.presentSeconds),
        activeSeconds: Number(r.activeSeconds),
        percent: Number(r.percent),
        firstSeenAt: r.firstSeenAt?.toISOString() ?? null,
        lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
        flags: r.flags,
        relayCodeVerified: r.relayCodeVerifiedAt !== null,
        computedVersion: r.computedVersion,
        intervals: (ivByTrainee.get(r.traineeId) ?? []).map((iv) => ({
          startsAt: iv.startsAt.toISOString(),
          endsAt: iv.endsAt.toISOString(),
          sightingCount: iv.sightingCount,
          rssiMedian: iv.rssiMedian !== null ? Number(iv.rssiMedian) : null,
        })),
      })),
    };
  }

  router.get('/sessions/:id/report', async (req, res, next) => {
    try {
      res.json(await buildSessionReport(String(req.params.id), req.user));
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions/:id/export.csv', async (req, res, next) => {
    try {
      const report = await buildSessionReport(String(req.params.id), req.user);
      const lines = [
        toCsvRow([
          'External ID',
          'Full Name',
          'Effective Status',
          'Computed Status',
          'Override Status',
          'Override Reason',
          'Percent',
          'Present Seconds',
          'Active Seconds',
          'Relay Verified',
          'Flags',
        ]),
        ...report.records.map((r) =>
          toCsvRow([
            r.externalId,
            r.fullName,
            r.effectiveStatus,
            r.computedStatus,
            r.overrideStatus ?? '',
            r.overrideReason ?? '',
            r.percent.toFixed(2),
            r.presentSeconds.toFixed(2),
            r.activeSeconds.toFixed(2),
            r.relayCodeVerified ? 'yes' : 'no',
            Array.isArray(r.flags) ? r.flags.join('|') : '',
          ]),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="session-${report.session.id}.csv"`,
      );
      res.send(lines.join('\r\n') + '\r\n');
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/sessions/:id/recompute',
    validateBody(recomputeSessionSchema),
    async (req, res, next) => {
      try {
        const sessionId = String(req.params.id);
        const session = await ctx.db.session.findUnique({ where: { id: sessionId } });
        if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');
        await assertCohortAccess(ctx, session.cohortId, req.user);
        const body = req.body as { useCurrentCohortPolicy: boolean };
        const policyOverride = body.useCurrentCohortPolicy
          ? (await getEffectivePolicy(ctx.db, session.cohortId)).policy
          : undefined;
        const result = await recomputeSessionAttendance(ctx, sessionId, {
          ...(policyOverride ? { policyOverride } : {}),
          actorType: 'user',
          actorId: req.user?.id ?? 'system',
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Manual override (D7) — reason mandatory, audited, preserved across recompute
  router.post(
    '/sessions/:id/attendance/:traineeId/override',
    validateBody(manualOverrideSchema),
    async (req, res, next) => {
      try {
        const sessionId = String(req.params.id);
        const traineeId = String(req.params.traineeId);
        const session = await ctx.db.session.findUnique({ where: { id: sessionId } });
        if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');
        await assertCohortAccess(ctx, session.cohortId, req.user);

        const body = req.body as {
          status: 'present' | 'partial' | 'absent' | 'excused';
          reason: string;
        };
        const record = await ctx.db.attendanceRecord.findUnique({
          where: { sessionId_traineeId: { sessionId, traineeId } },
        });
        if (!record) {
          throw new AppError(ErrorCode.NOT_FOUND, 'Attendance record not found for trainee');
        }
        const now = ctx.clock.now();
        const updated = await ctx.db.attendanceRecord.update({
          where: { id: record.id },
          data: {
            overrideStatus: body.status,
            overrideReason: body.reason,
            overriddenBy: req.user?.id ?? null,
            overriddenAt: now,
          },
        });
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: req.user?.id ?? 'system',
          action: 'attendance.overridden',
          entityType: 'attendance_record',
          entityId: record.id,
          meta: {
            previousEffective: record.overrideStatus ?? record.status,
            newOverride: body.status,
            reason: body.reason,
          },
          ip: req.ip,
        });
        res.json({
          id: updated.id,
          computedStatus: updated.status,
          overrideStatus: updated.overrideStatus,
          effectiveStatus: updated.overrideStatus ?? updated.status,
          overrideReason: updated.overrideReason,
          overriddenAt: updated.overriddenAt?.toISOString() ?? null,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
