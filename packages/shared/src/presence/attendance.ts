import type { Policy } from '../policy.js';
import { buildIntervals, type PresenceInterval } from './intervals.js';
import { activeWindows, intersect, totalDurationMs, type TimeWindow } from './windows.js';

export type AttendanceStatus = 'present' | 'partial' | 'absent' | 'excused';

export type AttendanceFlag =
  | 'late'
  | 'leftEarly'
  | 'weakSignal'
  | 'unverifiedOnly'
  | 'delayedUpload'
  | 'deviceIssue'
  | 'lateAdded'
  | 'notEnrolled'
  | 'silentDevice'
  | 'noActiveTime'
  | 'relayUnverified'
  | 'suspiciousConstantRssi';

export interface AttendanceSighting {
  slotTimeMs: number;
  verified: boolean;
  rssi: number | null;
  receivedAtMs?: number;
}

export interface DeviceIssueWindow {
  type: 'bt_off' | 'permission_revoked';
  startMs: number;
  endMs: number;
}

export interface ComputeAttendanceInput {
  sessionStartMs: number;
  sessionEndMs: number;
  breaks: readonly TimeWindow[];
  pauses: readonly TimeWindow[];
  outages: readonly TimeWindow[];
  policy: Policy;
  /** Optional effective scan interval override (e.g. trainee preference within policy bounds). */
  effectiveScanIntervalS?: number;
  sightings: readonly AttendanceSighting[];
  deviceIssues?: readonly DeviceIssueWindow[];
  hasActiveDevice?: boolean;
  lateAdded?: boolean;
  hasSilentDeviceGap?: boolean;
  relayCodeVerified?: boolean;
}

export interface AttendanceResult {
  status: AttendanceStatus;
  presentSeconds: number;
  activeSeconds: number;
  percent: number;
  firstSeenAtMs: number | null;
  lastSeenAtMs: number | null;
  intervals: PresenceInterval[];
  flags: AttendanceFlag[];
}

const ONE_HOUR_MS = 60 * 60 * 1000;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes whether a sequence of RSSI values is implausibly constant (possible relay signal).
 * Requires at least 8 samples spanning multiple slots.
 */
function hasConstantRssiAnomaly(rssiValues: number[]): boolean {
  if (rssiValues.length < 8) return false;
  const first = rssiValues[0];
  return rssiValues.every((v) => v === first);
}

/**
 * Pure, deterministic attendance computation engine.
 * Never reads system clock or performs I/O.
 */
export function computeAttendance(input: ComputeAttendanceInput): AttendanceResult {
  const flags = new Set<AttendanceFlag>();
  const active = activeWindows({
    sessionStartMs: input.sessionStartMs,
    sessionEndMs: input.sessionEndMs,
    breaks: input.breaks,
    pauses: input.pauses,
    outages: input.outages,
  });

  const activeMs = totalDurationMs(active);
  const activeSeconds = round2(activeMs / 1000);

  if (input.hasActiveDevice === false) {
    flags.add('notEnrolled');
  }
  if (input.lateAdded === true) {
    flags.add('lateAdded');
  }
  if (input.hasSilentDeviceGap === true) {
    flags.add('silentDevice');
  }
  if (input.policy.requireRelayCode && input.relayCodeVerified !== true) {
    flags.add('relayUnverified');
  }

  if (activeMs <= 0) {
    flags.add('noActiveTime');
    return {
      status: 'excused',
      presentSeconds: 0,
      activeSeconds: 0,
      percent: 0,
      firstSeenAtMs: null,
      lastSeenAtMs: null,
      intervals: [],
      flags: [...flags].sort(),
    };
  }

  // Filter verified vs unverified
  const verifiedSightings = input.sightings.filter((s) => s.verified);
  const eligible = input.policy.countUnverified ? [...input.sightings] : verifiedSightings;

  if (verifiedSightings.length === 0 && input.sightings.some((s) => !s.verified)) {
    flags.add('unverifiedOnly');
  }

  // Apply optional minRssi threshold
  let filtered = eligible;
  if (input.policy.minRssi !== null) {
    const minRssi = input.policy.minRssi;
    const kept = eligible.filter((s) => s.rssi !== null && s.rssi >= minRssi);
    const droppedCount = eligible.length - kept.length;
    if (eligible.length > 0 && droppedCount / eligible.length > 0.5) {
      flags.add('weakSignal');
    }
    filtered = kept;
  }

  // Check delayed uploads (> 1 hour after slot)
  for (const s of filtered) {
    if (s.receivedAtMs !== undefined && s.receivedAtMs - s.slotTimeMs > ONE_HOUR_MS) {
      flags.add('delayedUpload');
      break;
    }
  }

  // Check constant RSSI heuristic (relay mitigation B2)
  const verifiedRssi = verifiedSightings.map((s) => s.rssi).filter((v): v is number => v !== null);
  if (hasConstantRssiAnomaly(verifiedRssi)) {
    flags.add('suspiciousConstantRssi');
  }

  // Build intervals clipped to the session window
  const scanIntervalS = input.effectiveScanIntervalS ?? input.policy.scanIntervalS;
  const intervals = buildIntervals(
    filtered.map((s) => ({ slotTimeMs: s.slotTimeMs, rssi: s.rssi })),
    {
      scanIntervalS,
      gapToleranceS: input.policy.gapToleranceS,
      clipWindow: { startMs: input.sessionStartMs, endMs: input.sessionEndMs },
    },
  );

  const intervalWindows: TimeWindow[] = intervals.map((iv) => ({
    startMs: iv.startsAtMs,
    endMs: iv.endsAtMs,
  }));
  const presentWindows = intersect(intervalWindows, active);
  const presentMs = Math.min(activeMs, totalDurationMs(presentWindows));
  const presentSeconds = round2(presentMs / 1000);
  const percent = round2(Math.min(100, Math.max(0, (presentMs / activeMs) * 100)));

  const firstPresent = presentWindows[0];
  const lastPresent = presentWindows[presentWindows.length - 1];
  const firstActive = active[0];
  const lastActive = active[active.length - 1];

  const firstSeenAtMs = filtered.length > 0 ? Math.min(...filtered.map((s) => s.slotTimeMs)) : null;
  const lastSeenAtMs = filtered.length > 0 ? Math.max(...filtered.map((s) => s.slotTimeMs)) : null;

  // Late & left early flags measured against first/last active moments
  if (firstPresent && firstActive) {
    const lateGraceMs = input.policy.lateGraceMin * 60 * 1000;
    if (firstPresent.startMs > firstActive.startMs + lateGraceMs) {
      flags.add('late');
    }
  }
  if (lastPresent && lastActive) {
    const earlyLeaveGraceMs = input.policy.earlyLeaveGraceMin * 60 * 1000;
    if (lastPresent.endMs < lastActive.endMs - earlyLeaveGraceMs) {
      flags.add('leftEarly');
    }
  }

  // Device issue overlap >= 20% of active time
  if (input.deviceIssues && input.deviceIssues.length > 0) {
    const issueOverlapMs = totalDurationMs(intersect(input.deviceIssues, active));
    if (issueOverlapMs / activeMs >= 0.2) {
      flags.add('deviceIssue');
    }
  }

  let status: AttendanceStatus;
  if (percent >= input.policy.presentThresholdPct) {
    status = 'present';
  } else if (percent >= input.policy.absentBelowPct) {
    status = 'partial';
  } else {
    status = 'absent';
  }

  return {
    status,
    presentSeconds,
    activeSeconds,
    percent,
    firstSeenAtMs,
    lastSeenAtMs,
    intervals,
    flags: [...flags].sort(),
  };
}
