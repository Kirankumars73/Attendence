import { APP_SERVICE_UUID, slotFromMs, type SightingAppState } from '@presence/shared';
import { SightingDeduper } from './deduper';
import { parseAdvertisement, type ParsedSighting } from './parse';
import { ScanScheduler, type ScanSessionWindow } from './scanScheduler';
import type { BleScannerAdapter, ScannedAdvertisement } from './scanner';

export interface ScanSupervisorOptions {
  scanner: Pick<BleScannerAdapter, 'startFilteredScan' | 'stopScan'>;
  platform: 'android' | 'ios';
  nowMs: () => number;
  getAppState: () => SightingAppState;
  getWindows: () => ScanSessionWindow[];
  onSighting: (sighting: ParsedSighting) => void;
  onStateChange?: (status: { scanning: boolean; reason: string }) => void;
  onError?: (err: Error) => void;
}

/**
 * Single-instance BLE scan supervisor (C8, C10, B8, B10).
 * Ensures idempotent start/stop, never spawns duplicate scan loops, and scans only
 * inside active session windows.
 */
export class ScanSupervisor {
  private readonly scheduler = new ScanScheduler();
  private readonly deduper = new SightingDeduper();
  private running = false;
  private scanning = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private consecutiveErrors = 0;

  constructor(private readonly opts: ScanSupervisorOptions) {}

  isRunning(): boolean {
    return this.running;
  }

  isScanning(): boolean {
    return this.scanning;
  }

  start(): void {
    if (this.running) return; // C8: single-instance guard
    this.running = true;
    this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.scanning) {
      this.opts.scanner.stopScan();
      this.scanning = false;
      this.opts.onStateChange?.({ scanning: false, reason: 'stopped' });
    }
  }

  refresh(): void {
    if (!this.running) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.tick();
  }

  private tick(): void {
    if (!this.running) return;
    const now = this.opts.nowMs();
    const windows = this.opts.getWindows();
    const decision = this.scheduler.evaluateStart(windows, now, this.opts.platform);

    if (!decision.shouldScan) {
      if (this.scanning && decision.reason === 'outside_windows') {
        this.opts.scanner.stopScan();
        this.scanning = false;
        this.opts.onStateChange?.({ scanning: false, reason: decision.reason });
      }
      this.scheduleNext(decision.nextCheckDelayMs);
      return;
    }

    if (!this.scanning) {
      this.scheduler.recordScanStart(now);
      this.scanning = true;
      this.opts.onStateChange?.({ scanning: true, reason: 'active_window' });
      this.opts.scanner.startFilteredScan(
        APP_SERVICE_UUID,
        (adv) => {
          this.handleAdvertisement(adv, decision.activeWindows);
        },
        (err) => {
          this.handleScanError(err);
        },
      );
    }

    this.deduper.pruneOlderThan(slotFromMs(now) - 20);
    this.scheduleNext(decision.nextCheckDelayMs);
  }

  private handleAdvertisement(adv: ScannedAdvertisement, activeWindows: ScanSessionWindow[]): void {
    const now = this.opts.nowMs();
    const fallback = activeWindows.length === 1 ? activeWindows[0] : undefined;
    const parsed = parseAdvertisement({
      manufacturerDataBase64: adv.manufacturerDataBase64,
      serviceDataBase64: adv.serviceDataBase64,
      rssi: adv.rssi,
      hasServiceUuid: adv.hasServiceUuid,
      appState: this.opts.getAppState(),
      ...(fallback
        ? {
            fallbackSessionShortId: fallback.shortId,
            fallbackSlot: slotFromMs(now),
          }
        : {}),
    });
    if (!parsed) return;

    // Only accept sightings for sessions in this cohort's active scan windows (B4).
    const known = activeWindows.some((w) => w.shortId.toLowerCase() === parsed.sessionShortId);
    if (!known) return;

    const deduped = this.deduper.record(parsed);
    if (deduped.accepted) {
      this.consecutiveErrors = 0;
      this.opts.onSighting(deduped.sighting);
    }
  }

  private handleScanError(err: Error): void {
    this.opts.onError?.(err);
    this.opts.scanner.stopScan();
    this.scanning = false;
    this.opts.onStateChange?.({ scanning: false, reason: 'error_backoff' });
    this.consecutiveErrors += 1;
    const backoffMs = Math.min(30_000, 2_000 * 2 ** (this.consecutiveErrors - 1));
    this.scheduleNext(backoffMs);
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(
      () => {
        this.tick();
      },
      Math.max(1_000, Math.min(delayMs, 60_000)),
    );
  }
}
