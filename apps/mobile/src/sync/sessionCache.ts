import type { ScanSessionWindow } from '../ble/scanScheduler';

export interface ActiveSessionDto {
  id: string;
  shortId: string;
  title: string;
  state: 'scheduled' | 'live' | 'paused';
  scanFrom: string;
  scanUntil: string;
  scanIntervalS: number;
  requireRelayCode: boolean;
}

export class SessionCache {
  private sessions: ActiveSessionDto[] = [];
  private fetchedAtMs: number | null = null;

  constructor(private readonly ttlMs = 30 * 60 * 1000) {}

  update(sessions: ActiveSessionDto[], nowMs: number): void {
    this.sessions = sessions;
    this.fetchedAtMs = nowMs;
  }

  isStale(nowMs: number): boolean {
    if (this.fetchedAtMs === null) return true;
    return nowMs - this.fetchedAtMs > this.ttlMs;
  }

  getAll(nowMs: number): ActiveSessionDto[] {
    if (this.fetchedAtMs === null) return [];
    // Keep cached sessions until their scanUntil passes or cache expires.
    return this.sessions.filter((s) => Date.parse(s.scanUntil) >= nowMs || !this.isStale(nowMs));
  }

  toScanWindows(nowMs: number): ScanSessionWindow[] {
    return this.getAll(nowMs).map((s) => ({
      id: s.id,
      shortId: s.shortId,
      scanFromMs: Date.parse(s.scanFrom),
      scanUntilMs: Date.parse(s.scanUntil),
      scanIntervalS: s.scanIntervalS,
    }));
  }
}
