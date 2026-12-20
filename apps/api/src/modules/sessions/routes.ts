import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import {
  ErrorCode,
  REOPEN_WINDOW_MIN,
  addBreakSchema,
  addManualOutageSchema,
  beaconHeartbeatSchema,
  beaconTakeoverSchema,
  computeRelayCode,
  createSessionSchema,
  paginationQuerySchema,
  slotFromMs,
  startSessionSchema,
  updateSessionSchema,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { newId, randomOpaqueToken, randomShortIdHex } from '../../lib/ids.js';
import { safeEqualHex, sha256Hex } from '../../lib/hash.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { assertCohortAccess } from '../cohorts/routes.js';
import { getEffectivePolicy } from '../policies/service.js';
import { recomputeSessionAttendance } from '../presence/service.js';

export function createSessionsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/sessions', noStore, authUser(ctx));

  async function loadSessionWithAccess(sessionId: string, user: Express.Request['user']) {
    const session = await ctx.db.session.findUnique({
      where: { id: sessionId },
      include: {
        cohort: true,
        breaks: { orderBy: { startsAt: 'asc' } },
        pauses: { orderBy: { pausedAt: 'asc' } },
        outages: { orderBy: { startsAt: 'asc' } },
      },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');
    await assertCohortAccess(ctx, session.cohortId, user);
    return session;
  }

  async function allocateUniqueShortId(): Promise<string> {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const candidate = randomShortIdHex();
      const collision = await ctx.db.session.findFirst({
        where: { shortId: candidate, state: { in: ['live', 'paused'] } },
        select: { id: true },
      });
      if (!collision) return candidate;
    }
    throw new AppError(ErrorCode.SHORT_ID_EXHAUSTED, 'Could not allocate unique beacon shortId');
  }

  router.get('/sessions', validateQuery(paginationQuerySchema), async (req, res, next) => {
    try {
      const limit = Number(req.query.limit ?? 50);
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
      const where =
        req.user?.role === 'admin' || !req.user ? {} : { cohort: { ownerId: req.user.id } };
      const rows = await ctx.db.session.findMany({
        where,
        take: limit + 1,
        orderBy: { scheduledStart: 'desc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: {
          cohort: { select: { id: true, name: true, timezone: true } },
          _count: { select: { sightings: true, attendanceRecords: true } },
        },
      });
      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      res.json({ items, nextCursor: hasMore ? (items[items.length - 1]?.id ?? null) : null });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions', validateBody(createSessionSchema), async (req, res, next) => {
    try {
      const body = req.body as {
        cohortId: string;
        title: string;
        scheduledStart: string;
        scheduledEnd: string;
      };
      await assertCohortAccess(ctx, body.cohortId, req.user);
      const start = new Date(body.scheduledStart);
      const end = new Date(body.scheduledEnd);

      // Warn on overlapping sessions in same cohort (D11)
      const overlapping = await ctx.db.session.count({
        where: {
          cohortId: body.cohortId,
          state: { in: ['scheduled', 'live', 'paused'] },
          scheduledStart: { lt: end },
          scheduledEnd: { gt: start },
        },
      });

      const session = await ctx.db.session.create({
        data: {
          id: newId(),
          cohortId: body.cohortId,
          trainerId: req.user?.id ?? 'system',
          title: body.title,
          scheduledStart: start,
          scheduledEnd: end,
          state: 'scheduled',
          secretKeyVersion: ctx.keys.activeVersion,
        },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.created',
        entityType: 'session',
        entityId: session.id,
        meta: { overlappingCount: overlapping },
        ip: req.ip,
      });
      res.status(201).json({
        ...session,
        warnings: overlapping > 0 ? ['OVERLAPPING_SESSION_IN_COHORT'] : [],
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions/:id', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      const { beaconHostTokenHash: _drop, ...safeSession } = session;
      const traineeCount = await ctx.db.trainee.count({
        where: { cohortId: session.cohortId, status: 'active' },
      });
      // If session is live, expose current rotating on-screen relay code to owner/admin (B2)
      let currentRelayCode: { code: string; slot: number } | null = null;
      if (session.state === 'live' && session.shortId) {
        const secret = ctx.keys.deriveSessionSecretBytes(session.secretKeyVersion, session.id);
        const slot = slotFromMs(ctx.clock.nowMs());
        currentRelayCode = { code: computeRelayCode(secret, slot), slot };
      }
      res.json({ ...safeSession, traineeCount, currentRelayCode });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/sessions/:id', validateBody(updateSessionSchema), async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'scheduled') {
        throw new AppError(
          ErrorCode.SESSION_INVALID_STATE,
          'Only scheduled sessions can be edited',
        );
      }
      const body = req.body as { title?: string; scheduledStart?: string; scheduledEnd?: string };
      const updated = await ctx.db.session.update({
        where: { id: session.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.scheduledStart !== undefined
            ? { scheduledStart: new Date(body.scheduledStart) }
            : {}),
          ...(body.scheduledEnd !== undefined ? { scheduledEnd: new Date(body.scheduledEnd) } : {}),
        },
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:id/start', validateBody(startSessionSchema), async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'scheduled') {
        throw new AppError(
          ErrorCode.SESSION_INVALID_STATE,
          `Cannot start session in state ${session.state}`,
        );
      }
      const body = req.body as { beaconDeviceLabel?: string; platform?: 'android' | 'ios' };
      // iOS cannot host a beacon in v1 (B12)
      if (body.platform === 'ios') {
        throw new AppError(
          ErrorCode.BEACON_UNSUPPORTED_PLATFORM,
          'iOS cannot host a BLE beacon in v1. Use an Android device as the beacon host.',
        );
      }

      const shortId = await allocateUniqueShortId();
      const hostToken = randomOpaqueToken(24);
      const hostTokenHash = sha256Hex(hostToken);
      const { policy } = await getEffectivePolicy(ctx.db, session.cohortId);
      const now = ctx.clock.now();

      const updated = await ctx.db.session.update({
        where: { id: session.id },
        data: {
          state: 'live',
          startedAt: now,
          shortId,
          secretKeyVersion: ctx.keys.activeVersion,
          policySnapshot: policy as unknown as Prisma.InputJsonValue,
          beaconLastHeartbeatAt: now,
          beaconDeviceLabel: body.beaconDeviceLabel ?? null,
          beaconHostTokenHash: hostTokenHash,
        },
      });

      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.started',
        entityType: 'session',
        entityId: session.id,
        meta: { shortId, keyVersion: updated.secretKeyVersion },
        ip: req.ip,
      });

      ctx.liveBus.publish(session.id, 'session_state', { state: 'live' });

      // Return derived session secret ONLY to session owner/admin over TLS (G2)
      const sessionSecretBase64 = ctx.keys.deriveSessionSecretBase64(
        updated.secretKeyVersion,
        updated.id,
      );
      const { beaconHostTokenHash: _drop, ...safeSession } = updated;
      res.json({
        session: safeSession,
        beacon: {
          shortId,
          secretKeyVersion: updated.secretKeyVersion,
          sessionSecretBase64,
          hostToken,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Beacon takeover (B13): moves beacon hosting to another Android device mid-session
  router.post(
    '/sessions/:id/beacon/takeover',
    validateBody(beaconTakeoverSchema),
    async (req, res, next) => {
      try {
        const session = await loadSessionWithAccess(String(req.params.id), req.user);
        if (session.state !== 'live' && session.state !== 'paused') {
          throw new AppError(
            ErrorCode.SESSION_INVALID_STATE,
            `Cannot take over beacon in state ${session.state}`,
          );
        }
        const body = req.body as { beaconDeviceLabel?: string; platform?: 'android' | 'ios' };
        if (body.platform === 'ios') {
          throw new AppError(
            ErrorCode.BEACON_UNSUPPORTED_PLATFORM,
            'iOS cannot host a BLE beacon in v1. Use an Android device as the beacon host.',
          );
        }
        const hostToken = randomOpaqueToken(24);
        const hostTokenHash = sha256Hex(hostToken);
        await ctx.db.session.update({
          where: { id: session.id },
          data: {
            beaconHostTokenHash: hostTokenHash,
            beaconDeviceLabel: body.beaconDeviceLabel ?? null,
            beaconLastHeartbeatAt: ctx.clock.now(),
          },
        });
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: req.user?.id ?? 'system',
          action: 'beacon.takeover',
          entityType: 'session',
          entityId: session.id,
          meta: { beaconDeviceLabel: body.beaconDeviceLabel ?? null },
          ip: req.ip,
        });
        ctx.liveBus.publish(session.id, 'beacon_status', { takenOver: true });

        res.json({
          shortId: session.shortId,
          secretKeyVersion: session.secretKeyVersion,
          sessionSecretBase64: ctx.keys.deriveSessionSecretBase64(
            session.secretKeyVersion,
            session.id,
          ),
          hostToken,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Beacon heartbeat from trainer host (B6, B13)
  router.post(
    '/sessions/:id/beacon/heartbeat',
    validateBody(beaconHeartbeatSchema),
    async (req, res, next) => {
      try {
        const session = await loadSessionWithAccess(String(req.params.id), req.user);
        const body = req.body as {
          advertising: boolean;
          lastSlot: number | null;
          batteryPct?: number;
          errors: string[];
          hostToken?: string;
        };

        // Check if this host has been superseded by a takeover (B13)
        let superseded = false;
        if (session.beaconHostTokenHash && body.hostToken) {
          const incomingHash = sha256Hex(body.hostToken);
          superseded = !safeEqualHex(session.beaconHostTokenHash, incomingHash);
        }

        const now = ctx.clock.now();
        if (!superseded) {
          await ctx.db.$transaction([
            ctx.db.beaconHeartbeat.create({
              data: {
                id: newId(),
                sessionId: session.id,
                at: now,
                advertising: body.advertising,
                lastSlot: body.lastSlot,
                batteryPct: body.batteryPct ?? null,
                errors: body.errors as Prisma.InputJsonValue,
              },
            }),
            ctx.db.session.update({
              where: { id: session.id },
              data: { beaconLastHeartbeatAt: now },
            }),
          ]);
          ctx.liveBus.publish(session.id, 'beacon_status', {
            advertising: body.advertising,
            lastSlot: body.lastSlot,
            batteryPct: body.batteryPct ?? null,
          });
        }

        res.json({ ok: true, superseded, serverTimeMs: now.getTime() });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/sessions/:id/pause', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'live') {
        throw new AppError(ErrorCode.SESSION_INVALID_STATE, 'Only live sessions can be paused');
      }
      const now = ctx.clock.now();
      await ctx.db.$transaction([
        ctx.db.session.update({ where: { id: session.id }, data: { state: 'paused' } }),
        ctx.db.sessionPause.create({ data: { id: newId(), sessionId: session.id, pausedAt: now } }),
      ]);
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.paused',
        entityType: 'session',
        entityId: session.id,
        ip: req.ip,
      });
      ctx.liveBus.publish(session.id, 'session_state', { state: 'paused' });
      res.json({ state: 'paused', pausedAt: now.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:id/resume', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'paused') {
        throw new AppError(ErrorCode.SESSION_INVALID_STATE, 'Only paused sessions can be resumed');
      }
      const now = ctx.clock.now();
      const openPause = await ctx.db.sessionPause.findFirst({
        where: { sessionId: session.id, resumedAt: null },
        orderBy: { pausedAt: 'desc' },
      });
      await ctx.db.$transaction([
        ctx.db.session.update({ where: { id: session.id }, data: { state: 'live' } }),
        ...(openPause
          ? [
              ctx.db.sessionPause.update({
                where: { id: openPause.id },
                data: { resumedAt: now },
              }),
            ]
          : []),
      ]);
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.resumed',
        entityType: 'session',
        entityId: session.id,
        ip: req.ip,
      });
      ctx.liveBus.publish(session.id, 'session_state', { state: 'live' });
      res.json({ state: 'live', resumedAt: now.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:id/end', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'live' && session.state !== 'paused') {
        throw new AppError(
          ErrorCode.SESSION_INVALID_STATE,
          'Only live or paused sessions can be ended',
        );
      }
      const now = ctx.clock.now();
      const openPause = await ctx.db.sessionPause.findFirst({
        where: { sessionId: session.id, resumedAt: null },
        orderBy: { pausedAt: 'desc' },
      });
      await ctx.db.$transaction([
        ctx.db.session.update({
          where: { id: session.id },
          data: { state: 'ended', endedAt: now },
        }),
        ...(openPause
          ? [
              ctx.db.sessionPause.update({
                where: { id: openPause.id },
                data: { resumedAt: now },
              }),
            ]
          : []),
      ]);
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.ended',
        entityType: 'session',
        entityId: session.id,
        ip: req.ip,
      });
      await recomputeSessionAttendance(ctx, session.id, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
      });
      ctx.liveBus.publish(session.id, 'session_state', { state: 'ended' });
      res.json({ state: 'ended', endedAt: now.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  // Reopen accidentally ended session within 15 minutes (F1)
  router.post('/sessions/:id/reopen', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'ended' || !session.endedAt) {
        throw new AppError(
          ErrorCode.SESSION_INVALID_STATE,
          'Only recently ended sessions can be reopened',
        );
      }
      const now = ctx.clock.now();
      const elapsedMin = (now.getTime() - session.endedAt.getTime()) / 60_000;
      if (elapsedMin > REOPEN_WINDOW_MIN) {
        throw new AppError(
          ErrorCode.SESSION_REOPEN_EXPIRED,
          `Sessions can only be reopened within ${REOPEN_WINDOW_MIN} minutes of ending.`,
        );
      }
      await ctx.db.$transaction([
        ctx.db.session.update({
          where: { id: session.id },
          data: { state: 'live', endedAt: null },
        }),
        ctx.db.sessionPause.create({
          data: { id: newId(), sessionId: session.id, pausedAt: session.endedAt, resumedAt: now },
        }),
      ]);
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.reopened',
        entityType: 'session',
        entityId: session.id,
        ip: req.ip,
      });
      ctx.liveBus.publish(session.id, 'session_state', { state: 'live' });
      res.json({ state: 'live', reopenedAt: now.toISOString() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:id/cancel', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      if (session.state !== 'scheduled') {
        throw new AppError(
          ErrorCode.SESSION_INVALID_STATE,
          'Only scheduled sessions can be cancelled',
        );
      }
      await ctx.db.session.update({ where: { id: session.id }, data: { state: 'cancelled' } });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'session.cancelled',
        entityType: 'session',
        entityId: session.id,
        ip: req.ip,
      });
      res.json({ state: 'cancelled' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:id/breaks', validateBody(addBreakSchema), async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      const body = req.body as { startsAt: string; endsAt: string; label: string };
      const brk = await ctx.db.sessionBreak.create({
        data: {
          id: newId(),
          sessionId: session.id,
          startsAt: new Date(body.startsAt),
          endsAt: new Date(body.endsAt),
          label: body.label,
          createdBy: req.user?.id ?? 'system',
        },
      });
      res.status(201).json(brk);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sessions/:id/breaks/:breakId', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      await ctx.db.sessionBreak.deleteMany({
        where: { id: String(req.params.breakId), sessionId: session.id },
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/sessions/:id/outages',
    validateBody(addManualOutageSchema),
    async (req, res, next) => {
      try {
        const session = await loadSessionWithAccess(String(req.params.id), req.user);
        const body = req.body as { startsAt: string; endsAt: string; note?: string };
        const outage = await ctx.db.beaconOutage.create({
          data: {
            id: newId(),
            sessionId: session.id,
            startsAt: new Date(body.startsAt),
            endsAt: new Date(body.endsAt),
            source: 'manual',
            note: body.note ?? null,
          },
        });
        await writeAudit(ctx.db, {
          actorType: 'user',
          actorId: req.user?.id ?? 'system',
          action: 'outage.created',
          entityType: 'session',
          entityId: session.id,
          meta: { outageId: outage.id },
          ip: req.ip,
        });
        res.status(201).json(outage);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/sessions/:id/outages/:outageId', async (req, res, next) => {
    try {
      const session = await loadSessionWithAccess(String(req.params.id), req.user);
      await ctx.db.beaconOutage.deleteMany({
        where: { id: String(req.params.outageId), sessionId: session.id },
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
