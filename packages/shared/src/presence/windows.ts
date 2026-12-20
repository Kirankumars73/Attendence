export interface TimeWindow {
  startMs: number;
  endMs: number;
}

/**
 * Merges overlapping or adjacent time windows and drops empty/invalid ones.
 * Output is strictly sorted and non-overlapping.
 */
export function mergeWindows(windows: readonly TimeWindow[]): TimeWindow[] {
  const valid = windows
    .filter((w) => Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs > w.startMs)
    .map((w) => ({ startMs: w.startMs, endMs: w.endMs }))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const merged: TimeWindow[] = [];
  for (const win of valid) {
    const last = merged[merged.length - 1];
    if (!last || win.startMs > last.endMs) {
      merged.push(win);
    } else if (win.endMs > last.endMs) {
      last.endMs = win.endMs;
    }
  }
  return merged;
}

/**
 * Subtracts a set of excluded windows from a set of base windows.
 */
export function subtract(
  base: readonly TimeWindow[],
  excluded: readonly TimeWindow[],
): TimeWindow[] {
  const sortedBase = mergeWindows(base);
  const sortedExcl = mergeWindows(excluded);
  if (sortedBase.length === 0 || sortedExcl.length === 0) {
    return sortedBase;
  }

  const result: TimeWindow[] = [];
  for (const b of sortedBase) {
    let cursor = b.startMs;
    for (const e of sortedExcl) {
      if (e.endMs <= cursor) continue;
      if (e.startMs >= b.endMs) break;
      if (e.startMs > cursor) {
        result.push({ startMs: cursor, endMs: e.startMs });
      }
      cursor = Math.max(cursor, e.endMs);
      if (cursor >= b.endMs) break;
    }
    if (cursor < b.endMs) {
      result.push({ startMs: cursor, endMs: b.endMs });
    }
  }
  return result;
}

/**
 * Intersects two sets of time windows. Output is sorted and non-overlapping.
 */
export function intersect(a: readonly TimeWindow[], b: readonly TimeWindow[]): TimeWindow[] {
  const left = mergeWindows(a);
  const right = mergeWindows(b);
  const result: TimeWindow[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    const la = left[i];
    const rb = right[j];
    if (!la || !rb) break;
    const startMs = Math.max(la.startMs, rb.startMs);
    const endMs = Math.min(la.endMs, rb.endMs);
    if (endMs > startMs) {
      result.push({ startMs, endMs });
    }
    if (la.endMs <= rb.endMs) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return result;
}

export function totalDurationMs(windows: readonly TimeWindow[]): number {
  let sum = 0;
  for (const w of windows) {
    if (w.endMs > w.startMs) {
      sum += w.endMs - w.startMs;
    }
  }
  return sum;
}

export interface ActiveWindowsInput {
  sessionStartMs: number;
  sessionEndMs: number;
  breaks: readonly TimeWindow[];
  pauses: readonly TimeWindow[];
  outages: readonly TimeWindow[];
}

/**
 * Active windows = [sessionStartMs, sessionEndMs] minus pauses, breaks, and outages.
 */
export function activeWindows(input: ActiveWindowsInput): TimeWindow[] {
  if (input.sessionEndMs <= input.sessionStartMs) {
    return [];
  }
  const base: TimeWindow[] = [{ startMs: input.sessionStartMs, endMs: input.sessionEndMs }];
  const excluded: TimeWindow[] = [...input.pauses, ...input.breaks, ...input.outages];
  return subtract(base, excluded);
}
