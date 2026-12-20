import type { TimeWindow } from './windows.js';

export interface PresenceInterval {
  startsAtMs: number;
  endsAtMs: number;
  sightingCount: number;
  rssiMedian: number | null;
}

export interface SightingPoint {
  slotTimeMs: number;
  rssi: number | null;
}

export interface BuildIntervalsOptions {
  scanIntervalS: number;
  gapToleranceS: number;
  clipWindow?: TimeWindow;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const lo = sorted[mid - 1] ?? 0;
  const hi = sorted[mid] ?? 0;
  return (lo + hi) / 2;
}

/**
 * Merges sighting slot timestamps into sorted, non-overlapping presence intervals.
 * Deduplicates identical slotTimeMs values (keeping the strongest RSSI).
 * Each interval spans [first - cov/2, last + cov/2], where cov = scanIntervalS * 1000,
 * clipped to clipWindow if provided.
 */
export function buildIntervals(
  sightings: readonly SightingPoint[],
  options: BuildIntervalsOptions,
): PresenceInterval[] {
  if (sightings.length === 0) {
    return [];
  }

  // Dedupe by slotTimeMs, keeping strongest (highest) RSSI
  const byTime = new Map<number, number | null>();
  for (const s of sightings) {
    const existing = byTime.get(s.slotTimeMs);
    if (existing === undefined) {
      byTime.set(s.slotTimeMs, s.rssi);
    } else if (s.rssi !== null && (existing === null || s.rssi > existing)) {
      byTime.set(s.slotTimeMs, s.rssi);
    }
  }

  const deduped = [...byTime.entries()]
    .map(([slotTimeMs, rssi]) => ({ slotTimeMs, rssi }))
    .sort((a, b) => a.slotTimeMs - b.slotTimeMs);

  const covHalfMs = (options.scanIntervalS * 1000) / 2;
  const gapTolMs = options.gapToleranceS * 1000;

  interface Bucket {
    firstMs: number;
    lastMs: number;
    count: number;
    rssiValues: number[];
  }

  const buckets: Bucket[] = [];
  for (const pt of deduped) {
    const current = buckets[buckets.length - 1];
    if (!current || pt.slotTimeMs - current.lastMs > gapTolMs) {
      buckets.push({
        firstMs: pt.slotTimeMs,
        lastMs: pt.slotTimeMs,
        count: 1,
        rssiValues: pt.rssi !== null ? [pt.rssi] : [],
      });
    } else {
      current.lastMs = pt.slotTimeMs;
      current.count += 1;
      if (pt.rssi !== null) {
        current.rssiValues.push(pt.rssi);
      }
    }
  }

  const raw: PresenceInterval[] = [];
  for (const b of buckets) {
    let startsAtMs = b.firstMs - covHalfMs;
    let endsAtMs = b.lastMs + covHalfMs;
    if (options.clipWindow) {
      startsAtMs = Math.max(startsAtMs, options.clipWindow.startMs);
      endsAtMs = Math.min(endsAtMs, options.clipWindow.endMs);
    }
    if (endsAtMs > startsAtMs) {
      raw.push({
        startsAtMs,
        endsAtMs,
        sightingCount: b.count,
        rssiMedian: median(b.rssiValues),
      });
    }
  }

  // Ensure strictly non-overlapping after cov/2 expansion
  const merged: PresenceInterval[] = [];
  for (const iv of raw) {
    const prev = merged[merged.length - 1];
    if (!prev || iv.startsAtMs > prev.endsAtMs) {
      merged.push({ ...iv });
    } else {
      prev.endsAtMs = Math.max(prev.endsAtMs, iv.endsAtMs);
      prev.sightingCount += iv.sightingCount;
      if (prev.rssiMedian !== null && iv.rssiMedian !== null) {
        prev.rssiMedian = (prev.rssiMedian + iv.rssiMedian) / 2;
      } else if (prev.rssiMedian === null) {
        prev.rssiMedian = iv.rssiMedian;
      }
    }
  }

  return merged;
}
