import { describe, expect, test } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { stuckPair } from '../src/sim/quay/order';
import { cranePlans, lastBox } from '../src/sim/quay/forecast';

const r = (...xs: number[]) => xs.map((x) => ({ lo: x, hi: x }));

/** Run a ship to the end with invariants on; returns the last box time. */
function finish(s: Sim, label: string): number {
  const t0 = s.t;
  while (s.calls[0].status === 'working' && s.t < t0 + 14 * 3600) {
    s.step();
    if (s.tick % 300 === 0) expect(checkInvariants(s), `${label} t${s.t}`).toEqual([]);
  }
  expect(s.calls[0].status, label).not.toBe('working');
  return Math.max(...s.wis.filter((w) => w.call === 0).map((w) => w.tDone));
}

describe('bays go anywhere, with the cost shown (owner, 2026-12-16)', () => {
  test('the rule: only orders where two cranes could wait for each other for good are refused', () => {
    expect(stuckPair([r(100, 50), r(200, 250)], 20)).toBe(-1); // apart
    expect(stuckPair([r(100, 190, 50), r(200, 110, 300)], 20)).toBe(0); // each wants where the other stands
    expect(stuckPair([r(100, 300), r(400, 200)], 20)).toBe(-1); // one finishes and moves aside
    expect(stuckPair([r(100, 300, 50), r(400, 350, 500)], 20)).toBe(-1); // STS1 into STS2's run, then back: waits only
    expect(stuckPair([r(0), r(100, 190, 50), r(200, 110, 300)], 20)).toBe(1); // middle pair
  });

  test('a bay dropped inside a neighbour\'s run: done there, ship finishes, preview honest', () => {
    let done = 0;
    for (const [id, seed] of [['uneven-ship', 1], ['three-crane', 2], ['uneven-ship', 3], ['three-crane', 4]] as const) {
      const s = createSim(scenarioById(id), seed);
      while (s.calls[0]?.status !== 'working') s.step();
      const t0 = s.t;
      while (s.t < t0 + 3600) s.step();
      // A middle bay of one crane into the middle of its neighbour's bays left.
      let mv: { pos: number; to: number; at: number } | null = null;
      for (const cr of s.cranes) for (const p of s.cranePositions(cr, cr.seqIdx).slice(1, -1)) for (const to of [cr.id - 1, cr.id + 1]) {
        const o = s.cranes[to];
        if (mv || !o) continue;
        const n = s.cranePositions(o, o.seqIdx).length;
        if (n >= 3 && s.canMovePos(p, to, 2) === null) mv = { pos: p, to, at: 2 };
      }
      if (!mv) continue;
      const fc = lastBox(cranePlans(s, mv));
      s.dispatch({ type: 'MOVE_POS', pos: mv.pos, crane: mv.to, at: mv.at });
      s.step();
      const o = s.cranes[mv.to];
      expect(s.cranePositions(o, o.seqIdx)[mv.at], `${id} ${seed}`).toBe(mv.pos);
      const end = finish(s, `${id} ${seed}`);
      const by = s.wis.filter((w) => w.call === 0 && s.calls[0].bays[w.bay].pos === mv!.pos && (w.kind === 'DSCH' || w.kind === 'LOAD'));
      expect(by.every((w) => w.crane === mv!.to), `${id} ${seed}`).toBe(true);
      expect(Math.abs(end - fc) / 60, `${id} ${seed} preview`).toBeLessThan(90); // sanity only: the honesty gate (soak) checks accuracy
      done++;
    }
    expect(done).toBeGreaterThanOrEqual(2);
  }, 180_000);

  test('reorder within a crane: its last bay next (after any it has started)', () => {
    let done = 0;
    for (const [id, seed] of [['uneven-ship', 2], ['three-crane', 3], ['soak-fixed', 1]] as const) {
      const s = createSim(scenarioById(id), seed);
      while (s.calls[0]?.status !== 'working') s.step();
      const t0 = s.t;
      while (s.t < t0 + 1800) s.step();
      const c = s.cranes.find((k) => k.active && s.cranePositions(k, k.seqIdx).length >= 3);
      if (!c) continue;
      const last = s.cranePositions(c, c.seqIdx).at(-1)!;
      if (s.canMovePos(last, c.id, 1) !== null) continue;
      const fc = lastBox(cranePlans(s, { pos: last, to: c.id, at: 1 }));
      s.dispatch({ type: 'MOVE_POS', pos: last, crane: c.id, at: 1 });
      s.step();
      const ps = s.cranePositions(c, c.seqIdx);
      expect(ps.indexOf(last), `${id} ${seed}`).toBeLessThan(ps.length - 1); // earlier (only bays it has started stay ahead)
      const end = finish(s, `${id} ${seed} reorder`);
      expect(Math.abs(end - fc) / 60, `${id} ${seed} preview`).toBeLessThan(90); // sanity only: the honesty gate (soak) checks accuracy
      done++;
    }
    expect(done).toBeGreaterThanOrEqual(2);
  }, 180_000);
});
