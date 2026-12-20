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
  test('yard feed (FORECAST_SPEC FC4, BACKLOG #52): measured from the transfer points, and the forecast paces loads by it', () => {
    // Measured: the time a yard transfer point is taken per export box, from the tractor being sent to it until it has left.
    const sim = createSim(scenarioById('three-crane'), 3);
    const stands = sim.layout.net.stands.filter((x) => x.kind === 'yard');
    const since = stands.map(() => -1), by = stands.map(() => -1), arrived = stands.map(() => -1), seen: number[] = [];
    let now = 0, slow = 0;
    while (sim.t < 4.5 * 3600) {
      sim.step();
      // The forecast uses it, checked 3 h in (loads still to come): a yard twice as slow per box pushes the last box back.
      // (A quicker one need not bring it forward: with TP_ON_ARRIVAL the feed is often not the limit.)
      if (sim.t === 3 * 3600) {
        now = lastBox(cranePlans(sim));
        const saved = sim.planTimes.feed;
        sim.planTimes.feed = 2 * saved;
        slow = lastBox(cranePlans(sim));
        sim.planTimes.feed = saved;
      }
      stands.forEach((st, i) => {
        const tr = st.bookedBy >= 0 ? sim.tractors.find((t) => t.id === st.bookedBy) : undefined;
        const load = !!tr && tr.wi >= 0 && sim.wis[tr.wi].kind === 'LOAD';
        if (since[i] < 0 && load) { since[i] = sim.t; by[i] = tr!.id; }
        // GET_A_BOX: timed from the tractor's arrival at the stand (the booking can be made while it is still in holding).
        if (since[i] >= 0 && sim.getABox && sim.tpOnArrival && tr && tr.id === by[i] && tr.leg === 'atPickup' && !tr.load && arrived[i] < 0) { arrived[i] = sim.t; since[i] = sim.t; }
        // Counted when the tractor leaves with its box (not one that only sat there and left empty for another zone).
        if (since[i] >= 0 && st.bookedBy === -1) { if (sim.tractors[by[i]].load) seen.push(sim.t - since[i]); since[i] = -1; arrived[i] = -1; }
      });
    }
    expect(seen.length).toBeGreaterThan(50);
    const mean = seen.reduce((a, b) => a + b, 0) / seen.length;
    expect(sim.stdTimes.nFeed).toBeGreaterThan(50);
    expect(Math.abs(sim.stdTimes.feed - mean), `feed ${sim.stdTimes.feed.toFixed(0)} s vs stands ${mean.toFixed(0)} s`).toBeLessThan(0.25 * mean);
    expect(slow, 'must fail if the forecast ignored the measured feed').toBeGreaterThan(now + 60);
  });
  test('yard feed per transfer point (FC4): a zone with two feeds two boxes at a time', () => {
    // The two-reach-stacker yard: two transfer points per zone. A yard-bound forecast (slow feed) gets later when a zone
    // loses one of its transfer points.
    const sim = createSim(scenarioById('feeder700'), 1);
    const stands = sim.layout.net.stands.filter((x) => x.kind === 'yard');
    expect(new Set(stands.map((x) => x.zone)).size).toBeLessThan(stands.length);
    while (!(sim.calls[0]?.status === 'working' && sim.wis.some((w) => w.kind === 'LOAD' && w.status === 'DONE'))) sim.step();
    sim.planTimes.feed = 1200; // yard-bound
    const both = lastBox(cranePlans(sim));
    const st = stands[0], z = st.zone;
    st.zone = -1;
    const one = lastBox(cranePlans(sim));
    st.zone = z;
    expect(one, 'must fail if the forecast fed one box per zone').toBeGreaterThan(both + 600);
  });
});
