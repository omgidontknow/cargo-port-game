import { describe, expect, test } from 'vitest';
import { runCost, splitPositions, SplitCrane, SplitPos } from '../src/sim/quay/split';

const P = (pos: number, work: number, lockedTo = -1): SplitPos => ({ pos, lo: 100 + pos * 14, hi: 100 + pos * 14, work, lockedTo });
const C = (id: number, x: number, extra: Partial<SplitCrane> = {}): SplitCrane => ({ id, x, avail: 0, reachLo: -Infinity, reachHi: Infinity, minPos: -Infinity, ...extra });

describe('crane split (step B)', () => {
  test('contiguous runs in rail order, every position once', () => {
    const r = splitPositions([C(0, 100), C(1, 160), C(2, 220)], [0, 1, 2, 3, 4, 5, 6, 7, 8].map((p) => P(p, 1000)));
    expect(r.groups.flat()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    for (const g of r.groups) for (let i = 1; i < g.length; i++) expect(g[i]).toBe(g[i - 1] + 1);
  });

  test('splits by time, not count: heavy positions get a crane to themselves', () => {
    const ps = [P(0, 5000), P(1, 5000), P(2, 600), P(3, 600), P(4, 600), P(5, 600)];
    const r = splitPositions([C(0, 100), C(1, 170)], ps);
    // Three positions each would leave crane 0 at ~10,600 s; time-balanced, it takes the two heavy ones (or fewer).
    expect(r.groups[0].length).toBeLessThanOrEqual(2);
    expect(r.finish).toBeLessThan(10000);
  });

  test('a position locked to a crane stays with it', () => {
    const ps = [P(0, 1000), P(1, 1000), P(2, 1000), P(3, 1000, 0)];
    const r = splitPositions([C(0, 100), C(1, 170)], ps);
    expect(r.groups[0]).toContain(3);
  });

  test('a crane that has started is not handed positions behind it', () => {
    const ps = [P(0, 3000), P(1, 3000), P(2, 300, 1), P(3, 300)];
    const r = splitPositions([C(0, 100), C(1, 128, { minPos: 2 })], ps);
    expect(r.groups[1].every((p) => p >= 2)).toBe(true);
  });

  test('reach: a crane next to a broken one cannot work past it', () => {
    // Crane 1 broken at x 170 (avail far away); crane 2 can only reach x >= 190, so position 5 (x 170) is not its.
    const ps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((p) => P(p, 1000));
    const r = splitPositions([C(0, 100, { reachHi: 150 }), C(1, 170, { avail: 20000 }), C(2, 230, { reachLo: 190 })], ps);
    for (const p of r.groups[2]) expect(100 + p * 14).toBeGreaterThanOrEqual(190);
    for (const p of r.groups[0]) expect(100 + p * 14).toBeLessThanOrEqual(150);
    expect(Number.isFinite(r.finish)).toBe(true);
  });

  test('no valid split reads as an infinite finish', () => {
    const r = splitPositions([C(0, 100, { reachHi: 110 })], [P(0, 100), P(5, 100)]);
    expect(r.finish).toBe(Infinity);
  });

  test('an idle crane with nothing to do does not set the finish', () => {
    expect(runCost(C(0, 100, { avail: 99999 }), 0, [])).toBe(-Infinity);
    const r = splitPositions([C(0, 100), C(1, 300, { avail: 99999 })], [P(0, 100), P(1, 100)]);
    expect(r.finish).toBeLessThan(1000);
  });

  test('deterministic', () => {
    const ps = [0, 1, 2, 3, 4, 5].map((p) => P(p, 700 + (p % 3) * 100));
    const a = splitPositions([C(0, 100), C(1, 160)], ps), b = splitPositions([C(0, 100), C(1, 160)], ps);
    expect(a).toEqual(b);
  });
});
