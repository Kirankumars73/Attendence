export type LiveTraineeState =
  | 'detected'
  | 'recently_seen'
  | 'not_detected'
  | 'bt_off'
  | 'no_device'
  | 'silent_device'
  | 'beacon_silent';

export interface LiveSightingInput {
  slotTimeMs: number;
  verified: boolean;
}

export interface LiveStatusInput {
  sightings: readonly LiveSightingInput[];
  nowMs: number;
  scanIntervalS: number;
  countUnverified?: boolean;
  n?: number; // default 2
  m?: number; // default 5
  hasActiveDevice?: boolean;
  btState?: 'on' | 'off' | 'unknown';
  lastHeartbeatAtMs?: number | null;
  silentThresholdS?: number; // default 300 (5 min)
  beaconSilent?: boolean;
}

/**
 * Determines the live-roster presence state using an N-of-M rolling checkpoint window.
 */
export function isPresentNowNofM(input: LiveStatusInput): LiveTraineeState {
  if (input.beaconSilent === true) {
    return 'beacon_silent';
  }
  if (input.hasActiveDevice === false) {
    return 'no_device';
  }
  if (input.btState === 'off') {
    return 'bt_off';
  }

  const n = input.n ?? 2;
  const m = input.m ?? 5;
  const intervalMs = input.scanIntervalS * 1000;
  const windowStartMs = input.nowMs - m * intervalMs;

  const eligible = input.countUnverified
    ? input.sightings
    : input.sightings.filter((s) => s.verified);

  // Count distinct checkpoint buckets hit in the last M intervals
  const hitBuckets = new Set<number>();
  let latestMs: number | null = null;
  for (const s of eligible) {
    if (s.slotTimeMs > input.nowMs + intervalMs) continue;
    if (latestMs === null || s.slotTimeMs > latestMs) {
      latestMs = s.slotTimeMs;
    }
    if (s.slotTimeMs >= windowStartMs && s.slotTimeMs <= input.nowMs + intervalMs) {
      const bucket = Math.floor((input.nowMs - s.slotTimeMs) / intervalMs);
      if (bucket >= 0 && bucket < m) {
        hitBuckets.add(bucket);
      }
    }
  }

  if (hitBuckets.size >= n) {
    return 'detected';
  }
  if (hitBuckets.size >= 1 || (latestMs !== null && input.nowMs - latestMs <= m * intervalMs)) {
    return 'recently_seen';
  }

  const silentThresholdMs = (input.silentThresholdS ?? 300) * 1000;
  if (
    input.lastHeartbeatAtMs !== undefined &&
    (input.lastHeartbeatAtMs === null || input.nowMs - input.lastHeartbeatAtMs > silentThresholdMs)
  ) {
    return 'silent_device';
  }

  return 'not_detected';
}
