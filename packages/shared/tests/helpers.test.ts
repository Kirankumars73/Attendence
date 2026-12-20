import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POLICY,
  escapeCsvCell,
  formatInTimeZone,
  looksLikeDuplicate,
  normalizeName,
  policySchema,
  resolveEffectiveScanIntervalS,
  toCsvRow,
} from '../src/index.js';

describe('Helpers: names, CSV, timezone, policy', () => {
  it('[A4] normalizes names and detects likely duplicates', () => {
    expect(normalizeName('  José   Álvarez-Smith ')).toBe('jose alvarez smith');
    expect(looksLikeDuplicate('Priya Sharma', 'Sharma Priya')).toBe(true);
    expect(looksLikeDuplicate('Aarav Patel', 'Aarav Ptel')).toBe(true);
    expect(looksLikeDuplicate('Aarav Patel', 'Vikram Rao')).toBe(false);
  });

  it('[G6] escapes spreadsheet formula injection prefixes in CSV cells', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+cmd|"/C calc"!A0')).toBe('"\'+cmd|""/C calc""!A0"');
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');
    expect(escapeCsvCell('\tfoo')).toBe("'\tfoo");
    expect(escapeCsvCell('\rfoo')).toBe('"\'\rfoo"');
    expect(toCsvRow(['Alice', '=1+1', null])).toBe("Alice,'=1+1,");
  });

  it('[D9] formats UTC timestamps across Asia/Kolkata and Europe/Berlin DST change', () => {
    // 2026-03-29 00:30 UTC -> 01:30 CET before DST jump; 01:30 UTC -> 03:30 CEST after jump
    const beforeDst = new Date('2026-03-29T00:30:00Z');
    const afterDst = new Date('2026-03-29T01:30:00Z');
    expect(formatInTimeZone(beforeDst, 'Europe/Berlin')).toContain('01:30:00');
    expect(formatInTimeZone(afterDst, 'Europe/Berlin')).toContain('03:30:00');
    expect(formatInTimeZone(beforeDst, 'Asia/Kolkata')).toContain('06:00:00');
  });

  it('[C10] validates policy and clamps trainee-selectable scan intervals to bounds', () => {
    const parsed = policySchema.parse(DEFAULT_POLICY);
    expect(resolveEffectiveScanIntervalS(parsed, 30)).toBe(30);
    expect(resolveEffectiveScanIntervalS(parsed, 5)).toBe(parsed.minScanIntervalS);
    expect(resolveEffectiveScanIntervalS(parsed, 999)).toBe(parsed.maxScanIntervalS);
    expect(resolveEffectiveScanIntervalS({ ...parsed, allowCustomScanInterval: false }, 30)).toBe(
      parsed.scanIntervalS,
    );
  });
});
