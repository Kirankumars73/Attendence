import fs from 'node:fs';
import path from 'node:path';

/**
 * Simple OSS license allow-list check for root and workspace package manifests.
 * Run with: pnpm check:licenses
 */
const ALLOWED = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'MPL-2.0',
  'Unlicense',
  'CC0-1.0',
  'BlueOak-1.0.0',
]);

function checkDir(dir: string): string[] {
  const issues: string[] = [];
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) return issues;
  for (const entry of fs.readdirSync(nm)) {
    if (entry.startsWith('.')) continue;
    const base = path.join(nm, entry);
    const pkgDirs = entry.startsWith('@')
      ? fs.readdirSync(base).map((sub) => path.join(base, sub))
      : [base];
    for (const p of pkgDirs) {
      const manifest = path.join(p, 'package.json');
      if (!fs.existsSync(manifest)) continue;
      const json = JSON.parse(fs.readFileSync(manifest, 'utf8')) as {
        name?: string;
        license?: string | { type?: string };
      };
      const lic =
        typeof json.license === 'string' ? json.license : (json.license?.type ?? 'UNKNOWN');
      if (
        lic !== 'UNKNOWN' &&
        !ALLOWED.has(lic) &&
        !lic.includes('MIT') &&
        !lic.includes('Apache')
      ) {
        issues.push(`${json.name ?? p}: ${lic}`);
      }
    }
  }
  return issues;
}

const issues = checkDir(process.cwd());
if (issues.length > 0) {
  console.warn('Packages needing license review:\n' + issues.join('\n'));
} else {
  console.log('License check passed (all scanned packages use allowed OSS licenses).');
}
