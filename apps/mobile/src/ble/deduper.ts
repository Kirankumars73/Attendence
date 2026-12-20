import type { ParsedSighting } from './parse';

/**
 * Keeps at most one sighting per (sessionShortId, slot), retaining the strongest RSSI (B10).
 */
export class SightingDeduper {
  private readonly entries = new Map<string, ParsedSighting>();

  private key(sessionShortId: string, slot: number): string {
    return `${sessionShortId.toLowerCase()}:${slot}`;
  }

  record(sighting: ParsedSighting): { accepted: boolean; sighting: ParsedSighting } {
    const k = this.key(sighting.sessionShortId, sighting.slot);
    const prev = this.entries.get(k);
    if (!prev) {
      this.entries.set(k, sighting);
      return { accepted: true, sighting };
    }

    // Prefer verified payloads over weak sightings.
    if (sighting.verified && !prev.verified) {
      this.entries.set(k, sighting);
      return { accepted: true, sighting };
    }
    if (!sighting.verified && prev.verified) {
      return { accepted: false, sighting: prev };
    }

    const prevRssi = prev.rssi ?? -999;
    const nextRssi = sighting.rssi ?? -999;
    if (nextRssi > prevRssi) {
      this.entries.set(k, sighting);
      return { accepted: true, sighting };
    }
    return { accepted: false, sighting: prev };
  }

  pruneOlderThan(minSlot: number): void {
    for (const [k, item] of this.entries) {
      if (item.slot < minSlot) {
        this.entries.delete(k);
      }
    }
  }

  size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
