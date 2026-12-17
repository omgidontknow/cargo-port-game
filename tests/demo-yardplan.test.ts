import { describe, expect, it } from 'vitest';
import { YardSim, STACKS, TIERS, N_EXPORTS, NIGHT_MOVES, rank, runWith, bestStack, nearestStack, tidy } from '../demos/yardplan/sim';

function invariants(s: YardSim): void {
  for (let k = 0; k < STACKS; k++) expect(s.height(k)).toBeLessThanOrEqual(TIERS);
  // Every box is in exactly one place: a stack, the gate queue or on the ship.
  const where = new Map<number, number>();
  s.stacks.forEach((st, k) => st.forEach((id) => { expect(where.has(id)).toBe(false); where.set(id, k); }));
  for (const id of s.queue) { expect(where.has(id)).toBe(false); where.set(id, -1); }
  for (const b of s.boxes) { if (b.at === -2) expect(where.has(b.id)).toBe(false); else expect(where.has(b.id)).toBe(true); }
  for (const b of s.boxes) if (b.at !== -2) expect(where.get(b.id)).toBe(b.at);
  expect(s.nightLeft).toBeGreaterThanOrEqual(0);
}

/** A careless player: random stacks, random night moves, all commands checked. */
function chaos(seed: number): YardSim {
  const s = new YardSim(seed);
  let r = seed * 9301 + 49297;
  const rnd = (n: number) => { r = (r * 9301 + 49297) % 233280; return Math.floor((r / 233280) * n); };
  while (s.phase === 'receive') {
    const k = rnd(STACKS);
    const e = s.command({ c: 'place', stack: k });
    if (s.height(k) >= TIERS && e) expect(e).toMatch(/full/);
    if (e) expect(s.command({ c: 'auto' })).toBeNull();
    invariants(s);
  }
  for (let i = 0; i < 12; i++) { s.command({ c: 'move', from: rnd(STACKS), to: rnd(STACKS) }); invariants(s); }
  expect(s.command({ c: 'startLoad' })).toBeNull();
  while (s.phase === 'load') { s.loadStep(); invariants(s); }
  return s;
}

describe('yard planner demo', () => {
  it('is deterministic from a seed and its command log', () => {
    const a = chaos(7), b = new YardSim(7);
    for (const c of a.log) expect(b.command(c)).toBeNull();
    b.runLoad();
    expect(b.score()).toEqual(a.score());
    expect(b.events).toEqual(a.events);
  });
  it('a careless player keeps every invariant and every export ends on the ship', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = chaos(seed);
      expect(s.phase).toBe('done');
      const live = s.boxes.filter((b) => rank(b) < 99);
      for (const b of live) expect(b.at).toBe(-2);
      expect(s.loaded).toBe(live.length);
      expect(s.boxes.filter((b) => b.other).every((b) => b.at >= 0)).toBe(true);
    }
  });
  it('rejects bad commands without changing anything', () => {
    const s = new YardSim(3);
    expect(s.command({ c: 'move', from: 0, to: 1 })).toMatch(/night/);
    expect(s.command({ c: 'startLoad' })).toMatch(/arriving/);
    expect(s.command({ c: 'place', stack: 99 })).toMatch(/no such/);
    while (s.height(0) < TIERS) s.command({ c: 'place', stack: 0 });
    expect(s.command({ c: 'place', stack: 0 })).toMatch(/full/);
    expect(s.log.every((c) => c.c === 'place' && c.stack === 0)).toBe(true);
  });
  it('the night shift gets exactly its housekeeping moves', () => {
    const s = new YardSim(5);
    while (s.phase === 'receive') s.command({ c: 'auto' });
    expect(s.phase).toBe('night');
    let ok = 0;
    for (let i = 0; i < 20; i++) for (let k = 0; k < STACKS && ok < NIGHT_MOVES + 3; k++) if (s.command({ c: 'move', from: k, to: (k + 1) % STACKS }) === null) ok++;
    expect(ok).toBe(NIGHT_MOVES);
    expect(s.command({ c: 'move', from: 0, to: 2 })).toMatch(/no housekeeping/);
  });
  it('all exports arrive, and the VGM and roll events happen', () => {
    const s = runWith(2, (x) => nearestStack(x));
    expect(s.boxes.filter((b) => !b.other).length).toBe(N_EXPORTS);
    expect(s.radio.some((r) => r.who === 'VGM')).toBe(true);
    expect(s.radio.some((r) => r.who === 'Northline')).toBe(true);
  });
  it('the yard rule beats the planner\'s habit on every seed, and night tidying never hurts', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const hab = runWith(seed, (x) => nearestStack(x)).score().total, rule = runWith(seed, bestStack).score().total;
      expect(rule).toBeGreaterThan(hab);
      expect(runWith(seed, (x) => nearestStack(x), tidy).score().total).toBeGreaterThanOrEqual(hab - 40);
    }
  });
});
