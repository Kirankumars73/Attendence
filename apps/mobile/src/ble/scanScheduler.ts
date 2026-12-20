export interface ScanSessionWindow {
  id: string;
  shortId: string;
  scanFromMs: number;
  scanUntilMs: number;
  scanIntervalS: number;
}

export interface ScanSchedulerDecision {
  shouldScan: boolean;
  reason: 'active_window' | 'outside_windows' | 'android_rate_limit' | 'cooldown';
  nextCheckDelayMs: number;
  activeWindows: ScanSessionWindow[];
}

const ANDROID_THROTTLE_WINDOW_MS = 30_000;
const ANDROID_MAX_STARTS_PER_WINDOW = 4; // stay safely below Android's 5-starts/30s ceiling (B8)
const MIN_GAP_BETWEEN_STARTS_MS = 10_000;

/**
 * Pure, clock-injected scheduler enforcing:
 *  - C10: scanning only inside [scanFromMs, scanUntilMs]
 *  - B8: Android scan-start throttling (max 4 starts per 30 s, >= 10 s apart)
 */
export class ScanScheduler {
  private readonly startTimestampsMs: number[] = [];

  activeWindowsAt(windows: ScanSessionWindow[], nowMs: number): ScanSessionWindow[] {
    return windows.filter((w) => nowMs >= w.scanFromMs && nowMs <= w.scanUntilMs);
  }

  evaluateStart(
    windows: ScanSessionWindow[],
    nowMs: number,
    platform: 'android' | 'ios',
  ): ScanSchedulerDecision {
    const active = this.activeWindowsAt(windows, nowMs);
    if (active.length === 0) {
      const future = windows
        .filter((w) => w.scanFromMs > nowMs)
        .sort((a, b) => a.scanFromMs - b.scanFromMs)[0];
      const nextCheckDelayMs = future ? Math.max(1_000, future.scanFromMs - nowMs) : 60_000;
      return {
        shouldScan: false,
        reason: 'outside_windows',
        nextCheckDelayMs,
        activeWindows: [],
      };
    }

    if (platform === 'android') {
      const cutoff = nowMs - ANDROID_THROTTLE_WINDOW_MS;
      while (this.startTimestampsMs.length > 0 && (this.startTimestampsMs[0] ?? 0) <= cutoff) {
        this.startTimestampsMs.shift();
      }

      const lastStart = this.startTimestampsMs[this.startTimestampsMs.length - 1];
      if (lastStart !== undefined && nowMs - lastStart < MIN_GAP_BETWEEN_STARTS_MS) {
        return {
          shouldScan: false,
          reason: 'cooldown',
          nextCheckDelayMs: MIN_GAP_BETWEEN_STARTS_MS - (nowMs - lastStart),
          activeWindows: active,
        };
      }

      if (this.startTimestampsMs.length >= ANDROID_MAX_STARTS_PER_WINDOW) {
        const oldest = this.startTimestampsMs[0] ?? nowMs;
        return {
          shouldScan: false,
          reason: 'android_rate_limit',
          nextCheckDelayMs: Math.max(1_000, oldest + ANDROID_THROTTLE_WINDOW_MS - nowMs),
          activeWindows: active,
        };
      }
    }

    return {
      shouldScan: true,
      reason: 'active_window',
      nextCheckDelayMs: 15_000,
      activeWindows: active,
    };
  }

  recordScanStart(nowMs: number): void {
    this.startTimestampsMs.push(nowMs);
  }

  recentStartsCount(nowMs: number): number {
    const cutoff = nowMs - ANDROID_THROTTLE_WINDOW_MS;
    return this.startTimestampsMs.filter((t) => t > cutoff).length;
  }
}
