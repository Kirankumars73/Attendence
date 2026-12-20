import { mergeWindows, type TimeWindow } from './windows.js';

export type OutageSource = 'heartbeat' | 'auto' | 'manual';

export interface DetectedOutage extends TimeWindow {
  source: OutageSource;
}

export interface BeaconHeartbeatRecord {
  atMs: number;
  advertising: boolean;
}

export interface DetectOutagesInput {
  sessionStartMs: number;
  sessionEndMs: number;
  pauses?: readonly TimeWindow[];
  /** All verified sighting timestamps across all devices in the session. */
  verifiedSightingTimesMs: readonly number[];
  /** Trainer beacon heartbeats recorded during the session. */
  heartbeats: readonly BeaconHeartbeatRecord[];
  outageThresholdS: number;
  autoDetectOutages: boolean;
}

const TEN_MIN_MS = 10 * 60 * 1000;

/**
 * Detects beacon outages using two signals:
 *  (a) Heartbeat-based: gap > outageThresholdS between advertising=true heartbeats,
 *      or explicit advertising=false spans.
 *  (b) Auto (runs at finalization): window >= outageThresholdS with zero verified sightings
 *      from every device while at least one device was seen in the preceding 10 minutes.
 */
export function detectBeaconOutages(input: DetectOutagesInput): DetectedOutage[] {
  const thresholdMs = input.outageThresholdS * 1000;
  const pauses = mergeWindows(input.pauses ?? []);
  const heartbeatOutages: TimeWindow[] = [];

  // (a) Heartbeat-based detection
  const sortedHb = [...input.heartbeats]
    .filter((h) => h.atMs >= input.sessionStartMs && h.atMs <= input.sessionEndMs)
    .sort((a, b) => a.atMs - b.atMs);

  let lastGoodMs = input.sessionStartMs;
  for (const hb of sortedHb) {
    if (!hb.advertising) {
      if (hb.atMs - lastGoodMs > thresholdMs) {
        heartbeatOutages.push({ startMs: lastGoodMs, endMs: hb.atMs });
      }
      continue;
    }
    if (hb.atMs - lastGoodMs > thresholdMs) {
      heartbeatOutages.push({ startMs: lastGoodMs, endMs: hb.atMs });
    }
    lastGoodMs = hb.atMs;
  }
  if (input.sessionEndMs - lastGoodMs > thresholdMs && sortedHb.length > 0) {
    heartbeatOutages.push({ startMs: lastGoodMs, endMs: input.sessionEndMs });
  }

  const results: DetectedOutage[] = mergeWindows(heartbeatOutages).map((w) => ({
    ...w,
    source: 'heartbeat',
  }));

  // (b) Auto sighting-gap detection
  if (input.autoDetectOutages && input.verifiedSightingTimesMs.length >= 2) {
    const times = [...new Set(input.verifiedSightingTimesMs)]
      .filter((t) => t >= input.sessionStartMs && t <= input.sessionEndMs)
      .sort((a, b) => a - b);

    const autoOutages: TimeWindow[] = [];
    for (let i = 1; i < times.length; i += 1) {
      const prev = times[i - 1];
      const curr = times[i];
      if (prev === undefined || curr === undefined) continue;
      const gapMs = curr - prev;
      if (gapMs < thresholdMs) continue;

      // Ensure at least one sighting occurred within the preceding 10 minutes
      const hasRecentPrior = i === 1 || prev - (times[i - 2] ?? -Infinity) <= TEN_MIN_MS;
      if (!hasRecentPrior) continue;

      // Skip if completely covered by a pause
      const coveredByPause = pauses.some((p) => p.startMs <= prev && p.endMs >= curr);
      if (coveredByPause) continue;

      autoOutages.push({ startMs: prev, endMs: curr });
    }

    for (const w of mergeWindows(autoOutages)) {
      results.push({ ...w, source: 'auto' });
    }
  }

  return results.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}
