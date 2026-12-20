import { Router, type RequestHandler } from 'express';
import { ErrorCode, issueEnrollmentCodeSchema, redeemEnrollmentCodeSchema } from '@presence/shared';
import type { AppContext } from '../../types.js';
import { pepperedSha256 } from '../../lib/hash.js';
import { generateEnrollmentCode, newId, randomOpaqueToken } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { assertCohortAccess } from '../cohorts/routes.js';

export function createEnrollmentRouter(ctx: AppContext, enrollLimiter: RequestHandler): Router {
  const router = Router();

  // Public single-use enrollment code redemption (A1, A2, A3, A7, A8)
  router.post(
    '/enroll/redeem',
    noStore,
    enrollLimiter,
    validateBody(redeemEnrollmentCodeSchema),
    async (req, res, next) => {
      try {
        // Prevent binding a phone that already holds an active credential (A8)
        const existingAuth = req.header('authorization');
        if (existingAuth?.startsWith('Device ')) {
          throw new AppError(
            ErrorCode.DEVICE_ALREADY_BOUND,
            'This phone is already bound to a trainee. Leave the programme first before redeeming a new code.',
          );
        }

        const body = req.body as {
          code: string;
          device: {
            platform: 'ios' | 'android';
            osVersion: string;
            apiLevel?: number;
            appVersion: string;
            modelLabel?: string;
          };
        };

        const codeHash = pepperedSha256(body.code, ctx.env.CODE_PEPPER);
        const now = ctx.clock.now();
        const record = await ctx.db.enrollmentCode.findUnique({
          where: { codeHash },
          include: {
            trainee: {
              include: { cohort: { select: { id: true, name: true } } },
            },
          },
        });

        if (!record) {
          throw new AppError(ErrorCode.ENROLL_CODE_INVALID, 'Invalid enrollment code');
        }
        if (record.redeemedAt !== null) {
          throw new AppError(ErrorCode.ENROLL_CODE_USED, 'Enrollment code has already been used');
        }
        if (record.expiresAt.getTime() <= now.getTime()) {
          throw new AppError(ErrorCode.ENROLL_CODE_EXPIRED, 'Enrollment code has expired');
        }
        if (record.trainee.status !== 'active') {
          throw new AppError(ErrorCode.TRAINEE_INACTIVE, 'Trainee is inactive');
        }

        const rawDeviceToken = randomOpaqueToken(32);
        const tokenHash = pepperedSha256(rawDeviceToken, ctx.env.DEVICE_TOKEN_PEPPER);
        const deviceId = newId();

        await ctx.db.$transaction(async (tx) => {
          // Enforce single active device per trainee (A7 / A6)
          await tx.device.updateMany({
            where: { traineeId: record.traineeId, status: 'active' },
            data: {
              status: 'revoked',
              revokedAt: now,
              revokedReason: record.revokeExisting ? 'reissued_code' : 'replaced_by_new_device',
            },
          });

          await tx.device.create({
            data: {
              id: deviceId,
              traineeId: record.traineeId,
              tokenHash,
              platform: body.device.platform,
              osVersion: body.device.osVersion,
              apiLevel: body.device.apiLevel ?? null,
              appVersion: body.device.appVersion,
              modelLabel: body.device.modelLabel ?? null,
              status: 'active',
            },
          });

          await tx.enrollmentCode.update({
            where: { id: record.id },
            data: { redeemedAt: now, redeemedDeviceId: deviceId },
          });

          await writeAudit(tx, {
            actorType: 'device',
            actorId: deviceId,
            action: 'enrollment.redeemed',
            entityType: 'trainee',
            entityId: record.traineeId,
            meta: {
              platform: body.device.platform,
              osVersion: body.device.osVersion,
              apiLevel: body.device.apiLevel ?? null,
              revokeExisting: record.revokeExisting,
            },
            ip: req.ip,
          });
        });

        res.status(201).json({
          deviceToken: rawDeviceToken,
          trainee: {
            id: record.trainee.id,
            name: record.trainee.fullName,
            externalId: record.trainee.externalId,
          },
          cohort: {
            id: record.trainee.cohort.id,
            name: record.trainee.cohort.name,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Issue or reissue enrollment code for a trainee (trainer/admin)
  router.post(
    '/trainees/:id/enrollment-code',
    noStore,
    authUser(ctx),
    validateBody(issueEnrollmentCodeSchema),
    async (req, res, next) => {
      try {
        const traineeId = String(req.params.id);
        const body = req.body as { revokeExisting: boolean };
        const trainee = await ctx.db.trainee.findUnique({ where: { id: traineeId } });
        if (!trainee) throw new AppError(ErrorCode.NOT_FOUND, 'Trainee not found');
        await assertCohortAccess(ctx, trainee.cohortId, req.user);
        if (trainee.status !== 'active') {
          throw new AppError(ErrorCode.TRAINEE_INACTIVE, 'Cannot issue code for inactive trainee');
        }

        const code = generateEnrollmentCode();
        const codeHash = pepperedSha256(code, ctx.env.CODE_PEPPER);
        const now = ctx.clock.now();
        const expiresAt = new Date(now.getTime() + ctx.env.ENROLL_CODE_TTL_HOURS * 60 * 60 * 1000);

        await ctx.db.$transaction(async (tx) => {
          if (body.revokeExisting) {
            await tx.device.updateMany({
              where: { traineeId, status: 'active' },
              data: { status: 'revoked', revokedAt: now, revokedReason: 'reissue_revoke_existing' },
            });
          }
          await tx.enrollmentCode.create({
            data: {
              id: newId(),
              traineeId,
              codeHash,
              expiresAt,
              revokeExisting: body.revokeExisting,
              createdBy: req.user?.id ?? 'system',
            },
          });
          await writeAudit(tx, {
            actorType: 'user',
            actorId: req.user?.id ?? 'system',
            action: body.revokeExisting ? 'enrollment.code_reissued' : 'enrollment.code_issued',
            entityType: 'trainee',
            entityId: traineeId,
            meta: { revokeExisting: body.revokeExisting },
            ip: req.ip,
          });
        });

        res.status(201).json({ code, expiresAt: expiresAt.toISOString() });
      } catch (err) {
        next(err);
      }
    },
  );

  // Printable enrollment code sheet (fresh codes generated in one atomic batch)
  router.get(
    '/cohorts/:id/enrollment-codes/sheet',
    noStore,
    authUser(ctx),
    async (req, res, next) => {
      try {
        const cohortId = String(req.params.id);
        const cohort = await assertCohortAccess(ctx, cohortId, req.user);
        const trainees = await ctx.db.trainee.findMany({
          where: { cohortId, status: 'active' },
          orderBy: { externalId: 'asc' },
          include: { devices: { where: { status: 'active' }, select: { id: true } } },
        });
        const now = ctx.clock.now();
        const expiresAt = new Date(now.getTime() + ctx.env.ENROLL_CODE_TTL_HOURS * 60 * 60 * 1000);
        const userId = req.user?.id ?? 'system';

        const sheet: Array<{
          traineeId: string;
          externalId: string;
          fullName: string;
          code: string;
          expiresAt: string;
        }> = [];

        await ctx.db.$transaction(async (tx) => {
          for (const t of trainees) {
            if (t.devices.length > 0) continue; // skip already enrolled
            const code = generateEnrollmentCode();
            const codeHash = pepperedSha256(code, ctx.env.CODE_PEPPER);
            await tx.enrollmentCode.create({
              data: {
                id: newId(),
                traineeId: t.id,
                codeHash,
                expiresAt,
                revokeExisting: false,
                createdBy: userId,
              },
            });
            sheet.push({
              traineeId: t.id,
              externalId: t.externalId,
              fullName: t.fullName,
              code,
              expiresAt: expiresAt.toISOString(),
            });
          }
          await writeAudit(tx, {
            actorType: 'user',
            actorId: userId,
            action: 'enrollment.sheet_generated',
            entityType: 'cohort',
            entityId: cohortId,
            meta: { count: sheet.length },
            ip: req.ip,
          });
        });

        res.json({
          cohort: { id: cohort.id, name: cohort.name },
          generatedAt: now.toISOString(),
          items: sheet,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
