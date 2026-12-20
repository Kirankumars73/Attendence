import cron from 'node-cron';
import {
  DEFAULT_POLICY,
  STALE_DEVICE_DAYS,
  STALE_SESSION_HOURS,
  policySchema,
} from '@presence/shared';
import type { AppContext } from '../types.js';
import { withAdvisoryLock } from '../lib/locks.js';
import { recomputeSessionAttendance } from '../modules/presence/service.js';
import { writeAudit } from '../modules/audit/service.js';

const BATCH_DELETE_SIZE = 1_000;

export async function closeStaleSessionsJob(ctx: AppContext): Promise<number> {
  const cutoff = new Date(ctx.clock.nowMs() - STALE_SESSION_HOURS * 60 * 60 * 1000);
  const stale = await ctx.db.session.findMany({
    where: {
      state: { in: ['live', 'paused'] },
      scheduledEnd: { lt: cutoff },
    },
    select: { id: true },
  });
  for (const s of stale) {
    const now = ctx.clock.now();
    await ctx.db.session.update({
      where: { id: s.id },
      data: { state: 'ended', endedAt: now, autoClosedStale: true },
    });
    await writeAudit(ctx.db, {
      actorType: 'system',
      actorId: 'job:close_stale_sessions',
      action: 'session.auto_closed_stale',
      entityType: 'session',
      entityId: s.id,
    });
    await recomputeSessionAttendance(ctx, s.id, {
      actorType: 'system',
      actorId: 'job:close_stale_sessions',
    });
  }
  return stale.length;
}

export async function finalizeEndedSessionsJob(ctx: AppContext): Promise<number> {
  const ended = await ctx.db.session.findMany({
    where: { state: 'ended', endedAt: { not: null } },
    select: { id: true, endedAt: true, policySnapshot: true },
  });
  const nowMs = ctx.clock.nowMs();
  let finalized = 0;
  for (const s of ended) {
    if (!s.endedAt) continue;
    const parsed = policySchema.safeParse(s.policySnapshot);
    const policy = parsed.success ? parsed.data : DEFAULT_POLICY;
    const finalizeAtMs = s.endedAt.getTime() + policy.finalizeGraceMin * 60 * 1000;
    if (nowMs >= finalizeAtMs) {
      await recomputeSessionAttendance(ctx, s.id, {
        finalize: true,
        actorType: 'system',
        actorId: 'job:finalize_ended_sessions',
      });
      finalized += 1;
    }
  }
  return finalized;
}

export async function retentionPurgeJob(ctx: AppContext): Promise<{
  sightingsDeleted: number;
  deviceEventsDeleted: number;
  attendanceDeleted: number;
}> {
  const sightingsCutoff = new Date(
    ctx.clock.nowMs() - ctx.env.RETENTION_SIGHTINGS_DAYS * 24 * 60 * 60 * 1000,
  );
  const recordsCutoff = new Date(
    ctx.clock.nowMs() - ctx.env.RETENTION_RECORDS_MONTHS * 30 * 24 * 60 * 60 * 1000,
  );

  let sightingsDeleted = 0;
  for (;;) {
    const batch = await ctx.db.sighting.findMany({
      where: { session: { finalizedAt: { lt: sightingsCutoff } } },
      take: BATCH_DELETE_SIZE,
      select: { id: true },
    });
    if (batch.length === 0) break;
    const res = await ctx.db.sighting.deleteMany({
      where: { id: { in: batch.map((r) => r.id) } },
    });
    sightingsDeleted += res.count;
    if (batch.length < BATCH_DELETE_SIZE) break;
  }

  let deviceEventsDeleted = 0;
  for (;;) {
    const batch = await ctx.db.deviceEvent.findMany({
      where: { at: { lt: sightingsCutoff } },
      take: BATCH_DELETE_SIZE,
      select: { id: true },
    });
    if (batch.length === 0) break;
    const res = await ctx.db.deviceEvent.deleteMany({
      where: { id: { in: batch.map((r) => r.id) } },
    });
    deviceEventsDeleted += res.count;
    if (batch.length < BATCH_DELETE_SIZE) break;
  }

  const attendanceRes = await ctx.db.attendanceRecord.deleteMany({
    where: { session: { finalizedAt: { lt: recordsCutoff } } },
  });

  ctx.logger.info(
    {
      sightingsDeleted,
      deviceEventsDeleted,
      attendanceDeleted: attendanceRes.count,
    },
    'Retention purge completed (counts only)',
  );

  return {
    sightingsDeleted,
    deviceEventsDeleted,
    attendanceDeleted: attendanceRes.count,
  };
}

export async function autoRevokeStaleDevicesJob(ctx: AppContext): Promise<number> {
  const cutoff = new Date(ctx.clock.nowMs() - STALE_DEVICE_DAYS * 24 * 60 * 60 * 1000);
  const res = await ctx.db.device.updateMany({
    where: {
      status: 'active',
      OR: [{ lastSeenAt: { lt: cutoff } }, { lastSeenAt: null, createdAt: { lt: cutoff } }],
    },
    data: {
      status: 'revoked',
      revokedAt: ctx.clock.now(),
      revokedReason: 'inactive_90_days',
    },
  });
  return res.count;
}

export async function expireEnrollmentCodesJob(ctx: AppContext): Promise<number> {
  const cutoff = new Date(ctx.clock.nowMs() - 7 * 24 * 60 * 60 * 1000);
  const res = await ctx.db.enrollmentCode.deleteMany({
    where: { expiresAt: { lt: cutoff }, redeemedAt: null },
  });
  return res.count;
}

export function startScheduler(ctx: AppContext): Array<{ stop: () => void }> {
  const runGuarded = (lockName: string, fn: () => Promise<unknown>) => () => {
    withAdvisoryLock(ctx.db, lockName, 0, fn).catch((err: unknown) => {
      ctx.logger.error({ err, lockName }, 'Scheduled job failed');
    });
  };

  const tasks = [
    cron.schedule(
      '*/5 * * * *',
      runGuarded('presence:finalize_ended', () => finalizeEndedSessionsJob(ctx)),
    ),
    cron.schedule(
      '*/15 * * * *',
      runGuarded('presence:close_stale', () => closeStaleSessionsJob(ctx)),
    ),
    cron.schedule(
      '0 3 * * *',
      runGuarded('presence:retention_purge', () => retentionPurgeJob(ctx)),
    ),
    cron.schedule(
      '30 3 * * *',
      runGuarded('presence:revoke_stale_devices', () => autoRevokeStaleDevicesJob(ctx)),
    ),
    cron.schedule(
      '45 3 * * *',
      runGuarded('presence:expire_codes', () => expireEnrollmentCodesJob(ctx)),
    ),
  ];

  return tasks;
}
