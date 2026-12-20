import { Router, type RequestHandler } from 'express';
import type { Prisma } from '@prisma/client';
import {
  ACTIVE_SESSION_LOOKAHEAD_MIN,
  CONSENT_VERSION,
  DEFAULT_POLICY,
  ErrorCode,
  ingestSightingBatchSchema,
  policySchema,
  resolveEffectiveScanIntervalS,
  slotFromMs,
  slotStartMs,
  verifyBeaconToken,
  verifyRelayCode,
  verifyRelayCodeRequestSchema,
  type IngestSightingBatchInput,
  type SightingItemResult,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { newId } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authDevice } from '../../middleware/authDevice.js';
import { validateBody } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { getEffectivePolicy } from '../policies/service.js';
import { recomputeSessionAttendance } from '../presence/service.js';

export function createSightingsRouter(ctx: AppContext, sightingsLimiter: RequestHandler): Router {
  const router = Router();

  // Active sessions for trainee device scan scheduler (C10)
  router.get('/device/active-sessions', noStore, authDevice(ctx), async (req, res, next) => {
    try {
      const dev = req.device;
      if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
      const nowMs = ctx.clock.nowMs();
      const lookahead = new Date(nowMs + ACTIVE_SESSION_LOOKAHEAD_MIN * 60 * 1000);
      const { policy } = await getEffectivePolicy(ctx.db, dev.cohortId);
      const padMs = policy.scanWindowPaddingMin * 60 * 1000;
      const effectiveIntervalS = resolveEffectiveScanIntervalS(policy, dev.preferredScanIntervalS);

      const sessions = await ctx.db.session.findMany({
        where: {
          cohortId: dev.cohortId,
          shortId: { not: null },
          OR: [
            { state: { in: ['live', 'paused'] } },
            {
              state: 'scheduled',
              scheduledStart: { lte: lookahead },
              scheduledEnd: { gte: new Date(nowMs) },
            },
          ],
        },
        orderBy: { scheduledStart: 'asc' },
      });

      res.json({
        serverTimeMs: nowMs,
        items: sessions.map((s) => {
          const baseStart = (s.startedAt ?? s.scheduledStart).getTime();
          const baseEnd = (s.endedAt ?? s.scheduledEnd).getTime();
          return {
            id: s.id,
            shortId: s.shortId,
            title: s.title,
            state: s.state,
            scanFrom: new Date(baseStart - padMs).toISOString(),
            scanUntil: new Date(baseEnd + padMs).toISOString(),
            scanIntervalS: effectiveIntervalS,
            requireRelayCode: policy.requireRelayCode,
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  // On-screen rotating relay-code check (v1, B2)
  router.post(
    '/device/relay-code',
    noStore,
    authDevice(ctx),
    sightingsLimiter,
    validateBody(verifyRelayCodeRequestSchema),
    async (req, res, next) => {
      try {
        const dev = req.device;
        if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
        if (dev.consentVersion !== CONSENT_VERSION) {
          throw new AppError(ErrorCode.CONSENT_REQUIRED, 'Current consent is required');
        }
        const body = req.body as { sessionShortId: string; code: string };
        const session = await ctx.db.session.findFirst({
          where: { shortId: body.sessionShortId, state: 'live' },
        });
        if (!session) {
          throw new AppError(ErrorCode.NOT_FOUND, 'No live session matches this beacon ID');
        }
        if (session.cohortId !== dev.cohortId) {
          throw new AppError(ErrorCode.NOT_IN_COHORT, 'Session does not belong to your cohort');
        }

        const secret = ctx.keys.deriveSessionSecretBytes(session.secretKeyVersion, session.id);
        const nowSlot = slotFromMs(ctx.clock.nowMs());
        const check = verifyRelayCode(secret, nowSlot, body.code, 1);
        if (!check.valid) {
          throw new AppError(
            ErrorCode.RELAY_CODE_INVALID,
            'Code did not match. Ask the trainer for the latest code shown on screen.',
          );
        }

        const now = ctx.clock.now();
        const existing = await ctx.db.attendanceRecord.findUnique({
          where: { sessionId_traineeId: { sessionId: session.id, traineeId: dev.traineeId } },
        });
        if (existing) {
          await ctx.db.attendanceRecord.update({
            where: { id: existing.id },
            data: { relayCodeVerifiedAt: now },
          });
        } else {
          await ctx.db.attendanceRecord.create({
            data: {
              id: newId(),
              sessionId: session.id,
              traineeId: dev.traineeId,
              status: 'absent',
              presentSeconds: 0,
              activeSeconds: 0,
              percent: 0,
              flags: [],
              relayCodeVerifiedAt: now,
            },
          });
        }
        await writeAudit(ctx.db, {
          actorType: 'device',
          actorId: dev.id,
          action: 'relay_code.verified',
          entityType: 'session',
          entityId: session.id,
          meta: { matchedSlot: check.matchedSlot },
          ip: req.ip,
        });
        ctx.liveBus.publish(session.id, 'snapshot_dirty', { traineeId: dev.traineeId });
        res.json({ verified: true, verifiedAt: now.toISOString() });
      } catch (err) {
        next(err);
      }
    },
  );

  // Batch sighting ingestion (B1, B4, B7, D6, E1, E2, E3)
  router.post(
    '/device/sightings',
    noStore,
    authDevice(ctx),
    sightingsLimiter,
    validateBody(ingestSightingBatchSchema),
    async (req, res, next) => {
      try {
        const dev = req.device;
        if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
        if (dev.consentVersion !== CONSENT_VERSION) {
          throw new AppError(
            ErrorCode.CONSENT_REQUIRED,
            'Please accept the current privacy consent before submitting sightings.',
          );
        }

        const body = req.body as IngestSightingBatchInput;
        const now = ctx.clock.now();
        const nowMs = now.getTime();
        const uniqueShortIds = [...new Set(body.items.map((i) => i.sessionShortId))];

        const candidateSessions = await ctx.db.session.findMany({
          where: {
            shortId: { in: uniqueShortIds },
            state: { in: ['live', 'paused', 'ended', 'finalized'] },
          },
          include: { pauses: true },
          orderBy: { startedAt: 'desc' },
        });

        const sessionsByShortId = new Map<string, (typeof candidateSessions)[number]>();
        for (const s of candidateSessions) {
          if (s.shortId && !sessionsByShortId.has(s.shortId)) {
            sessionsByShortId.set(s.shortId, s);
          }
        }

        const results: SightingItemResult[] = [];
        const toInsert: Prisma.SightingCreateManyInput[] = [];
        const dirtySessionIds = new Set<string>();
        const lateFinalizedSessionIds = new Set<string>();

        for (let index = 0; index < body.items.length; index += 1) {
          const item = body.items[index];
          if (!item) continue;

          const session = sessionsByShortId.get(item.sessionShortId);
          if (!session || !session.startedAt) {
            results.push({ index, status: 'rejected', reason: 'SESSION_NOT_FOUND' });
            continue;
          }
          if (session.cohortId !== dev.cohortId) {
            results.push({ index, status: 'rejected', reason: ErrorCode.NOT_IN_COHORT });
            continue;
          }

          const parsedPolicy = policySchema.safeParse(session.policySnapshot);
          const policy = parsedPolicy.success ? parsedPolicy.data : DEFAULT_POLICY;
          const slotTimeMs = slotStartMs(item.slot);

          // Lag check
          const maxLagMs = policy.maxUploadLagHours * 60 * 60 * 1000;
          if (nowMs - slotTimeMs > maxLagMs || slotTimeMs - nowMs > 60_000) {
            results.push({ index, status: 'rejected', reason: 'SLOT_OUT_OF_UPLOAD_WINDOW' });
            continue;
          }

          // Session slot bounds check (±1 slot tolerance, B7)
          const startSlot = slotFromMs(session.startedAt.getTime());
          const endSlot = slotFromMs((session.endedAt ?? now).getTime());
          if (item.slot < startSlot - 1 || item.slot > endSlot + 1) {
            results.push({ index, status: 'rejected', reason: 'SLOT_OUTSIDE_SESSION' });
            continue;
          }

          // Pause check (±1 slot tolerance, B1/D4)
          const insidePause = session.pauses.some((p) => {
            const pStart = slotFromMs(p.pausedAt.getTime()) + 1;
            const pEnd = slotFromMs((p.resumedAt ?? now).getTime()) - 1;
            return pEnd >= pStart && item.slot >= pStart && item.slot <= pEnd;
          });
          if (insidePause) {
            results.push({ index, status: 'rejected', reason: 'SLOT_INSIDE_PAUSE' });
            continue;
          }

          // Cryptographic token verification when verified=true (B1)
          if (item.verified) {
            if (!item.token) {
              results.push({ index, status: 'rejected', reason: 'MISSING_TOKEN' });
              continue;
            }
            const secret = ctx.keys.deriveSessionSecretBytes(session.secretKeyVersion, session.id);
            const valid = verifyBeaconToken(
              secret,
              item.slot,
              new Uint8Array(Buffer.from(item.token, 'hex')),
            );
            if (!valid) {
              results.push({ index, status: 'rejected', reason: 'INVALID_TOKEN' });
              continue;
            }
          }

          toInsert.push({
            sessionId: session.id,
            deviceId: dev.id,
            traineeId: dev.traineeId,
            slot: item.slot,
            slotTime: new Date(slotTimeMs),
            rssi: item.rssi ?? null,
            verified: item.verified,
            source: item.source,
            appState: item.appState,
            clientBatchId: body.clientBatchId,
            receivedAt: now,
          });
          dirtySessionIds.add(session.id);
          if (session.state === 'finalized' && item.verified) {
            lateFinalizedSessionIds.add(session.id);
          }
          results.push({ index, status: 'accepted' });
        }

        // Insert idempotently using skipDuplicates (ON DUPLICATE KEY no-op)
        if (toInsert.length > 0) {
          // Identify which items are already present so we can report accurate duplicate statuses
          const existingRows = await ctx.db.sighting.findMany({
            where: {
              deviceId: dev.id,
              sessionId: { in: [...dirtySessionIds] },
              slot: { in: toInsert.map((r) => r.slot) },
            },
            select: { sessionId: true, slot: true, source: true },
          });
          const existingSet = new Set(
            existingRows.map((r) => `${r.sessionId}:${r.slot}:${r.source}`),
          );

          const filteredInsert: Prisma.SightingCreateManyInput[] = [];
          let acceptedPtr = 0;
          for (const resItem of results) {
            if (resItem.status !== 'accepted') continue;
            const row = toInsert[acceptedPtr];
            acceptedPtr += 1;
            if (!row) continue;
            const key = `${row.sessionId}:${row.slot}:${row.source}`;
            if (existingSet.has(key)) {
              resItem.status = 'duplicate';
            } else {
              existingSet.add(key);
              filteredInsert.push(row);
            }
          }

          if (filteredInsert.length > 0) {
            await ctx.db.sighting.createMany({ data: filteredInsert, skipDuplicates: true });
          }

          await ctx.db.device.update({ where: { id: dev.id }, data: { lastSeenAt: now } });

          for (const sid of dirtySessionIds) {
            ctx.liveBus.publish(sid, 'snapshot_dirty', { traineeId: dev.traineeId });
          }

          // Recompute finalized sessions receiving late verified sightings (D6)
          for (const sid of lateFinalizedSessionIds) {
            await recomputeSessionAttendance(ctx, sid, {
              actorType: 'system',
              actorId: 'late_upload_recompute',
            });
          }
        }

        res.json({ results, serverTimeMs: nowMs });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
