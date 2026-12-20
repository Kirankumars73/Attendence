import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { escapeCsvCell } from '@presence/shared';

describe('Web monochrome glass theme, CSP, print & accessibility guarantees', () => {
  it('[H3] defines reduced-transparency fallback and prefers-reduced-motion rules', () => {
    const tokens = fs.readFileSync(path.resolve(__dirname, '../src/styles/tokens.css'), 'utf8');
    const glass = fs.readFileSync(path.resolve(__dirname, '../src/styles/glass.css'), 'utf8');
    expect(tokens).toContain("data-theme='light'");
    expect(tokens).toContain('prefers-reduced-motion: reduce');
    expect(glass).toContain('prefers-reduced-transparency: reduce');
    expect(glass).toContain('data-reduce-transparency');
  });

  it('[H2] uses strictly monochrome hex/rgba colors in tokens, glass, and print styles', () => {
    const css =
      fs.readFileSync(path.resolve(__dirname, '../src/styles/tokens.css'), 'utf8') +
      fs.readFileSync(path.resolve(__dirname, '../src/styles/glass.css'), 'utf8') +
      fs.readFileSync(path.resolve(__dirname, '../src/styles/print.css'), 'utf8');
    const hexes = [...css.matchAll(/#([0-9a-fA-F]{3,6})\b/g)].map((m) => m[1] ?? '');
    for (const h of hexes) {
      const full =
        h.length === 3
          ? h
              .split('')
              .map((c) => c + c)
              .join('')
          : h;
      const r = full.slice(0, 2).toLowerCase();
      const g = full.slice(2, 4).toLowerCase();
      const b = full.slice(4, 6).toLowerCase();
      expect(r === g && g === b).toBe(true);
    }
  });

  it('[G7] enforces strict CSP in index.html without unsafe-inline or unsafe-eval', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
    expect(html).toContain("default-src 'self'");
    expect(html).toContain("script-src 'self'");
    expect(html).toContain("style-src 'self'");
    expect(html).not.toContain('unsafe-inline');
    expect(html).not.toContain('unsafe-eval');
  });

  it('[H2] [G6] provides accessible monochrome status chips, print sheet rules, and formula-safe CSV helper', () => {
    const components = fs.readFileSync(
      path.resolve(__dirname, '../src/components/glass/index.tsx'),
      'utf8',
    );
    expect(components).toContain('aria-label="Status: Present"');
    expect(components).toContain('aria-label="Status: Partial"');
    expect(components).toContain('aria-label="Status: Excused"');
    expect(components).toContain('role="dialog"');
    expect(components).toContain('aria-modal="true"');

    const printCss = fs.readFileSync(path.resolve(__dirname, '../src/styles/print.css'), 'utf8');
    expect(printCss).toContain('backdrop-filter: none');
    expect(printCss).toContain('page-break-inside: avoid');

    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
  });
});
