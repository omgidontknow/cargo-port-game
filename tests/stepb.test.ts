import { describe, expect, test } from 'vitest';
import { createSim, Sim } from '../src/sim/sim';
import { scenarioById } from '../src/sim/scenarios';
import { GameLoop } from '../src/game/loop';
import { loadSave, makeSave, parseSave } from '../src/game/save';
import { cranePlans, lastBox } from '../src/sim/quay/forecast';

/** Step until the first ship is being worked, then `extra` more seconds. */
function toWork(sim: Sim, extra = 0): void {
  while (sim.calls[0]?.status !== 'working') sim.step();
  const end = sim.t + extra;
  while (sim.t < end) sim.step();
}
const movable = (sim: Sim) => {
  for (const cr of sim.cranes) for (const p of sim.cranePositions(cr, cr.seqIdx)) for (const k of [cr.id - 1, cr.id + 1]) if (sim.cranes[k] && sim.canMovePos(p, k) === null) return { pos: p, from: cr.id, to: k };
  return null;
};

describe('Step B: berth supervisor, forecast, your split', () => {
  test('one crane: the supervisor changes nothing (same fingerprint on or off)', () => {
    const a = createSim(scenarioById('default'), 3), b = createSim(scenarioById('default'), 3);
    b.supervisor = false;
    for (let i = 0; i < 3 * 3600 / a.dt; i++) { a.step(); b.step(); }
    expect(a.fingerprint()).toBe(b.fingerprint());
  });

  test('the berth window is set when work starts (scenarios that have one)', () => {
    const s = createSim(scenarioById('three-crane'), 1);
    toWork(s);
    expect(s.calls[0].deadline).toBeGreaterThan(s.t + 5 * 3600 - 300);
    expect(s.calls[0].deadline % 300).toBe(0);
    const d = createSim(scenarioById('default'), 1);
    toWork(d);
    expect(d.calls[0].deadline).toBe(-1);
  });

  test('a player move makes the split yours; the supervisor then only suggests; Hand back gives it back', () => {
    const s = createSim(scenarioById('breakdown'), 1);
    toWork(s, 2 * 3600);
    const m = movable(s);
    expect(m).not.toBeNull();
    const before = lastBox(cranePlans(s));
    const preview = lastBox(cranePlans(s, { pos: m!.pos, to: m!.to }));
    s.dispatch({ type: 'MOVE_POS', pos: m!.pos, crane: m!.to });
    s.step(); // commands apply at the start of the next tick
    expect(s.splitOverride).toBe(true);
    expect(s.cranePositions(s.cranes[m!.to], s.cranes[m!.to].seqIdx)).toContain(m!.pos);
    // The what-if matched what the move then forecast.
    expect(Math.abs(lastBox(cranePlans(s)) - preview)).toBeLessThan(60);
    expect(before).toBeGreaterThan(0);
    const n = s.splits.length;
    s.splitDue.push({ why: 'drift', crane: -1 });
    s.step();
    expect(s.splits.length).toBe(n);
    s.dispatch({ type: 'SPLIT_AUTO' });
    s.step();
    expect(s.splitOverride).toBe(false);
    s.step();
    expect(s.radio.calls.some((c) => c.who === 'Supervisor' && /Split back with me/.test(c.msg))).toBe(true);
  });

  test('a bay handed to a started crane behind it goes to the end of its run', () => {
    let checked = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = createSim(scenarioById('three-crane'), seed);
      toWork(s, 20 * 60);
      for (let i = 0; i < 400 && !checked; i++) {
        for (let j = 0; j < 30; j++) s.step();
        const a = s.cranes[0], b = s.cranes[1];
        const pa = s.cranePositions(a, a.seqIdx);
        if (!pa.length || !(b.seqIdx > 0 || b.wi >= 0)) continue;
        const east = Math.max(...pa);
        if (s.canMovePos(east, 1) !== null) continue;
        s.dispatch({ type: 'MOVE_POS', pos: east, crane: 1 });
        s.step();
        const pb = s.cranePositions(b, b.seqIdx);
        expect(pb[pb.length - 1]).toBe(east);
        checked++;
      }
      if (checked) break;
    }
    expect(checked).toBe(1);
  });

  test('moves and hand back replay identically from a save', () => {
    const g = new GameLoop('breakdown', 4);
    for (let i = 0; i < 2.5 * 3600 / g.sim.dt; i++) g.sim.step();
    const m = movable(g.sim);
    if (m) g.command({ type: 'MOVE_POS', pos: m.pos, crane: m.to });
    for (let i = 0; i < 600; i++) g.sim.step();
    g.command({ type: 'SPLIT_AUTO' });
    for (let i = 0; i < 600; i++) g.sim.step();
    const h = loadSave(parseSave(JSON.stringify(makeSave(g))));
    expect(h.sim.fingerprint()).toBe(g.sim.fingerprint());
  });

  test('re-splits stay rare: at most 4 an hour of work', () => {
    for (const id of ['breakdown', 'three-crane', 'uneven-ship']) {
      const s = createSim(scenarioById(id), 5);
      toWork(s);
      const t0 = s.t;
      while (s.calls[0].status === 'working' && s.t < t0 + 10 * 3600) s.step();
      const hrs = (s.t - t0) / 3600;
      expect(s.splits.length / hrs, id).toBeLessThanOrEqual(4);
    }
  });
});
