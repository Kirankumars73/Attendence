const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Escapes a single CSV cell to prevent spreadsheet formula injection (G6)
 * and conforms to RFC 4180 quoting rules.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  const neutralized = FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function toCsvRow(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map((c) => escapeCsvCell(c)).join(',');
}
