import { Router } from 'express';
import multer from 'multer';
import { parse as parseCsv } from 'csv-parse/sync';
import {
  ErrorCode,
  MAX_CSV_UPLOAD_BYTES,
  looksLikeDuplicate,
  normalizeName,
  paginationQuerySchema,
  quickAddTraineeSchema,
  updateTraineeSchema,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { pepperedSha256 } from '../../lib/hash.js';
import { generateEnrollmentCode, newId } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { assertCohortAccess } from '../cohorts/routes.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CSV_UPLOAD_BYTES, files: 1 },
});

interface CsvRowReport {
  line: number;
  externalId: string;
  fullName: string;
  email: string | null;
  status: 'created' | 'duplicate' | 'invalid';
  reason?: string;
}

export function createTraineesRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(noStore, authUser(ctx));

  router.get(
    '/cohorts/:id/trainees',
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        const cohortId = String(req.params.id);
        await assertCohortAccess(ctx, cohortId, req.user);
        const limit = Number(req.query.limit ?? 50);
        const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
        const rows = await ctx.db.trainee.findMany({
          where: { cohortId },
          take: limit + 1,
          orderBy: { id: 'asc' },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          include: {
            devices: {
              where: { status: 'active' },
              select: {
                id: true,
                platform: true,
                osVersion: true,
                apiLevel: true,
                modelLabel: true,
                preferredScanIntervalS: true,
                lastSeenAt: true,
                lastHeartbeatAt: true,
                consentedAt: true,
              },
            },
          },
        });
        const hasMore = rows.length > limit;
        const items = hasMore ? rows.slice(0, limit) : rows;
        res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/cohorts/:id/trainees/import', upload.single('file'), async (req, res, next) => {
    try {
      const cohortId = String(req.params.id);
      await assertCohortAccess(ctx, cohortId, req.user);
      const dryRun = req.query.dryRun !== 'false';
      if (!req.file) {
        throw new AppError(ErrorCode.CSV_INVALID, 'Multipart file field "file" is required');
      }
      let records: Array<Record<string, string>>;
      try {
        records = parseCsv(req.file.buffer.toString('utf8'), {
          columns: true,
          skip_empty_lines: true,
          trim: true,
        }) as Array<Record<string, string>>;
      } catch {
        throw new AppError(ErrorCode.CSV_INVALID, 'Could not parse CSV file');
      }

      const existing = await ctx.db.trainee.findMany({
        where: { cohortId },
        select: { externalId: true, fullName: true },
      });
      const existingIds = new Set(existing.map((e) => e.externalId.toLowerCase()));
      const seenIds = new Set<string>();
      const report: CsvRowReport[] = [];
      const toCreate: Array<{ externalId: string; fullName: string; email: string | null }> = [];

      records.forEach((raw, idx) => {
        const line = idx + 2;
        const externalId = (raw.external_id ?? raw.externalId ?? '').trim();
        const fullName = (raw.full_name ?? raw.fullName ?? '').trim();
        const emailRaw = (raw.email ?? '').trim();
        const email = emailRaw.length > 0 ? emailRaw : null;

        if (!externalId || !fullName) {
          report.push({
            line,
            externalId,
            fullName,
            email,
            status: 'invalid',
            reason: 'external_id and full_name are required',
          });
          return;
        }
        const idKey = externalId.toLowerCase();
        if (existingIds.has(idKey) || seenIds.has(idKey)) {
          report.push({
            line,
            externalId,
            fullName,
            email,
            status: 'duplicate',
            reason: 'Duplicate external_id',
          });
          return;
        }
        const dupName = existing.some((e) => looksLikeDuplicate(e.fullName, fullName));
        seenIds.add(idKey);
        toCreate.push({ externalId, fullName, email });
        report.push({
          line,
          externalId,
          fullName,
          email,
          status: 'created',
          ...(dupName ? { reason: 'Warning: similar name already exists in cohort' } : {}),
        });
      });

      if (!dryRun && toCreate.length > 0) {
        await ctx.db.$transaction(
          toCreate.map((item) =>
            ctx.db.trainee.create({
              data: {
                id: newId(),
                cohortId,
                externalId: item.externalId,
                fullName: item.fullName,
                fullNameNormalized: normalizeName(item.fullName),
                email: item.email,
                status: 'active',
                source: 'import',
              },
            }),
          ),
        );
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: req.user?.id ?? 'system',
          action: 'roster.imported',
          entityType: 'cohort',
          entityId: cohortId,
          meta: { created: toCreate.length, totalRows: records.length },
          ip: req.ip,
        });
      }

      res.json({
        dryRun,
        summary: {
          total: report.length,
          created: report.filter((r) => r.status === 'created').length,
          duplicate: report.filter((r) => r.status === 'duplicate').length,
          invalid: report.filter((r) => r.status === 'invalid').length,
        },
        rows: report,
      });
    } catch (err) {
      next(err);
    }
  });

  // Quick-add walk-in trainee + enrollment code in one step (A5)
  router.post(
    '/cohorts/:id/trainees',
    validateBody(quickAddTraineeSchema),
    async (req, res, next) => {
      try {
        const cohortId = String(req.params.id);
        await assertCohortAccess(ctx, cohortId, req.user);
        const body = req.body as { externalId: string; fullName: string; email?: string | null };
        const existing = await ctx.db.trainee.findUnique({
          where: { cohortId_externalId: { cohortId, externalId: body.externalId } },
        });
        if (existing) {
          throw new AppError(
            ErrorCode.DUPLICATE_EXTERNAL_ID,
            'External ID already exists in this cohort',
          );
        }
        const traineeId = newId();
        const code = generateEnrollmentCode();
        const codeHash = pepperedSha256(code, ctx.env.CODE_PEPPER);
        const expiresAt = new Date(
          ctx.clock.nowMs() + ctx.env.ENROLL_CODE_TTL_HOURS * 60 * 60 * 1000,
        );
        const userId = req.user?.id ?? 'system';

        const trainee = await ctx.db.$transaction(async (tx) => {
          const created = await tx.trainee.create({
            data: {
              id: traineeId,
              cohortId,
              externalId: body.externalId,
              fullName: body.fullName,
              fullNameNormalized: normalizeName(body.fullName),
              email: body.email ?? null,
              status: 'active',
              source: 'quick_add',
            },
          });
          await tx.enrollmentCode.create({
            data: {
              id: newId(),
              traineeId: created.id,
              codeHash,
              expiresAt,
              revokeExisting: false,
              createdBy: userId,
            },
          });
          await writeAudit(tx, {
            actorType: 'user',
            actorId: userId,
            action: 'trainee.quick_added',
            entityType: 'trainee',
            entityId: created.id,
            meta: { cohortId },
            ip: req.ip,
          });
          return created;
        });

        res.status(201).json({
          trainee,
          enrollmentCode: { code, expiresAt: expiresAt.toISOString() },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch('/trainees/:id', validateBody(updateTraineeSchema), async (req, res, next) => {
    try {
      const traineeId = String(req.params.id);
      const trainee = await ctx.db.trainee.findUnique({ where: { id: traineeId } });
      if (!trainee) throw new AppError(ErrorCode.NOT_FOUND, 'Trainee not found');
      await assertCohortAccess(ctx, trainee.cohortId, req.user);
      const body = req.body as { fullName?: string; email?: string | null };
      const updated = await ctx.db.trainee.update({
        where: { id: traineeId },
        data: {
          ...(body.fullName !== undefined
            ? { fullName: body.fullName, fullNameNormalized: normalizeName(body.fullName) }
            : {}),
          ...(body.email !== undefined ? { email: body.email } : {}),
        },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'trainee.updated',
        entityType: 'trainee',
        entityId: traineeId,
        ip: req.ip,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.post('/trainees/:id/deactivate', async (req, res, next) => {
    try {
      const traineeId = String(req.params.id);
      const trainee = await ctx.db.trainee.findUnique({ where: { id: traineeId } });
      if (!trainee) throw new AppError(ErrorCode.NOT_FOUND, 'Trainee not found');
      await assertCohortAccess(ctx, trainee.cohortId, req.user);
      const now = ctx.clock.now();
      await ctx.db.$transaction([
        ctx.db.trainee.update({
          where: { id: traineeId },
          data: { status: 'inactive', deactivatedAt: now },
        }),
        ctx.db.device.updateMany({
          where: { traineeId, status: 'active' },
          data: { status: 'revoked', revokedAt: now, revokedReason: 'trainee_deactivated' },
        }),
      ]);
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'trainee.deactivated',
        entityType: 'trainee',
        entityId: traineeId,
        ip: req.ip,
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
