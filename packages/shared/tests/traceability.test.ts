import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY, computeAttendance } from '../src/index.js';

describe('Shared presence edge cases (B3, C9)', () => {
  it('[B3] filters sightings weaker than minRssi and sets weakSignal flag when >50% dropped', () => {
    const startMs = Date.UTC(2026, 11, 20, 9, 0, 0);
    const endMs = startMs + 60 * 60 * 1000;
    const sightings = Array.from({ length: 10 }, (_, i) => ({
      slotTimeMs: startMs + i * 60_000,
      verified: true,
      rssi: i < 7 ? -92 : -58, // 70% weaker than -75
    }));

    const result = computeAttendance({
      sessionStartMs: startMs,
      sessionEndMs: endMs,
      breaks: [],
      pauses: [],
      outages: [],
      sightings,
      deviceIssues: [],
      policy: { ...DEFAULT_POLICY, minRssi: -75 },
    });

    expect(result.flags).toContain('weakSignal');
    expect(result.presentSeconds).toBeLessThan(300);
  });

  it('[C9] absorbs short absences (<= gapToleranceS) into a single continuous interval', () => {
    const startMs = Date.UTC(2026, 11, 20, 9, 0, 0);
    const endMs = startMs + 20 * 60 * 1000;
    // Absent minutes 8 and 9 (3-min gap between minute 7 and minute 10 <= 180s gapToleranceS)
    const sightings = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((m) => ({
      slotTimeMs: startMs + m * 60_000,
      verified: true,
      rssi: -60,
    }));

    const result = computeAttendance({
      sessionStartMs: startMs,
      sessionEndMs: endMs,
      breaks: [],
      pauses: [],
      outages: [],
      sightings,
      deviceIssues: [],
      policy: DEFAULT_POLICY,
    });

    expect(result.intervals).toHaveLength(1);
    expect(result.status).toBe('present');
  });
});
