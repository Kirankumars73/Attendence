import {
  SLOT_MS,
  computeBeaconToken,
  computeRelayCode,
  encodeBeaconPayload,
  slotFromMs,
  slotStartMs,
} from '@presence/shared';
import type { BleAdvertiser } from './advertiser';

export type BeaconLoopHealth = 'off' | 'live' | 'degraded' | 'superseded';

export interface BeaconLoopSnapshot {
  health: BeaconLoopHealth;
  lastSlot: number | null;
  relayCode: string | null;
  errors: string[];
}

export interface BeaconLoopOptions {
  shortId: string;
  sessionSecret: Uint8Array;
  advertiser: Pick<
    BleAdvertiser,
    'capabilityCheck' | 'startAdvertising' | 'updatePayload' | 'stopAdvertising'
  >;
  nowMs: () => number;
  onSnapshot?: (snap: BeaconLoopSnapshot) => void;
}

/**
 * Trainer BLE beacon loop (B5, B7, B13, F2).
 * Depends solely on the derived session secret + synced clock offset, rotating the 17-byte
 * payload on every 30-second slot boundary and recovering via watchdog backoff.
 */
export class BeaconLoop {
  private running = false;
  private advertising = false;
  private health: BeaconLoopHealth = 'off';
  private lastSlot: number | null = null;
  private relayCode: string | null = null;
  private errors: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private consecutiveFailures = 0;

  constructor(private readonly opts: BeaconLoopOptions) {}

  getSnapshot(): BeaconLoopSnapshot {
    return {
      health: this.health,
      lastSlot: this.lastSlot,
      relayCode: this.relayCode,
      errors: [...this.errors],
    };
  }

  async start(): Promise<void> {
    if (this.running) return;
    const cap = await this.opts.advertiser.capabilityCheck();
    if (!cap.supported) {
      this.health = 'off';
      this.errors = [cap.reason ?? 'BEACON_UNSUPPORTED'];
      this.emit();
      throw new Error(cap.message ?? 'BEACON_UNSUPPORTED');
    }
    this.running = true;
    await this.rotateOrRestart();
  }

  async stop(reason: 'off' | 'superseded' = 'off'): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.advertising) {
      try {
        await this.opts.advertiser.stopAdvertising();
      } catch {
        // ignore stop errors on teardown
      }
      this.advertising = false;
    }
    this.health = reason;
    this.emit();
  }

  async rotateOrRestart(): Promise<void> {
    if (!this.running) return;
    const now = this.opts.nowMs();
    const slot = slotFromMs(now);
    const token = computeBeaconToken(this.opts.sessionSecret, slot);
    const payload = encodeBeaconPayload({
      shortId: this.opts.shortId,
      slot,
      token,
    });

    try {
      if (!this.advertising) {
        await this.opts.advertiser.startAdvertising(payload);
        this.advertising = true;
      } else {
        await this.opts.advertiser.updatePayload(payload);
      }
      this.consecutiveFailures = 0;
      this.lastSlot = slot;
      this.relayCode = computeRelayCode(this.opts.sessionSecret, slot);
      this.health = 'live';
      this.errors = [];
      this.emit();

      const nextSlotAt = slotStartMs(slot + 1);
      const delayMs = Math.max(500, nextSlotAt - this.opts.nowMs());
      this.scheduleNext(delayMs);
    } catch (err) {
      this.advertising = false;
      this.consecutiveFailures += 1;
      const msg = err instanceof Error ? err.message : 'ADVERTISE_ERROR';
      this.errors = [msg];
      this.health = 'degraded';
      this.emit();

      const backoffMs = Math.min(SLOT_MS, 2_000 * 2 ** (this.consecutiveFailures - 1));
      this.scheduleNext(backoffMs);
    }
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.rotateOrRestart();
    }, delayMs);
  }

  private emit(): void {
    this.opts.onSnapshot?.(this.getSnapshot());
  }
}
