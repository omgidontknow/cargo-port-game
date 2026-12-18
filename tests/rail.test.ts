/** The rail rules (docs/plans/RAIL_RULES.md §4 test cases, §3 guarantees) on the pure module src/sim/quay/rail.ts. */
import { describe, expect, it } from 'vitest';
import { railDecide, railState, canWork, workRange, type RailConfig } from '../src/sim/quay/rail';
import { mkWorld, step, runOut, toRail, done, type World } from './helpers/railsim';
import { Rng as RNG } from '../src/sim/rng';

/** The frozen rules plus the four agreed fixes (RAIL_RULES §8). */
const CFG: RailConfig = { gap: 20, min: 20, max: 395, behind: true, fixes: true };
const decide = (w: World, cfg = CFG) => railDecide(w.cranes.map(toRail), w.t, cfg);
/** Run until crane i is Working (or a limit); returns the tick. */
function untilWorking(w: World, i: number, cfg = CFG, limit = 2000): number {
  for (let k = 0; k < limit; k++) {
    if (railState(toRail(w.cranes[i])) === 'working' && !w.cranes[i].move) return w.t;
    const o = step(w, cfg);
    if (o.gapBroken) throw new Error(o.gapBroken);
  }
  throw new Error(`STS${i + 1} never Working`);
}

describe('rail rules: test cases', () => {
  it('TC1: two cranes whose positions clash: earlier T first, then the other', () => {
    // STS1 wants 150–160 (needs STS2 ≥ 180); STS2 wants 165–175 (needs STS1 ≤ 145).
    const w = mkWorld([{ x: 100, queue: [[150, 160, 150, 30]] }, { x: 220, queue: [[165, 175, 175, 30]] }]);
    w.cranes[1].T = -5; // STS2 asked first
    const o = decide(w);
    expect(o[1].granted).toBe(true);
    expect(o[0].granted).toBe(false);
    expect(o[0].reason).toEqual({ k: 'first', by: 1 }); // its claim would come within G of STS2's (fix 1)
    const t2 = untilWorking(w, 1);
    const t1 = untilWorking(w, 0);
    expect(t1).toBeGreaterThan(t2);
    runOut(w, CFG);
  });

  it('TC2: two requests both needing the Free crane between them: earlier first, neither waits forever', () => {
    const w = mkWorld([{ x: 50, queue: [[140, 145, 140, 30]] }, { x: 160 }, { x: 300, queue: [[170, 180, 180, 30]] }]);
    w.cranes[2].T = -1;
    const o = decide(w);
    expect(o[2].granted).toBe(true);
    expect(o[0].granted).toBe(false);
    expect(o[0].reason).toEqual({ k: 'first', by: 2 });
    const t3 = untilWorking(w, 2);
    const t1 = untilWorking(w, 0);
    expect(t1).toBeGreaterThan(t3);
    runOut(w, CFG);
  });

  it('TC3: a crane is Free (and can be moved aside) until it actually stops', () => {
    const w = mkWorld([{ x: 50, queue: [[140, 150, 140, 5]] }, { x: 155 }]);
    expect(decide(w)[1].move?.kind).toBe('aside');
    w.cranes[1].stop = 'broken';
    const o = decide(w);
    expect(o[1].move).toBeNull();
    expect(o[0].reason).toEqual({ k: 'stopped', by: 1, why: 'broken' });
  });

  it('TC4: a crane reserved the moment it finishes gets T then, and goes before a later request', () => {
    // STS2 works bay 150, then 145. STS3 (earlier T) wants 160: STS2 must be ≤ 140.
    const w = mkWorld([{ x: 30 }, { x: 150, queue: [[150, 150, 150, 10], [145, 145, 145, 10]] }, { x: 250, queue: [[160, 160, 160, 30]] }]);
    w.cranes[2].T = -1;
    expect(decide(w)[2].granted).toBe(true); // STS2 Working in the way: it finishes first (RR7)
    while (w.cranes[1].queue.length === 2) step(w, CFG);
    const tFinish = w.t;
    const o = decide(w);
    expect(o[1].reservedBy).toBe(2);
    expect(o[1].T).toBe(tFinish); // T set when reserved (RR3)
    // A later request by STS1 needing STS2 ≥ 145.
    step(w, CFG);
    w.cranes[0].queue.push({ lo: 125, hi: 125, x: 125, work: 10 });
    expect(decide(w)[0].reason).toEqual({ k: 'first', by: 2 }); // STS2 is reserved for STS3 (RR5.3)
    untilWorking(w, 2);
    const o2 = decide(w);
    expect(o2[1].granted).toBe(true); // STS2's earlier T goes first
    expect(o2[0].granted).toBe(false);
    runOut(w, CFG);
  });

  it('TC5: when the request is Working, the move-aside order disappears and the crane stops', () => {
    const w = mkWorld([{ x: 120, queue: [[140, 150, 140, 5]] }, { x: 160 }]);
    expect(decide(w)[1].move).toEqual({ to: 170, kind: 'aside', lead: -1 });
    // STS1 has reached its position while STS2 is still moving aside (only reachable without fix 4).
    w.cranes[0].x = 140;
    w.cranes[1].x = 165;
    w.cranes[1].move = { to: 170, kind: 'aside', lead: -1 };
    const o = decide(w, { ...CFG, fixes: [1, 2, 3] });
    expect(o[0].state).toBe('working');
    expect(o[1].move).toBeNull();
    // Fix 4: STS1 has not started a position STS2 is within G of, so it still asks and STS2 carries on.
    const f = decide(w);
    expect(f[0].state).toBe('free');
    expect(f[1].move).toEqual({ to: 170, kind: 'aside', lead: -1 });
  });

  it('TC6: a crane with no work has no request and no T, even when reserved', () => {
    const w = mkWorld([{ x: 50, queue: [[140, 150, 140, 5]] }, { x: 160 }]);
    const o = decide(w);
    expect(o[1].reservedBy).toBe(0);
    expect(o[1].T).toBeNull();
    expect(o[1].granted).toBe(false);
  });

  it('TC7: a request blocked by a Stopped crane claims nothing, others go on, it keeps its T', () => {
    const w = mkWorld([
      { x: 100, stop: 'broken' },
      { x: 200, queue: [[110, 110, 110, 5]] },
      { x: 300, queue: [[350, 350, 350, 5]] },
    ]);
    const o = decide(w);
    expect(o[1].reason).toEqual({ k: 'stopped', by: 0, why: 'broken' });
    expect(o[1].granted).toBe(false);
    expect(o[2].granted).toBe(true);
    const T = o[1].T;
    for (let k = 0; k < 100; k++) step(w, CFG);
    expect(w.cranes[2].queue.length).toBe(0); // STS3 got on with it
    expect(w.cranes[1].T).toBe(T);
    w.cranes[0].stop = null;
    expect(decide(w)[1].T).toBe(T);
    runOut(w, CFG);
  });

  it('TC8: a crane not here yet is Stopped: not moved aside, requests needing it say "not here yet"', () => {
    const w = mkWorld([{ x: 50, queue: [[140, 150, 140, 5]] }, { x: 160, stop: 'absent' }]);
    const o = decide(w);
    expect(o[1].move).toBeNull();
    expect(o[0].reason).toEqual({ k: 'stopped', by: 1, why: 'absent' });
  });

  it('TC9: nobody starts a move into a claimed spot', () => {
    // STS2 wants 200–210: STS3 (at 215) must go to ≥230. STS4 (at 300, newer T) wants 240 … into STS3's claim.
    const w = mkWorld([{ x: 30 }, { x: 150, queue: [[200, 210, 200, 20]] }, { x: 215 }, { x: 300, queue: [[245, 245, 245, 5]] }]);
    w.cranes[1].T = -1;
    const o = decide(w);
    expect(o[1].granted).toBe(true);
    expect(o[2].move).toEqual({ to: 230, kind: 'aside', lead: -1 });
    expect(o[3].move).toBeNull();
    runOut(w, CFG);
  });

  it('TC10: a reserved crane obeys the aside order; if its own position is beyond the spot it goes there', () => {
    const w = mkWorld([{ x: 50, queue: [[140, 150, 140, 5]] }, { x: 160, queue: [[100, 100, 100, 5]] }]);
    w.cranes[0].T = -1;
    let o = decide(w);
    expect(o[1].move).toEqual({ to: 170, kind: 'aside', lead: -1 });
    expect(o[1].reason).toEqual({ k: 'aside', for: 0 });
    const w2 = mkWorld([{ x: 50, queue: [[140, 150, 140, 5]] }, { x: 160, queue: [[250, 260, 250, 5]] }]);
    w2.cranes[0].T = -1;
    o = decide(w2);
    expect(o[1].move).toEqual({ to: 250, kind: 'own', lead: -1 });
    runOut(w, CFG);
    runOut(w2, CFG);
  });

  it('TC11: cranes in the way on both sides are both reserved', () => {
    // STS2 stands east of its position (stretch 100–120): STS1 at 95 must go to ≤ 80. STS3 is gantrying west to its
    // own bay 139, which would end inside 140: it finishes its move, then moves aside to 140.
    const w = mkWorld([{ x: 95 }, { x: 120, queue: [[100, 105, 100, 5]] }, { x: 200, queue: [[139, 139, 139, 5]] }]);
    w.cranes[2].move = { to: 139, kind: 'own', lead: -1 };
    w.cranes[2].T = 0;
    w.cranes[1].T = -1;
    const o = decide(w);
    expect(o[1].granted).toBe(true);
    expect(o[0].reservedBy).toBe(1);
    expect(o[2].reservedBy).toBe(1);
    expect(o[0].move?.to).toBe(80);
    expect(o[2].move?.to).toBe(139); // finishes its move first
    // (A constructed state: RR1b would not have let STS3 start that move, so it isn't run on.)
  });

  it('TC12: setting off behind a moving crane only if its position ends G beyond', () => {
    // STS2 moving east from 120 to 300 (own). STS1 at 95 wants 200: 300 ≥ 200 + 20 → may set off behind.
    const mk = (target: number) => {
      const w = mkWorld([{ x: 95, queue: [[target, target, target, 5]] }, { x: 120, queue: [[300, 310, 300, 5]] }]);
      w.cranes[1].move = { to: 300, kind: 'own', lead: -1 };
      w.cranes[1].T = -1;
      return w;
    };
    const w = mk(200);
    const o = decide(w);
    expect(o[0].move).toEqual({ to: 200, kind: 'behind', lead: 1 });
    runOut(w, CFG);
    const w2 = mk(290);
    const o2 = decide(w2);
    expect(o2[0].move).toBeNull();
    expect(o2[0].reason).toEqual({ k: 'pass', by: 1 });
    // With RR8 off: waits as well, then gets there.
    const w3 = mk(200);
    expect(decide(w3, { ...CFG, behind: false })[0].move).toBeNull();
    runOut(w3, { ...CFG, behind: false });
  });

  it('TC13: a position near the east end can\'t go to STS1 of three', () => {
    expect(workRange(0, 3, CFG)).toEqual({ lo: 20, hi: 355 });
    expect(canWork(0, 3, { lo: 360, hi: 370 }, CFG)).toBe(false);
    expect(canWork(2, 3, { lo: 360, hi: 370 }, CFG)).toBe(true);
    const w = mkWorld([{ x: 100, queue: [[360, 370, 360, 5]] }, { x: 200 }, { x: 300 }]);
    expect(decide(w)[0].reason).toEqual({ k: 'impossible' });
  });

  it('TC14: a move within its own position is Working, not a request, never aside', () => {
    const w = mkWorld([{ x: 50, queue: [[130, 137, 130, 5]] }, { x: 160, queue: [[100, 100, 100, 5]] }]);
    w.cranes[0].x = 130;
    w.cranes[0].move = { to: 137, kind: 'own', lead: -1 };
    w.cranes[1].T = -1;
    const o = decide(w);
    expect(o[0].state).toBe('working');
    expect(o[0].T).toBeNull();
    expect(o[0].move).toEqual({ to: 137, kind: 'own', lead: -1 }); // reserved for STS2 maybe, but never ordered aside
  });
});

/** A random world that respects RR5a: each crane's positions lie in its work range; cranes start G apart. */
function randomWorld(rng: RNG, n: number, cfg: RailConfig, maxQ: number): World {
  const xs: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = workRange(i, n, cfg);
    const lo = Math.max(r.lo, i ? xs[i - 1] + cfg.gap : r.lo);
    xs.push(lo + Math.floor(rng.next() * Math.max(0, Math.min(r.hi, lo + 80) - lo)));
  }
  if (xs[n - 1] > cfg.max) return randomWorld(rng, n, cfg, maxQ);
  return mkWorld(
    xs.map((x, i) => {
      const r = workRange(i, n, cfg);
      const q: [number, number, number, number][] = [];
      const k = Math.floor(rng.next() * (maxQ + 1));
      for (let j = 0; j < k; j++) {
        const w = rng.next() < 0.5 ? 0 : 7;
        const lo = r.lo + Math.floor(rng.next() * (r.hi - r.lo - w));
        q.push([lo, lo + w, rng.next() < 0.5 ? lo : lo + w, 5 + Math.floor(rng.next() * 60)]);
      }
      return { x, queue: q };
    }),
  );
}

describe('rail rules: guarantees on random worlds', () => {
  it('G1 safety, G2 no starvation, G5 no impossible request (with breakdowns and holds)', () => {
    const rng = new RNG(1234);
    const fails: string[] = [];
    for (let k = 0; k < 400; k++) {
      const n = 2 + Math.floor(rng.next() * 3);
      const w = randomWorld(rng, n, CFG, 4);
      // Random stops between moves, released after a while (G2 holds once nothing is Stopped).
      const plan = w.cranes.map(() => (rng.next() < 0.3 ? [Math.floor(rng.next() * 200), Math.floor(rng.next() * 300)] : null));
      const start = JSON.stringify(w);
      try {
        for (let s = 0; s < 30000 && !done(w); s++) {
          w.cranes.forEach((c, i) => { const p = plan[i]; c.stop = p && w.t >= p[0] && w.t < p[0] + p[1] && !c.move ? 'broken' : c.move ? c.stop : null; });
          const o = step(w, CFG);
          if (o.gapBroken) throw new Error('gap ' + o.gapBroken);
          if (o.orders.some((x) => x.reason?.k === 'impossible')) throw new Error('impossible');
        }
        if (!done(w)) throw new Error('starved: ' + JSON.stringify(w.cranes.map((c) => [c.x, c.queue.length, c.T])));
      } catch (e) {
        fails.push(`#${k} ${(e as Error).message}\n  start ${start}`);
      }
    }
    expect(fails.slice(0, 3)).toEqual([]);
  });

  // The three holes found in the frozen text (RAIL_RULES §8): the smallest worlds that deadlock without each fix.
  const HOLES: [number, Parameters<typeof mkWorld>[0]][] = [
    [1, [{ x: 40, queue: [[240, 240, 240, 10]] }, { x: 60, queue: [[70, 70, 70, 10]] }]],
    [2, [{ x: 40, queue: [[130, 130, 130, 10]] }, { x: 70, queue: [[170, 170, 170, 10]] }, { x: 110 }]],
    [3, [{ x: 50, queue: [[250, 250, 250, 10], [310, 310, 310, 10]] }, { x: 90 }, { x: 130, queue: [[330, 330, 330, 10]] }, { x: 180, queue: [[140, 140, 140, 10], [80, 80, 80, 10]] }]],
  ];
  for (const [fix, spec] of HOLES) {
    it(`hole ${fix}: deadlocks without fix ${fix}, finishes with it`, () => {
      const without = mkWorld(spec);
      runOut(without, { ...CFG, fixes: [1, 2, 3, 4].filter((f) => f !== fix) }, 5000);
      expect(done(without)).toBe(false);
      const w = mkWorld(spec);
      runOut(w, { ...CFG, fixes: undefined }, 5000); // on by default
      expect(done(w)).toBe(true);
    });
  }

  it('hole 4: without fix 4 a crane enters a position a trapped neighbour is within G of; with it, it waits', () => {
    // STS2 must clear to 170 for STS1's position [140, 150], but STS3 works at 185 for a while.
    const spec: Parameters<typeof mkWorld>[0] = [{ x: 100, queue: [[140, 150, 140, 5], [150, 150, 150, 5]] }, { x: 160 }, { x: 185, queue: [[185, 185, 185, 100]] }];
    expect(() => runOut(mkWorld(spec), { ...CFG, fixes: [1, 2, 3] }, 5000)).toThrow(/within G/);
    const w = mkWorld(spec);
    runOut(w, CFG, 5000);
    expect(done(w)).toBe(true);
  });

  it('G4: the same state gives the same orders', () => {
    const rng = new RNG(99);
    for (let k = 0; k < 50; k++) {
      const w = randomWorld(rng, 3, CFG, 3);
      for (let s = 0; s < 30; s++) step(w, CFG);
      expect(JSON.stringify(decide(w))).toBe(JSON.stringify(decide(JSON.parse(JSON.stringify(w)))));
    }
  });
});
