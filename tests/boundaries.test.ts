import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The sim is headless and deterministic (CLAUDE.md, ARCH_PRINCIPLES 1): nothing in src/sim may import the views,
 * input, game loop or DOM, or read the wall clock, Math.random or the environment.
 */
const ROOT = join(__dirname, '../src/sim');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
});
/** Comments and string contents removed (a "trouble window" in a comment is no DOM). */
const code = (s: string) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1')
  .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");

const BANNED: [RegExp, string][] = [
  [/\bdocument\./, 'document'],
  [/\bwindow\./, 'window'],
  [/\blocalStorage\b/, 'localStorage'],
  [/\bnew Date\b|\bDate\.now\b/, 'wall clock (Date)'],
  [/\bperformance\.now\b/, 'wall clock (performance)'],
  [/\bMath\.random\b/, 'Math.random'],
  [/\bprocess\.env\b/, 'process.env'],
  [/\b(setTimeout|setInterval|requestAnimationFrame)\s*\(/, 'timers'],
];

describe('sim boundaries', () => {
  it('catches what it should (must fail when broken)', () => {
    const hit = (src: string) => BANNED.filter(([re]) => re.test(code(src))).map(([, w]) => w);
    expect(hit('const t = Date.now();')).toEqual(['wall clock (Date)']);
    expect(hit('if (Math.random() < 0.5) {}')).toEqual(['Math.random']);
    expect(hit('document.body.append(x);')).toEqual(['document']);
    expect(hit("// the trouble window.\nconst s = 'window.open';")).toEqual([]);
  });
  for (const f of files(ROOT)) {
    const rel = f.slice(ROOT.length + 1);
    it(rel, () => {
      const raw = readFileSync(f, 'utf8');
      const imports = [...raw.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
      for (const p of imports) expect(p, `${rel} imports ${p}`).not.toMatch(/(^|\/)(view|input|game)(\/|$)/);
      const c = code(raw);
      for (const [re, what] of BANNED) expect(re.test(c), `${rel} uses ${what}`).toBe(false);
    });
  }
});
