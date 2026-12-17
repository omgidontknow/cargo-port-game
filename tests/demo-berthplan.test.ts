import { describe, expect, it } from 'vitest';
import { BerthSim, BERTHS, CRANES, fits, runHandsOff, runGreedy } from '../demos/berthplan/sim';

function invariants(s: BerthSim): void {
  // One ship alongside a berth at a time; nobody at a berth it doesn't fit.
  for (let b = 0; b < BERTHS.length; b++) expect(s.ships.filter((x) => x.berth === b && (x.phase === 'moor' || x.phase === 'work' || x.phase === 'sail')).length).toBeLessThanOrEqual(1);
  for (const x of s.ships) if (x.phase !== 'sea' && x.phase !== 'anchor' && x.tBerth >= 0) expect(fits(x, x.berth)).toBe(true);
  // Cranes: never more in use than the pool; no ship over its limit.
  expect(s.ships.reduce((a, x) => a + x.craneNow, 0)).toBeLessThanOrEqual(s.pool);
  for (const x of s.ships) { expect(x.craneNow).toBeLessThanOrEqual(x.maxCranes); expect(x.done).toBeLessThanOrEqual(x.moves); }
  // Times run forwards.
  for (const x of s.ships) if (x.tBerth >= 0) { expect(x.tBerth).toBeGreaterThanOrEqual(x.tArrive); expect(x.tArrive).toBeGreaterThanOrEqual(0); }
  for (const x of s.ships) if (x.tGone >= 0) expect(x.tGone).toBeGreaterThan(x.tBerth);
  expect(s.pool).toBeLessThanOrEqual(CRANES);
}

/** A careless planner: random plan changes every few hours, random answers. */
function chaos(seed: number): BerthSim {
  const s = new BerthSim(seed);
  let r = seed * 9301 + 49297;
  const rnd = (n: number) => { r = (r * 9301 + 49297) % 233280; return Math.floor((r / 233280) * n); };
  while (!s.done) {
    s.step();
    if (s.t % 180 === 0) {
      const x = s.ships[rnd(s.ships.length)];
      s.command({ c: 'plan', ship: x.id, berth: rnd(2), cranes: 1 + rnd(4), earliest: rnd(3) ? -1 : s.t + rnd(12) * 60 });
    }
    for (const c of s.calls) if (!c.answered) expect(s.command({ c: 'answer', call: c.id, option: c.options[rnd(c.options.length)].id })).toBeNull();
    invariants(s);
  }
  return s;
}

describe('berth planner demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = runGreedy(4), b = new BerthSim(4);
    for (const e of a.log) { while (b.t < e.t) b.step(); expect(b.command(e.cmd)).toBeNull(); }
    while (!b.done) b.step();
    expect(b.score()).toEqual(a.score());
    expect(b.ships.map((x) => x.tGone)).toEqual(a.ships.map((x) => x.tGone));
  });
  it('the forecast agrees with what happens when nothing changes after a ship has arrived', () => {
    const s = new BerthSim(3);
    while (s.ships.some((x) => x.phase === 'sea') && !s.done) s.step(); // every ship in: no ETA error left
    const f = s.forecast().ships;
    while (!s.done) s.step();
    expect(f.map((x) => x.tGone)).toEqual(s.ships.map((x) => x.tGone));
  });
  for (let seed = 1; seed <= 20; seed++) {
    it(`seed ${seed}: every ship sails, hands off`, () => {
      const s = runHandsOff(seed);
      for (const x of s.ships) expect(x.tGone).toBeGreaterThan(0);
    });
  }
  for (let seed = 1; seed <= 6; seed++) {
    it(`seed ${seed}: invariants hold under a careless planner`, () => { chaos(seed); });
  }
  it('a planner rule beats hands off on most seeds (so planning matters)', () => {
    let wins = 0;
    for (let seed = 1; seed <= 8; seed++) if (runGreedy(seed).score().total > runHandsOff(seed).score().total) wins++;
    expect(wins).toBeGreaterThanOrEqual(6);
  });
  it('a big ship cannot go to B2', () => {
    const s = new BerthSim(1);
    expect(s.command({ c: 'plan', ship: 0, berth: 1 })).toMatch(/doesn't fit/);
  });
});
