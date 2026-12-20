import {
  MAX_SIGHTING_BATCH_SIZE,
  type SightingItemInput,
  type SightingItemResult,
} from '@presence/shared';
import type { SightingQueue } from './sightingQueue';

export interface FlushResult {
  uploaded: number;
  accepted: number;
  duplicates: number;
  permanentRejected: number;
  transientRetained: number;
  remaining: number;
}

export type UploadBatchFn = (input: {
  clientBatchId: string;
  items: SightingItemInput[];
}) => Promise<{ results: SightingItemResult[] }>;

export function computeBackoffWithJitterMs(
  attempt: number,
  randomFn: () => number = Math.random,
): number {
  const base = Math.min(60_000, 1_500 * 2 ** Math.max(0, attempt));
  const jitter = Math.floor(base * 0.3 * randomFn());
  return base + jitter;
}

function makeUuid(randomFn: () => number = Math.random): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  const hex = (n: number) =>
    Array.from({ length: n }, () => Math.floor(randomFn() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

/**
 * Drains queued sightings in <= 200-item batches (E1, E2, E3, C5).
 * Deletes accepted, duplicate, and permanent rejections; keeps transient failures.
 */
export async function flushQueue(
  queue: SightingQueue,
  uploadBatch: UploadBatchFn,
  nowMs: number,
): Promise<FlushResult> {
  await queue.compactAndPrune(nowMs);

  let uploaded = 0;
  let accepted = 0;
  let duplicates = 0;
  let permanentRejected = 0;
  let transientRetained = 0;

  for (;;) {
    const batch = await queue.peekBatch(MAX_SIGHTING_BATCH_SIZE);
    if (batch.length === 0) break;

    const payloadItems: SightingItemInput[] = batch.map(
      ({ id: _id, queuedAtMs: _q, ...rest }) => rest,
    );
    const res = await uploadBatch({
      clientBatchId: makeUuid(),
      items: payloadItems,
    });

    const toDelete: string[] = [];
    for (const r of res.results) {
      const target = batch[r.index];
      if (!target) continue;
      if (r.status === 'accepted') {
        accepted += 1;
        toDelete.push(target.id);
      } else if (r.status === 'duplicate') {
        duplicates += 1;
        toDelete.push(target.id);
      } else if (r.transient) {
        transientRetained += 1;
      } else {
        permanentRejected += 1;
        toDelete.push(target.id);
      }
    }

    uploaded += batch.length;
    await queue.removeIds(toDelete);

    if (toDelete.length === 0) {
      // Every item in this batch was transient; stop looping to avoid spinning.
      break;
    }
    if (batch.length < MAX_SIGHTING_BATCH_SIZE) break;
  }

  return {
    uploaded,
    accepted,
    duplicates,
    permanentRejected,
    transientRetained,
    remaining: await queue.count(),
  };
}
