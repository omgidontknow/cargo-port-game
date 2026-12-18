// File-size review prompt (ARCH_PRINCIPLES, overnight 2026-12-18): warns about source files over LIMIT lines that
// docs/file-size-reviewed.md doesn't list, or that grew more than 20% since they were reviewed. Never fails the check.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const LIMIT = 500, GROWTH = 1.2;
const root = process.cwd();
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : []; });
const reviewed = new Map();
const doc = join(root, 'docs/file-size-reviewed.md');
if (existsSync(doc)) for (const m of readFileSync(doc, 'utf8').matchAll(/^\|\s*`([^`]+)`\s*\|\s*(\d+)\s*\|/gm)) reviewed.set(m[1], Number(m[2]));
const warn = [];
for (const f of walk(join(root, 'src'))) {
  const rel = relative(root, f).replaceAll('\\', '/');
  const n = readFileSync(f, 'utf8').split('\n').length;
  if (n <= LIMIT) continue;
  const at = reviewed.get(rel);
  if (at === undefined) warn.push(`${rel}: ${n} lines, not reviewed`);
  else if (n > at * GROWTH) warn.push(`${rel}: ${n} lines, up ${Math.round((n / at - 1) * 100)}% since its review at ${at}`);
}
if (warn.length) {
  console.warn(`\nFile-size review prompt (over ${LIMIT} lines): split, or add to docs/file-size-reviewed.md with a reason.`);
  for (const w of warn) console.warn('  - ' + w);
} else console.log('File sizes: nothing to review.');
