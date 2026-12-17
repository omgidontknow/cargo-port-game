/**
 * The rail rules, exhaustively on a coarse grid (RAIL_REWORK_PLAN R3): every start layout and every queue of positions
 * up to a size must finish, never break the gap (G1), never starve (G2) and never make an impossible request (G5).
 */
import { describe, expect, it } from 'vitest';
import { workRange, type RailConfig } from '../src/sim/quay/rail';
import { mkWorld, runOut, done } from './helpers/railsim';

const CFG: RailConfig = { gap: 20, min: 20, max: 395, behind: true, fixes: true };

/** All x layouts of n cranes on a grid, G apart. */
function layouts(n: number, step: number): number[][] {
  const out: number[][] = [];
  const rec = (i: number, from: number, acc: number[]) => {
    if (i === n) { out.push(acc); return; }
    for (let x = from; x <= CFG.max - (n - 1 - i) * CFG.gap; x += step) rec(i + 1, x + CFG.gap, [...acc, x]);
  };
  rec(0, CFG.min, []);
  return out;
}
/** All queues (length ≤ len) of single-bay positions on a grid inside crane k's work range. */
function queues(k: number, n: number, step: number, len: number): number[][] {
  const r = workRange(k, n, CFG);
  const pts: number[] = [];
  for (let x = r.lo; x <= r.hi; x += step) pts.push(x);
  let out: number[][] = [[]];
  let last: number[][] = [[]];
  for (let l = 0; l < len; l++) { last = last.flatMap((q) => pts.map((p) => [...q, p])); out = out.concat(last); }
  return out;
}

function check(n: number, xStep: number, qStep: number, len: number, speed: number): number {
  let count = 0;
  const fails: string[] = [];
  const qs = Array.from({ length: n }, (_, k) => queues(k, n, qStep, len));
  for (const xs of layouts(n, xStep)) {
    const rec = (k: number, acc: number[][]) => {
      if (k === n) {
        count++;
        const spec = xs.map((x, i) => ({ x, queue: acc[i].map((p) => [p, p, p, 3] as [number, number, number, number]) }));
        const w = mkWorld(spec);
        try { runOut(w, CFG, 3000, speed); if (!done(w)) throw new Error('starved'); } catch (e) { if (fails.length < 3) fails.push(`${(e as Error).message} ${JSON.stringify(spec)}`); }
        return;
      }
      for (const q of qs[k]) rec(k + 1, [...acc, q]);
    };
    rec(0, []);
  }
  expect(fails).toEqual([]);
  return count;
}

describe('rail rules: exhaustive on a grid', () => {
  it('two cranes, queues of up to 2 positions', () => { expect(check(2, 60, 60, 2, 5)).toBeGreaterThan(1000); });
  it('three cranes, queues of up to 1 position', () => { expect(check(3, 60, 60, 1, 5)).toBeGreaterThan(1000); });
  it('four cranes, queues of up to 1 position', () => { expect(check(4, 80, 60, 1, 5)).toBeGreaterThan(1000); });
});
