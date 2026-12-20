/**
 * RTT-corrected server clock offset tracker (C7, B7, E6).
 * Estimates serverNow() = localNow() + offsetMs.
 */
export class ServerTimeSync {
  private offsetMs = 0;
  private lastSyncedAtMs: number | null = null;

  getOffsetMs(): number {
    return this.offsetMs;
  }

  getLastSyncedAtMs(): number | null {
    return this.lastSyncedAtMs;
  }

  serverNow(localNowMs: number): number {
    return Math.round(localNowMs + this.offsetMs);
  }

  async syncServerTime(
    fetchServerTimeMs: () => Promise<number>,
    localNowMs: () => number,
  ): Promise<number> {
    const t0 = localNowMs();
    const serverTimeMs = await fetchServerTimeMs();
    const t1 = localNowMs();
    const rtt = Math.max(0, t1 - t0);
    const localMid = t0 + rtt / 2;
    this.offsetMs = serverTimeMs - localMid;
    this.lastSyncedAtMs = t1;
    return this.offsetMs;
  }
}
