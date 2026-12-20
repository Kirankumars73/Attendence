/**
 * Name normalization and duplicate-detection helpers (edge case A4).
 */
export function normalizeName(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prev: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr: number[] = [i];
    const ca = a[i - 1];
    for (let j = 1; j <= b.length; j += 1) {
      const cb = b[j - 1];
      const cost = ca === cb ? 0 : 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const del = (prev[j] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(ins, del, sub);
    }
    prev = curr;
  }
  return prev[b.length] ?? 0;
}

/**
 * Heuristic check for probable duplicate names after normalization.
 * Flags exact normalized match, swapped token order, or small edit distance.
 */
export function looksLikeDuplicate(nameA: string, nameB: string): boolean {
  const a = normalizeName(nameA);
  const b = normalizeName(nameB);
  if (a.length === 0 || b.length === 0) {
    return false;
  }
  if (a === b) {
    return true;
  }
  const tokensA = a.split(' ').sort().join(' ');
  const tokensB = b.split(' ').sort().join(' ');
  if (tokensA === tokensB) {
    return true;
  }
  const maxLen = Math.max(a.length, b.length);
  if (maxLen >= 5 && levenshtein(a, b) <= 2) {
    return true;
  }
  return false;
}
