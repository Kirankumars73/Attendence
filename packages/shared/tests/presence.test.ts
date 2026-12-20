import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DEFAULT_POLICY,
  buildIntervals,
  computeAttendance,
  detectBeaconOutages,
  isPresentNowNofM,
  totalDurationMs,
} from '../src/index.js';

const MIN = 60_000;
const BASE = Date.UTC(2026, 0, 1, 9, 0, 0, 0);

function minuteSightings(minutes: number[], rssi?: number) {
  return minutes.map((m, idx) => ({
    slotTimeMs: BASE + m * MIN,
    verified: true,
    rssi: rssi ?? -58 - (idx % 9),
    receivedAtMs: BASE + m * MIN + 5_000,
  }));
}

describe('Presence engine worked examples & edge cases', () => {
  it('[D1] worked example 1: 60-min session, sightings 0-19 & 25-59 => 54.5 min (90.83%), present, no flags', () => {
    const mins = [
      ...Array.from({ length: 20 }, (_, i) => i),
      ...Array.from({ length: 35 }, (_, i) => i + 25),
    ];
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 60 * MIN,
      breaks: [],
      pauses: [],
      outages: [],
      policy: DEFAULT_POLICY,
      sightings: minuteSightings(mins),
    });

    expect(result.presentSeconds).toBe(54.5 * 60);
    expect(result.activeSeconds).toBe(60 * 60);
    expect(result.percent).toBe(90.83);
    expect(result.status).toBe('present');
    expect(result.flags).toEqual([]);
  });

  it('[D3] worked example 2: scheduled break 20-25 => active 55 min, present 54 min (98.18%)', () => {
    const mins = [
      ...Array.from({ length: 20 }, (_, i) => i),
      ...Array.from({ length: 35 }, (_, i) => i + 25),
    ];
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 60 * MIN,
      breaks: [{ startMs: BASE + 20 * MIN, endMs: BASE + 25 * MIN }],
      pauses: [],
      outages: [],
      policy: DEFAULT_POLICY,
      sightings: minuteSightings(mins),
    });

    expect(result.activeSeconds).toBe(55 * 60);
    expect(result.presentSeconds).toBe(54 * 60);
    expect(result.percent).toBe(98.18);
    expect(result.status).toBe('present');
  });

  it('[D1] worked example 3: 2-minute hole does not split; 4-minute hole splits', () => {
    const twoMinHole = buildIntervals(
      [
        { slotTimeMs: BASE + 0 * MIN, rssi: -60 },
        { slotTimeMs: BASE + 2 * MIN, rssi: -60 },
      ],
      { scanIntervalS: 60, gapToleranceS: 180 },
    );
    expect(twoMinHole).toHaveLength(1);

    const fourMinHole = buildIntervals(
      [
        { slotTimeMs: BASE + 0 * MIN, rssi: -60 },
        { slotTimeMs: BASE + 4 * MIN, rssi: -60 },
      ],
      { scanIntervalS: 60, gapToleranceS: 180 },
    );
    expect(fourMinHole).toHaveLength(2);
  });

  it('[D2] flags late arrival and early leave when beyond grace periods', () => {
    const mins = Array.from({ length: 20 }, (_, i) => i + 15); // 15..34 of 60
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 60 * MIN,
      breaks: [],
      pauses: [],
      outages: [],
      policy: DEFAULT_POLICY,
      sightings: minuteSightings(mins),
    });
    expect(result.flags).toContain('late');
    expect(result.flags).toContain('leftEarly');
    expect(result.status).toBe('partial');
  });

  it('[D4] excludes paused windows from both numerator and denominator', () => {
    const mins = Array.from({ length: 61 }, (_, i) => i);
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 60 * MIN,
      breaks: [],
      pauses: [{ startMs: BASE + 10 * MIN, endMs: BASE + 20 * MIN }],
      outages: [],
      policy: DEFAULT_POLICY,
      sightings: minuteSightings(mins),
    });
    expect(result.activeSeconds).toBe(50 * 60);
    expect(result.presentSeconds).toBe(50 * 60);
    expect(result.percent).toBe(100);
  });

  it('[D10] returns excused with noActiveTime when activeSeconds is 0', () => {
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 30 * MIN,
      breaks: [{ startMs: BASE, endMs: BASE + 30 * MIN }],
      pauses: [],
      outages: [],
      policy: DEFAULT_POLICY,
      sightings: [],
    });
    expect(result.status).toBe('excused');
    expect(result.flags).toContain('noActiveTime');
    expect(result.percent).toBe(0);
  });

  it('[B2] sets relayUnverified when requireRelayCode is true and trainee has not verified', () => {
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 30 * MIN,
      breaks: [],
      pauses: [],
      outages: [],
      policy: { ...DEFAULT_POLICY, requireRelayCode: true },
      sightings: minuteSightings([0, 1, 2, 3, 4, 5]),
      relayCodeVerified: false,
    });
    expect(result.flags).toContain('relayUnverified');
  });

  it('[B2] flags suspiciousConstantRssi when 8+ verified sightings share identical RSSI', () => {
    const result = computeAttendance({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 30 * MIN,
      breaks: [],
      pauses: [],
      outages: [],
      policy: DEFAULT_POLICY,
      sightings: minuteSightings([0, 1, 2, 3, 4, 5, 6, 7, 8], -50),
    });
    expect(result.flags).toContain('suspiciousConstantRssi');
  });

  it('[B6] detectBeaconOutages catches heartbeat gap and auto sighting gap', () => {
    const outages = detectBeaconOutages({
      sessionStartMs: BASE,
      sessionEndMs: BASE + 30 * MIN,
      verifiedSightingTimesMs: [BASE + 1 * MIN, BASE + 2 * MIN, BASE + 10 * MIN, BASE + 11 * MIN],
      heartbeats: [
        { atMs: BASE + 0 * MIN, advertising: true },
        { atMs: BASE + 1 * MIN, advertising: true },
        { atMs: BASE + 10 * MIN, advertising: true },
        { atMs: BASE + 29 * MIN, advertising: true },
      ],
      outageThresholdS: 180,
      autoDetectOutages: true,
    });
    expect(outages.some((o) => o.source === 'heartbeat')).toBe(true);
    expect(outages.some((o) => o.source === 'auto')).toBe(true);
  });

  it('[C1] live N-of-M surfaces bt_off and beacon_silent accurately', () => {
    expect(
      isPresentNowNofM({
        sightings: [],
        nowMs: BASE + 10 * MIN,
        scanIntervalS: 60,
        btState: 'off',
      }),
    ).toBe('bt_off');

    expect(
      isPresentNowNofM({
        sightings: [{ slotTimeMs: BASE + 9 * MIN, verified: true }],
        nowMs: BASE + 10 * MIN,
        scanIntervalS: 60,
        beaconSilent: true,
      }),
    ).toBe('beacon_silent');

    expect(
      isPresentNowNofM({
        sightings: [
          { slotTimeMs: BASE + 9 * MIN, verified: true },
          { slotTimeMs: BASE + 8 * MIN, verified: true },
        ],
        nowMs: BASE + 10 * MIN,
        scanIntervalS: 60,
      }),
    ).toBe('detected');
  });

  it('[D1] property tests: monotonicity, bounds, non-overlap, order independence, determinism', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 60 }), { maxLength: 60 }),
        fc.integer({ min: 0, max: 60 }),
        fc.array(
          fc.record({
            s: fc.integer({ min: 0, max: 55 }),
            d: fc.integer({ min: 1, max: 5 }),
          }),
          { maxLength: 5 },
        ),
        (mins, extraMin, rawBreaks) => {
          const baseBreaks = rawBreaks.map((b) => ({
            startMs: BASE + b.s * MIN,
            endMs: BASE + (b.s + b.d) * MIN,
          }));
          const sightings = mins.map((m) => ({
            slotTimeMs: BASE + m * MIN,
            verified: true,
            rssi: -60 - (m % 15),
          }));

          const r1 = computeAttendance({
            sessionStartMs: BASE,
            sessionEndMs: BASE + 60 * MIN,
            breaks: baseBreaks,
            pauses: [],
            outages: [],
            policy: DEFAULT_POLICY,
            sightings,
          });

          // Bounds
          expect(r1.percent).toBeGreaterThanOrEqual(0);
          expect(r1.percent).toBeLessThanOrEqual(100);

          // Sorted non-overlapping intervals
          for (let i = 1; i < r1.intervals.length; i += 1) {
            const prev = r1.intervals[i - 1];
            const curr = r1.intervals[i];
            if (prev && curr) {
              expect(curr.startsAtMs).toBeGreaterThan(prev.endsAtMs);
            }
          }

          // Adding a sighting never decreases presentSeconds
          const rMore = computeAttendance({
            sessionStartMs: BASE,
            sessionEndMs: BASE + 60 * MIN,
            breaks: baseBreaks,
            pauses: [],
            outages: [],
            policy: DEFAULT_POLICY,
            sightings: [
              ...sightings,
              { slotTimeMs: BASE + extraMin * MIN, verified: true, rssi: -60 },
            ],
          });
          expect(rMore.presentSeconds).toBeGreaterThanOrEqual(r1.presentSeconds);

          // Adding a break never increases activeSeconds
          const rMoreBreak = computeAttendance({
            sessionStartMs: BASE,
            sessionEndMs: BASE + 60 * MIN,
            breaks: [...baseBreaks, { startMs: BASE + 10 * MIN, endMs: BASE + 15 * MIN }],
            pauses: [],
            outages: [],
            policy: DEFAULT_POLICY,
            sightings,
          });
          expect(rMoreBreak.activeSeconds).toBeLessThanOrEqual(r1.activeSeconds);

          // Order independence & determinism
          const reversed = [...sightings].reverse();
          const rRev = computeAttendance({
            sessionStartMs: BASE,
            sessionEndMs: BASE + 60 * MIN,
            breaks: baseBreaks,
            pauses: [],
            outages: [],
            policy: DEFAULT_POLICY,
            sightings: reversed,
          });
          expect(JSON.stringify(rRev)).toBe(JSON.stringify(r1));
        },
      ),
      { numRuns: 100 },
    );

    // Sanity check totalDurationMs
    expect(totalDurationMs([{ startMs: 0, endMs: 1000 }])).toBe(1000);
  });
});
