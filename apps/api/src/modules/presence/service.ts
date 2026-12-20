import type { Prisma } from '@prisma/client';
import {
  DEFAULT_POLICY,
  computeAttendance,
  detectBeaconOutages,
  policySchema,
  resolveEffectiveScanIntervalS,
  type Policy,
} from '@presence/shared';
import type { AppContext } from '../../types.js';
import { newId } from '../../lib/ids.js';
import { writeAudit } from '../audit/service.js';

function parseSnapshotPolicy(raw: unknown): Policy {
  const parsed = policySchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_POLICY;
}

export interface RecomputeOptions {
  finalize?: boolean;
  policyOverride?: Policy;
  actorType?: 'user' | 'system';
  actorId?: string;
}

/**
 * Recomputes presence_intervals and attendance_records for a session.
 * Never overwrites manual override columns or relayCodeVerifiedAt.
 */
export async function recomputeSessionAttendance(
  ctx: AppContext,
  sessionId: string,
  options: RecomputeOptions = {},
): Promise<{ recordsWritten: number; finalized: boolean }> {
  const session = await ctx.db.session.findUnique({
    where: { id: sessionId },
    include: {
      breaks: true,
      pauses: true,
      outages: true,
      beaconHeartbeats: true,
    },
  });
  if (!session || !session.startedAt) {
    return { recordsWritten: 0, finalized: false };
  }

  const startedAt = session.startedAt;
  const now = ctx.clock.now();
  const endedAt = session.endedAt ?? now;
  const policy = options.policyOverride ?? parseSnapshotPolicy(session.policySnapshot);

  // Load sightings for session
  const sightings = await ctx.db.sighting.findMany({
    where: { sessionId },
    orderBy: { slot: 'asc' },
  });

  // At finalization, run automatic + heartbeat outage detection and persist new spans
  if (options.finalize) {
    const existingAutoKeys = new Set(
      session.outages
        .filter((o) => o.source !== 'manual')
        .map((o) => `${o.source}:${o.startsAt.getTime()}:${o.endsAt.getTime()}`),
    );
    const detected = detectBeaconOutages({
      sessionStartMs: session.startedAt.getTime(),
      sessionEndMs: endedAt.getTime(),
      pauses: session.pauses.map((p) => ({
        startMs: p.pausedAt.getTime(),
        endMs: (p.resumedAt ?? endedAt).getTime(),
      })),
      verifiedSightingTimesMs: sightings.filter((s) => s.verified).map((s) => s.slotTime.getTime()),
      heartbeats: session.beaconHeartbeats.map((h) => ({
        atMs: h.at.getTime(),
        advertising: h.advertising,
      })),
      outageThresholdS: policy.outageThresholdS,
      autoDetectOutages: policy.autoDetectOutages,
    });

    for (const o of detected) {
      const key = `${o.source}:${o.startMs}:${o.endMs}`;
      if (!existingAutoKeys.has(key)) {
        await ctx.db.beaconOutage.create({
          data: {
            id: newId(),
            sessionId,
            startsAt: new Date(o.startMs),
            endsAt: new Date(o.endMs),
            source: o.source,
            note:
              o.source === 'heartbeat'
                ? 'Detected from beacon heartbeat gap'
                : 'Detected from zero-sighting gap',
          },
        });
      }
    }
  }

  const allOutages = await ctx.db.beaconOutage.findMany({ where: { sessionId } });
  const breaks = session.breaks.map((b) => ({
    startMs: b.startsAt.getTime(),
    endMs: b.endsAt.getTime(),
  }));
  const pauses = session.pauses.map((p) => ({
    startMs: p.pausedAt.getTime(),
    endMs: (p.resumedAt ?? endedAt).getTime(),
  }));
  const outages = allOutages.map((o) => ({
    startMs: o.startsAt.getTime(),
    endMs: o.endsAt.getTime(),
  }));

  // Compute roster per A10: trainees active at session end + anyone with sightings
  const sightedTraineeIds = new Set(sightings.map((s) => s.traineeId));
  const cohortTrainees = await ctx.db.trainee.findMany({
    where: { cohortId: session.cohortId },
    include: {
      devices: {
        where: { status: 'active' },
        select: { id: true, preferredScanIntervalS: true },
      },
    },
  });

  const roster = cohortTrainees.filter((t) => {
    if (sightedTraineeIds.has(t.id)) return true;
    if (t.status === 'active') return true;
    if (t.deactivatedAt && t.deactivatedAt.getTime() > startedAt.getTime()) return true;
    return false;
  });

  const existingRecords = await ctx.db.attendanceRecord.findMany({ where: { sessionId } });
  const existingByTrainee = new Map(existingRecords.map((r) => [r.traineeId, r]));

  // Device issue events overlapping session window
  const deviceIds = roster.flatMap((t) => t.devices.map((d) => d.id));
  const deviceEvents = deviceIds.length
    ? await ctx.db.deviceEvent.findMany({
        where: {
          deviceId: { in: deviceIds },
          type: { in: ['bt_off', 'bt_on', 'permission_revoked', 'permission_granted'] },
          at: { gte: session.startedAt, lte: endedAt },
        },
        orderBy: { at: 'asc' },
      })
    : [];

  const eventsByDevice = new Map<string, typeof deviceEvents>();
  for (const ev of deviceEvents) {
    const list = eventsByDevice.get(ev.deviceId) ?? [];
    list.push(ev);
    eventsByDevice.set(ev.deviceId, list);
  }

  const sightingsByTrainee = new Map<string, typeof sightings>();
  for (const s of sightings) {
    const list = sightingsByTrainee.get(s.traineeId) ?? [];
    list.push(s);
    sightingsByTrainee.set(s.traineeId, list);
  }

  const computedWrites = roster.map((trainee) => {
    const activeDev = trainee.devices[0];
    const traineeSightings = sightingsByTrainee.get(trainee.id) ?? [];
    const prev = existingByTrainee.get(trainee.id);

    // Pair bt_off/bt_on and permission_revoked/permission_granted into issue windows
    const issues: Array<{ type: 'bt_off' | 'permission_revoked'; startMs: number; endMs: number }> =
      [];
    if (activeDev) {
      const evs = eventsByDevice.get(activeDev.id) ?? [];
      let btOffStart: number | null = null;
      let permOffStart: number | null = null;
      for (const ev of evs) {
        if (ev.type === 'bt_off' && btOffStart === null) btOffStart = ev.at.getTime();
        if (ev.type === 'bt_on' && btOffStart !== null) {
          issues.push({ type: 'bt_off', startMs: btOffStart, endMs: ev.at.getTime() });
          btOffStart = null;
        }
        if (ev.type === 'permission_revoked' && permOffStart === null) {
          permOffStart = ev.at.getTime();
        }
        if (ev.type === 'permission_granted' && permOffStart !== null) {
          issues.push({
            type: 'permission_revoked',
            startMs: permOffStart,
            endMs: ev.at.getTime(),
          });
          permOffStart = null;
        }
      }
      if (btOffStart !== null) {
        issues.push({ type: 'bt_off', startMs: btOffStart, endMs: endedAt.getTime() });
      }
      if (permOffStart !== null) {
        issues.push({
          type: 'permission_revoked',
          startMs: permOffStart,
          endMs: endedAt.getTime(),
        });
      }
    }

    const effectiveScanIntervalS = resolveEffectiveScanIntervalS(
      policy,
      activeDev?.preferredScanIntervalS,
    );

    const result = computeAttendance({
      sessionStartMs: startedAt.getTime(),
      sessionEndMs: endedAt.getTime(),
      breaks,
      pauses,
      outages,
      policy,
      effectiveScanIntervalS,
      sightings: traineeSightings.map((s) => ({
        slotTimeMs: s.slotTime.getTime(),
        verified: s.verified,
        rssi: s.rssi,
        receivedAtMs: s.receivedAt.getTime(),
      })),
      deviceIssues: issues,
      hasActiveDevice: Boolean(activeDev),
      lateAdded:
        trainee.source === 'quick_add' && trainee.createdAt.getTime() > startedAt.getTime(),
      relayCodeVerified: Boolean(prev?.relayCodeVerifiedAt),
    });

    return { trainee, prev, result };
  });

  await ctx.db.$transaction(async (tx) => {
    // Rebuild intervals
    await tx.presenceInterval.deleteMany({ where: { sessionId } });
    const intervalRows: Prisma.PresenceIntervalCreateManyInput[] = [];
    for (const item of computedWrites) {
      for (const iv of item.result.intervals) {
        intervalRows.push({
          id: newId(),
          sessionId,
          traineeId: item.trainee.id,
          startsAt: new Date(iv.startsAtMs),
          endsAt: new Date(iv.endsAtMs),
          sightingCount: iv.sightingCount,
          rssiMedian: iv.rssiMedian,
        });
      }
    }
    if (intervalRows.length > 0) {
      await tx.presenceInterval.createMany({ data: intervalRows });
    }

    // Upsert attendance records WITHOUT touching override columns or relayCodeVerifiedAt
    for (const item of computedWrites) {
      const nextVersion = (item.prev?.computedVersion ?? 0) + 1;
      if (item.prev) {
        await tx.attendanceRecord.update({
          where: { id: item.prev.id },
          data: {
            status: item.result.status,
            presentSeconds: item.result.presentSeconds,
            activeSeconds: item.result.activeSeconds,
            percent: item.result.percent,
            firstSeenAt:
              item.result.firstSeenAtMs !== null ? new Date(item.result.firstSeenAtMs) : null,
            lastSeenAt:
              item.result.lastSeenAtMs !== null ? new Date(item.result.lastSeenAtMs) : null,
            flags: item.result.flags as Prisma.InputJsonValue,
            computedVersion: nextVersion,
            computedAt: now,
          },
        });
      } else {
        await tx.attendanceRecord.create({
          data: {
            id: newId(),
            sessionId,
            traineeId: item.trainee.id,
            status: item.result.status,
            presentSeconds: item.result.presentSeconds,
            activeSeconds: item.result.activeSeconds,
            percent: item.result.percent,
            firstSeenAt:
              item.result.firstSeenAtMs !== null ? new Date(item.result.firstSeenAtMs) : null,
            lastSeenAt:
              item.result.lastSeenAtMs !== null ? new Date(item.result.lastSeenAtMs) : null,
            flags: item.result.flags as Prisma.InputJsonValue,
            computedVersion: 1,
            computedAt: now,
          },
        });
      }
    }

    if (options.finalize) {
      await tx.session.update({
        where: { id: sessionId },
        data: { state: 'finalized', finalizedAt: now },
      });
    }

    await writeAudit(tx, {
      actorType: options.actorType ?? 'system',
      actorId: options.actorId ?? 'system',
      action: options.finalize ? 'session.finalized' : 'session.recomputed',
      entityType: 'session',
      entityId: sessionId,
      meta: {
        recordsWritten: computedWrites.length,
        policyOverridden: Boolean(options.policyOverride),
      },
    });
  });

  return { recordsWritten: computedWrites.length, finalized: Boolean(options.finalize) };
}
