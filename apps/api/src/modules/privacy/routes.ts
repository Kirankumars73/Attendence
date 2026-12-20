import { Router } from 'express';
import { ErrorCode } from '@presence/shared';
import type { AppContext } from '../../types.js';
import { AppError } from '../../lib/problem.js';
import { authUser, requireRole } from '../../middleware/authUser.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { assertCohortAccess } from '../cohorts/routes.js';

export function createPrivacyRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/privacy', noStore, authUser(ctx));

  router.get('/privacy/retention', requireRole('admin'), (_req, res) => {
    res.json({
      retentionSightingsDays: ctx.env.RETENTION_SIGHTINGS_DAYS,
      retentionRecordsMonths: ctx.env.RETENTION_RECORDS_MONTHS,
      enrollCodeTtlHours: ctx.env.ENROLL_CODE_TTL_HOURS,
    });
  });

  // Data-subject export (G4)
  router.get('/privacy/trainees/:id/export', async (req, res, next) => {
    try {
      const traineeId = String(req.params.id);
      const trainee = await ctx.db.trainee.findUnique({ where: { id: traineeId } });
      if (!trainee) throw new AppError(ErrorCode.NOT_FOUND, 'Trainee not found');
      await assertCohortAccess(ctx, trainee.cohortId, req.user);

      const [devices, attendanceRecords, intervals, sightingCount] = await Promise.all([
        ctx.db.device.findMany({
          where: { traineeId },
          select: {
            id: true,
            platform: true,
            osVersion: true,
            apiLevel: true,
            appVersion: true,
            modelLabel: true,
            status: true,
            consentVersion: true,
            consentedAt: true,
            createdAt: true,
            lastSeenAt: true,
          },
        }),
        ctx.db.attendanceRecord.findMany({ where: { traineeId } }),
        ctx.db.presenceInterval.findMany({ where: { traineeId } }),
        ctx.db.sighting.count({ where: { traineeId } }),
      ]);

      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'privacy.exported',
        entityType: 'trainee',
        entityId: traineeId,
        ip: req.ip,
      });

      res.json({
        exportedAt: ctx.clock.now().toISOString(),
        trainee,
        devices,
        sightingCount,
        attendanceRecords,
        intervals,
      });
    } catch (err) {
      next(err);
    }
  });

  // Data-subject erasure: anonymises PII and revokes devices while keeping aggregate counts (G4)
  router.post('/privacy/trainees/:id/erase', async (req, res, next) => {
    try {
      const traineeId = String(req.params.id);
      const trainee = await ctx.db.trainee.findUnique({ where: { id: traineeId } });
      if (!trainee) throw new AppError(ErrorCode.NOT_FOUND, 'Trainee not found');
      await assertCohortAccess(ctx, trainee.cohortId, req.user);
      const now = ctx.clock.now();

      await ctx.db.$transaction([
        ctx.db.trainee.update({
          where: { id: traineeId },
          data: {
            fullName: 'Erased Trainee',
            fullNameNormalized: 'erased trainee',
            email: null,
            externalId: `ERASED-${traineeId.slice(-8)}`,
            status: 'inactive',
            deactivatedAt: now,
          },
        }),
        ctx.db.device.updateMany({
          where: { traineeId },
          data: {
            status: 'revoked',
            revokedAt: now,
            revokedReason: 'data_erasure_request',
            modelLabel: null,
          },
        }),
        ctx.db.sighting.deleteMany({ where: { traineeId } }),
        ctx.db.deviceEvent.deleteMany({ where: { device: { traineeId } } }),
      ]);

      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'privacy.erased',
        entityType: 'trainee',
        entityId: traineeId,
        ip: req.ip,
      });

      res.json({ ok: true, erasedAt: now.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
