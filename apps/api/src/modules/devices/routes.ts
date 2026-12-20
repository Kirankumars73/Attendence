import { Router, type RequestHandler } from 'express';
import type { Prisma } from '@prisma/client';
import {
  CONSENT_VERSION,
  ErrorCode,
  consentSchema,
  deviceHeartbeatSchema,
  resolveEffectiveScanIntervalS,
  updateDevicePreferencesSchema,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { newId } from '../../lib/ids.js';
import { AppError } from '../../lib/problem.js';
import { authDevice } from '../../middleware/authDevice.js';
import { authUser } from '../../middleware/authUser.js';
import { validateBody } from '../../middleware/validate.js';
import { noStore } from '../../middleware/noStore.js';
import { writeAudit } from '../audit/service.js';
import { assertCohortAccess } from '../cohorts/routes.js';
import { getEffectivePolicy } from '../policies/service.js';

export function createDevicesRouter(ctx: AppContext, heartbeatLimiter: RequestHandler): Router {
  const router = Router();

  // Trainer/admin revoke device
  router.delete('/devices/:id', noStore, authUser(ctx), async (req, res, next) => {
    try {
      const deviceId = String(req.params.id);
      const device = await ctx.db.device.findUnique({
        where: { id: deviceId },
        include: { trainee: { select: { cohortId: true } } },
      });
      if (!device) throw new AppError(ErrorCode.NOT_FOUND, 'Device not found');
      await assertCohortAccess(ctx, device.trainee.cohortId, req.user);
      await ctx.db.device.update({
        where: { id: deviceId },
        data: { status: 'revoked', revokedAt: ctx.clock.now(), revokedReason: 'manual_revoke' },
      });
      await writeAudit(ctx.db, {
        actorType: 'user',
        actorId: req.user?.id ?? 'system',
        action: 'device.revoked',
        entityType: 'device',
        entityId: deviceId,
        ip: req.ip,
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  // Trainee device endpoints
  router.get('/device/me', noStore, authDevice(ctx), async (req, res, next) => {
    try {
      const dev = req.device;
      if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
      const trainee = await ctx.db.trainee.findUnique({
        where: { id: dev.traineeId },
        include: { cohort: { select: { id: true, name: true, timezone: true } } },
      });
      const { policy } = await getEffectivePolicy(ctx.db, dev.cohortId);
      res.json({
        deviceId: dev.id,
        platform: dev.platform,
        osVersion: dev.osVersion,
        apiLevel: dev.apiLevel,
        trainee: trainee
          ? { id: trainee.id, fullName: trainee.fullName, externalId: trainee.externalId }
          : null,
        cohort: trainee?.cohort ?? null,
        consent: {
          currentVersion: CONSENT_VERSION,
          acceptedVersion: dev.consentVersion,
          consentedAt: dev.consentedAt?.toISOString() ?? null,
          required: dev.consentVersion !== CONSENT_VERSION,
        },
        scanSettings: {
          allowCustomScanInterval: policy.allowCustomScanInterval,
          minScanIntervalS: policy.minScanIntervalS,
          maxScanIntervalS: policy.maxScanIntervalS,
          defaultScanIntervalS: policy.scanIntervalS,
          preferredScanIntervalS: dev.preferredScanIntervalS,
          effectiveScanIntervalS: resolveEffectiveScanIntervalS(policy, dev.preferredScanIntervalS),
        },
        minimumAppVersion:
          dev.platform === 'ios' ? ctx.env.MIN_APP_VERSION_IOS : ctx.env.MIN_APP_VERSION_ANDROID,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/device/consent',
    noStore,
    authDevice(ctx),
    validateBody(consentSchema),
    async (req, res, next) => {
      try {
        const dev = req.device;
        if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
        const body = req.body as { version: string };
        const now = ctx.clock.now();
        await ctx.db.device.update({
          where: { id: dev.id },
          data: { consentVersion: body.version, consentedAt: now },
        });
        await writeAudit(ctx.db, {
          actorType: 'device',
          actorId: dev.id,
          action: 'device.consent_accepted',
          entityType: 'device',
          entityId: dev.id,
          meta: { version: body.version },
          ip: req.ip,
        });
        res.json({ ok: true, version: body.version, consentedAt: now.toISOString() });
      } catch (err) {
        next(err);
      }
    },
  );

  // Trainee-configurable scan interval preference
  router.patch(
    '/device/preferences',
    noStore,
    authDevice(ctx),
    validateBody(updateDevicePreferencesSchema),
    async (req, res, next) => {
      try {
        const dev = req.device;
        if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
        const body = req.body as { preferredScanIntervalS: number | null };
        const { policy } = await getEffectivePolicy(ctx.db, dev.cohortId);

        if (body.preferredScanIntervalS !== null) {
          if (!policy.allowCustomScanInterval) {
            throw new AppError(
              ErrorCode.INVALID_SCAN_INTERVAL,
              'Custom scan intervals are disabled by your cohort policy.',
            );
          }
          if (
            body.preferredScanIntervalS < policy.minScanIntervalS ||
            body.preferredScanIntervalS > policy.maxScanIntervalS
          ) {
            throw new AppError(
              ErrorCode.INVALID_SCAN_INTERVAL,
              `Scan interval must be between ${policy.minScanIntervalS}s and ${policy.maxScanIntervalS}s.`,
              {
                minScanIntervalS: policy.minScanIntervalS,
                maxScanIntervalS: policy.maxScanIntervalS,
              },
            );
          }
        }

        await ctx.db.device.update({
          where: { id: dev.id },
          data: { preferredScanIntervalS: body.preferredScanIntervalS },
        });
        res.json({
          preferredScanIntervalS: body.preferredScanIntervalS,
          effectiveScanIntervalS: resolveEffectiveScanIntervalS(
            policy,
            body.preferredScanIntervalS,
          ),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/device/heartbeat',
    noStore,
    authDevice(ctx),
    heartbeatLimiter,
    validateBody(deviceHeartbeatSchema),
    async (req, res, next) => {
      try {
        const dev = req.device;
        if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
        const body = req.body as {
          btState: 'on' | 'off' | 'unknown';
          permissions: 'granted' | 'denied' | 'partial' | 'unknown';
          batterySaver: boolean;
          appState: 'fg' | 'bg' | 'unknown';
          events?: Array<{
            type:
              | 'bt_off'
              | 'bt_on'
              | 'permission_revoked'
              | 'permission_granted'
              | 'battery_saver_on'
              | 'battery_saver_off'
              | 'app_foreground'
              | 'app_background'
              | 'scan_started'
              | 'scan_stopped';
            sessionId?: string | null;
            at: string;
            meta?: Record<string, unknown>;
          }>;
        };
        const now = ctx.clock.now();
        await ctx.db.$transaction(async (tx) => {
          await tx.device.update({
            where: { id: dev.id },
            data: {
              lastHeartbeatAt: now,
              lastSeenAt: now,
              lastHeartbeat: {
                btState: body.btState,
                permissions: body.permissions,
                batterySaver: body.batterySaver,
                appState: body.appState,
              } as Prisma.InputJsonValue,
            },
          });
          if (body.events && body.events.length > 0) {
            await tx.deviceEvent.createMany({
              data: body.events.map((ev) => ({
                id: newId(),
                deviceId: dev.id,
                sessionId: ev.sessionId ?? null,
                type: ev.type,
                at: new Date(ev.at),
                ...(ev.meta ? { meta: ev.meta as Prisma.InputJsonValue } : {}),
              })),
            });
          }
        });
        res.json({ ok: true, serverTimeMs: now.getTime() });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/device/attendance', noStore, authDevice(ctx), async (req, res, next) => {
    try {
      const dev = req.device;
      if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
      const records = await ctx.db.attendanceRecord.findMany({
        where: { traineeId: dev.traineeId },
        orderBy: { computedAt: 'desc' },
        take: 100,
        include: {
          session: {
            select: {
              id: true,
              title: true,
              startedAt: true,
              endedAt: true,
              state: true,
            },
          },
        },
      });
      const intervals = records.length
        ? await ctx.db.presenceInterval.findMany({
            where: {
              traineeId: dev.traineeId,
              sessionId: { in: records.map((r) => r.sessionId) },
            },
            orderBy: { startsAt: 'asc' },
          })
        : [];
      const ivBySession = new Map<string, typeof intervals>();
      for (const iv of intervals) {
        const list = ivBySession.get(iv.sessionId) ?? [];
        list.push(iv);
        ivBySession.set(iv.sessionId, list);
      }
      res.json({
        items: records.map((r) => ({
          session: r.session,
          status: r.overrideStatus ?? r.status,
          percent: Number(r.percent),
          presentSeconds: Number(r.presentSeconds),
          activeSeconds: Number(r.activeSeconds),
          flags: r.flags,
          relayCodeVerified: r.relayCodeVerifiedAt !== null,
          intervals: (ivBySession.get(r.sessionId) ?? []).map((iv) => ({
            startsAt: iv.startsAt.toISOString(),
            endsAt: iv.endsAt.toISOString(),
          })),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Leave programme: revokes the device, preserves attendance history
  router.delete('/device', noStore, authDevice(ctx), async (req, res, next) => {
    try {
      const dev = req.device;
      if (!dev) throw new AppError(ErrorCode.UNAUTHORIZED, 'Device authentication required');
      await ctx.db.device.update({
        where: { id: dev.id },
        data: { status: 'revoked', revokedAt: ctx.clock.now(), revokedReason: 'left_programme' },
      });
      await writeAudit(ctx.db, {
        actorType: 'device',
        actorId: dev.id,
        action: 'device.left_programme',
        entityType: 'device',
        entityId: dev.id,
        ip: req.ip,
      });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
