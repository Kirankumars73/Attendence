import { Router } from 'express';
import {
  DEFAULT_POLICY,
  ErrorCode,
  computeRelayCode,
  isPresentNowNofM,
  policySchema,
  resolveEffectiveScanIntervalS,
  slotFromMs,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { AppError } from '../../lib/problem.js';
import { authUser } from '../../middleware/authUser.js';
import { noStore } from '../../middleware/noStore.js';
import { assertCohortAccess } from '../cohorts/routes.js';

export function createLiveRouter(ctx: AppContext): Router {
  const router = Router();

  async function buildLiveSnapshot(sessionId: string) {
    const session = await ctx.db.session.findUnique({
      where: { id: sessionId },
      include: { cohort: { select: { id: true, name: true, timezone: true } } },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');

    const parsedPolicy = policySchema.safeParse(session.policySnapshot);
    const policy = parsedPolicy.success ? parsedPolicy.data : DEFAULT_POLICY;
    const nowMs = ctx.clock.nowMs();
    const lookbackMs = Math.max(10 * 60 * 1000, policy.maxScanIntervalS * 6 * 1000);

    const beaconSilent =
      session.state === 'live' &&
      (!session.beaconLastHeartbeatAt ||
        nowMs - session.beaconLastHeartbeatAt.getTime() > policy.outageThresholdS * 1000);

    const trainees = await ctx.db.trainee.findMany({
      where: { cohortId: session.cohortId, status: 'active' },
      orderBy: { externalId: 'asc' },
      include: {
        devices: {
          where: { status: 'active' },
          select: {
            id: true,
            lastHeartbeatAt: true,
            lastHeartbeat: true,
            preferredScanIntervalS: true,
          },
        },
      },
    });

    const recentSightings = await ctx.db.sighting.findMany({
      where: {
        sessionId,
        slotTime: { gte: new Date(nowMs - lookbackMs) },
      },
      orderBy: { slot: 'desc' },
    });

    const sightingsByTrainee = new Map<string, typeof recentSightings>();
    for (const s of recentSightings) {
      const list = sightingsByTrainee.get(s.traineeId) ?? [];
      list.push(s);
      sightingsByTrainee.set(s.traineeId, list);
    }

    const relayRecords = await ctx.db.attendanceRecord.findMany({
      where: { sessionId, relayCodeVerifiedAt: { not: null } },
      select: { traineeId: true },
    });
    const relayVerifiedSet = new Set(relayRecords.map((r) => r.traineeId));

    let currentRelayCode: { code: string; slot: number } | null = null;
    if (session.state === 'live' && session.shortId) {
      const secret = ctx.keys.deriveSessionSecretBytes(session.secretKeyVersion, session.id);
      const slot = slotFromMs(nowMs);
      currentRelayCode = { code: computeRelayCode(secret, slot), slot };
    }

    const roster = trainees.map((t) => {
      const dev = t.devices[0];
      const hb = (dev?.lastHeartbeat ?? null) as { btState?: 'on' | 'off' | 'unknown' } | null;
      const list = sightingsByTrainee.get(t.id) ?? [];
      const scanIntervalS = resolveEffectiveScanIntervalS(policy, dev?.preferredScanIntervalS);
      const liveState = isPresentNowNofM({
        sightings: list.map((s) => ({ slotTimeMs: s.slotTime.getTime(), verified: s.verified })),
        nowMs,
        scanIntervalS,
        countUnverified: policy.countUnverified,
        hasActiveDevice: Boolean(dev),
        btState: hb?.btState ?? 'unknown',
        ...(dev ? { lastHeartbeatAtMs: dev.lastHeartbeatAt?.getTime() ?? null } : {}),
        beaconSilent,
      });
      return {
        traineeId: t.id,
        externalId: t.externalId,
        fullName: t.fullName,
        liveState,
        lastSeenAt: list[0]?.slotTime.toISOString() ?? null,
        lastRssi: list[0]?.rssi ?? null,
        relayCodeVerified: relayVerifiedSet.has(t.id),
      };
    });

    return {
      sessionId: session.id,
      title: session.title,
      state: session.state,
      beaconSilent,
      beaconLastHeartbeatAt: session.beaconLastHeartbeatAt?.toISOString() ?? null,
      beaconDeviceLabel: session.beaconDeviceLabel,
      requireRelayCode: policy.requireRelayCode,
      currentRelayCode,
      serverTimeMs: nowMs,
      counts: {
        total: roster.length,
        detected: roster.filter((r) => r.liveState === 'detected').length,
        recentlySeen: roster.filter((r) => r.liveState === 'recently_seen').length,
        notDetected: roster.filter((r) => r.liveState === 'not_detected').length,
        btOff: roster.filter((r) => r.liveState === 'bt_off').length,
        noDevice: roster.filter((r) => r.liveState === 'no_device').length,
      },
      roster,
    };
  }

  router.get('/sessions/:id/live', noStore, authUser(ctx), async (req, res, next) => {
    try {
      const sessionId = String(req.params.id);
      const session = await ctx.db.session.findUnique({ where: { id: sessionId } });
      if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');
      await assertCohortAccess(ctx, session.cohortId, req.user);
      res.json(await buildLiveSnapshot(sessionId));
    } catch (err) {
      next(err);
    }
  });

  // SSE stream with Last-Event-ID resume & keep-alive comments (E7)
  router.get('/sessions/:id/live/stream', noStore, authUser(ctx), async (req, res, next) => {
    try {
      const sessionId = String(req.params.id);
      const session = await ctx.db.session.findUnique({ where: { id: sessionId } });
      if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'Session not found');
      await assertCohortAccess(ctx, session.cohortId, req.user);

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-store');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      const lastIdHeader = req.header('last-event-id');
      const lastEventId = lastIdHeader ? Number.parseInt(lastIdHeader, 10) : 0;

      // Replay missed events if reconnecting
      if (Number.isInteger(lastEventId) && lastEventId > 0) {
        const missed = ctx.liveBus.getSince(sessionId, lastEventId);
        for (const ev of missed) {
          res.write(`id: ${ev.id}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
        }
      } else {
        const snapshot = await buildLiveSnapshot(sessionId);
        res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
      }

      const unsubscribe = ctx.liveBus.subscribe(sessionId, (ev) => {
        if (!res.writableEnded) {
          res.write(`id: ${ev.id}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
        }
      });

      const keepAlive = setInterval(() => {
        if (!res.writableEnded) {
          res.write(': keep-alive\n\n');
        }
      }, ctx.env.SSE_KEEPALIVE_S * 1000);

      req.on('close', () => {
        clearInterval(keepAlive);
        unsubscribe();
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
