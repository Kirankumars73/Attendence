import { MAX_QUEUE_SIZE, SLOT_MS, type SightingItemInput } from '@presence/shared';

export interface QueuedSighting extends SightingItemInput {
  id: string;
  queuedAtMs: number;
}

export interface SightingQueueStore {
  listAll(): Promise<QueuedSighting[]>;
  upsert(item: QueuedSighting): Promise<void>;
  deleteByIds(ids: string[]): Promise<void>;
  replaceAll(items: QueuedSighting[]): Promise<void>;
}

/**
 * Persistent sighting queue with compaction per (sessionShortId, slot),
 * 5,000-item cap, and stale-item pruning (C5, C6).
 */
export class SightingQueue {
  constructor(
    private readonly store: SightingQueueStore,
    private readonly maxSize = MAX_QUEUE_SIZE,
    private readonly maxUploadLagHours = 48,
  ) {}

  async enqueue(item: SightingItemInput, nowMs: number): Promise<void> {
    const id = `${item.sessionShortId.toLowerCase()}:${item.slot}`;
    const existing = await this.store.listAll();
    const prev = existing.find((e) => e.id === id);

    // Compact duplicate (sessionShortId, slot) keeping verified + strongest RSSI (C6).
    if (prev) {
      if (prev.verified && !item.verified) return;
      const prevRssi = prev.rssi ?? -999;
      const nextRssi = item.rssi ?? -999;
      if (prev.verified === item.verified && nextRssi <= prevRssi) return;
    }

    await this.store.upsert({
      ...item,
      sessionShortId: item.sessionShortId.toLowerCase(),
      id,
      queuedAtMs: nowMs,
    });

    await this.compactAndPrune(nowMs);
  }

  async compactAndPrune(nowMs: number): Promise<void> {
    const maxLagMs = this.maxUploadLagHours * 60 * 60 * 1000;
    const all = await this.store.listAll();
    const byKey = new Map<string, QueuedSighting>();

    for (const item of all) {
      const slotMs = item.slot * SLOT_MS;
      if (nowMs - slotMs > maxLagMs) continue; // drop items older than max_upload_lag_hours (C6)
      const key = `${item.sessionShortId.toLowerCase()}:${item.slot}`;
      const cur = byKey.get(key);
      if (!cur) {
        byKey.set(key, item);
        continue;
      }
      if (item.verified && !cur.verified) {
        byKey.set(key, item);
      } else if (item.verified === cur.verified && (item.rssi ?? -999) > (cur.rssi ?? -999)) {
        byKey.set(key, item);
      }
    }

    let compacted = [...byKey.values()].sort((a, b) => a.slot - b.slot);
    if (compacted.length > this.maxSize) {
      compacted = compacted.slice(compacted.length - this.maxSize);
    }

    await this.store.replaceAll(compacted);
  }

  async peekBatch(limit: number): Promise<QueuedSighting[]> {
    const all = await this.store.listAll();
    return all.sort((a, b) => a.slot - b.slot).slice(0, limit);
  }

  async removeIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.store.deleteByIds(ids);
  }

  async count(): Promise<number> {
    const all = await this.store.listAll();
    return all.length;
  }
}

export function createInMemoryQueueStore(): SightingQueueStore {
  const map = new Map<string, QueuedSighting>();
  return {
    listAll: () => Promise.resolve([...map.values()]),
    upsert: (item) => {
      map.set(item.id, item);
      return Promise.resolve();
    },
    deleteByIds: (ids) => {
      for (const id of ids) map.delete(id);
      return Promise.resolve();
    },
    replaceAll: (items) => {
      map.clear();
      for (const item of items) map.set(item.id, item);
      return Promise.resolve();
    },
  };
}
