import { describe, expect, test } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { cranePlans, lastBox } from '../src/sim/quay/forecast';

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

describe('a crane joining under your split (BACKLOG #36)', () => {
  test('takes its share; the rest of your split stays', () => {
    let done = 0;
    for (const seed of [1, 2, 3]) {
      const s = createSim(scenarioById('three-crane'), seed);
      while (s.calls[0]?.status !== 'working') s.step();
      const t0 = s.t;
      while (s.t < t0 + 1800) s.step();
      // Take the split: reorder one of STS1's bays.
      const c = s.cranes[0], ps = s.cranePositions(c, c.seqIdx);
      if (ps.length < 3 || s.canMovePos(ps[ps.length - 1], 0, 1) !== null) continue;
      s.dispatch({ type: 'MOVE_POS', pos: ps[ps.length - 1], crane: 0, at: 1 });
      s.step();
      expect(s.splitOverride, `${seed}`).toBe(true);
      const mine = s.cranePositions(c, c.seqIdx);
      while (s.cranes[2].joinAt >= 0 || !s.cranes[2].active) s.step();
      for (let i = 0; i < 10; i++) s.step();
      expect(s.cranePositions(s.cranes[2], s.cranes[2].seqIdx).length, `${seed} STS3 has bays`).toBeGreaterThan(0);
      expect(s.splitOverride, `${seed} still your split`).toBe(true);
      // STS1's order is unchanged apart from bays done or handed to STS3.
      const now = s.cranePositions(c, c.seqIdx);
      expect(now.every((p, i, a) => i === 0 || mine.indexOf(p) > mine.indexOf(a[i - 1])), `${seed} order kept`).toBe(true);
      expect(finish(s, `three-crane ${seed}`)).toBeGreaterThan(0);
      done++;
    }
    expect(done).toBeGreaterThanOrEqual(2);
  }, 240_000);
});
