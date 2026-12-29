import { describe, expect, it } from 'vitest';
import { createSim, CRANE_GAP, PORTAL_HALF, RAIL_MAX, YARD_QUEUE_CAP } from '../src/sim/sim';
import { scenarioById, SCENARIOS } from '../src/sim/scenarios';
import { checkInvariants } from '../src/sim/invariants';
import { dueOut, nextLoads } from '../src/sim/due';

/** Step A: several STS cranes on one rail (docs/plans/done/STEP_A_PLAN.md). */
describe('cranes on one rail', () => {
  it('keeps one crane and one crane lane in every older scenario', () => {
    for (const sc of SCENARIOS.filter((s) => !s.cranes)) {
      const sim = createSim(sc, 1);
      expect(sim.cranes.length, sc.id).toBe(1);
      expect(sim.layout.craneLanes, sc.id).toEqual([sim.layout.serviceLink]);
    }
  });

  it('works a ship with three cranes: STS3 joins, takes bays, and the ship finishes', () => {
    const sim = createSim(scenarioById('three-crane'), 1);
    let joined = false, minGap = Infinity;
    while (sim.t < 9 * 3600 && sim.calls[0].status !== 'gone') {
      sim.step();
      if (sim.cranes[2].active && sim.cranePositions(sim.cranes[2]).length) joined = true;
      for (let k = 1; k < 3; k++) minGap = Math.min(minGap, sim.cranes[k].x - sim.cranes[k - 1].x);
      if (sim.tick % 600 === 0) expect(checkInvariants(sim)).toEqual([]);
    }
    expect(joined).toBe(true);
    expect(sim.calls[0].status).toBe('gone');
    expect(minGap).toBeGreaterThanOrEqual(CRANE_GAP - 0.01);
    for (const c of sim.cranes) expect(c.stats.moves, c.name).toBeGreaterThan(0);
    expect(sim.cranes.reduce((a, c) => a + c.stats.moves, 0)).toBe(sim.calls[0].moves);
  });

  it('splits the bays into contiguous runs, west to east', () => {
    const sim = createSim(scenarioById('crowded-rail'), 1);
    sim.run(40 * 60);
    const runs = sim.cranes.map((c) => sim.cranePositions(c));
    const flat = runs.flat();
    expect([...flat].sort((a, b) => a - b)).toEqual(flat);
    expect(new Set(flat).size).toBe(flat.length);
  });

  it('moves a bay to any crane unless started or it could jam the rail; orders stay consecutive', () => {
    const sim = createSim(scenarioById('crowded-rail'), 1);
    sim.run(40 * 60);
    const [a, b, c] = sim.cranes.map((cr) => sim.cranePositions(cr));
    // STS1's first bay to STS3, past STS2 (owner, 2026-12-16: anywhere): refused only if started or it could jam.
    const why = sim.canMovePos(a[0], 2);
    if (why !== null) expect(why).toMatch(/started|waiting for each other/);
    // STS3's first bay to STS2 (west): allowed while untouched.
    const before = sim.cranePositions(sim.cranes[1]).length;
    sim.dispatch({ type: 'DEV_MOVE_POS', pos: c[0], crane: 1 });
    sim.step();
    if (sim.lastReject && sim.lastReject.t === sim.t - sim.dt) expect(sim.lastReject.msg).toMatch(/started/);
    else expect(sim.cranePositions(sim.cranes[1]).length).toBe(before + 1);
    expect(b.length).toBeGreaterThan(0);
    // Orders stay consecutive per crane (the holding area releases them strictly).
    for (const cr of sim.cranes) {
      const orders = cr.seq.map((id) => sim.wis[id].order).filter((o) => o >= 0);
      for (let i = 1; i < orders.length; i++) expect(orders[i], cr.name).toBe(orders[i - 1] + 1);
    }
  });

  it('breaks a crane down after its move and repairs it; the engineer only guesses', () => {
    const sim = createSim(scenarioById('three-crane'), 2);
    sim.run(50 * 60);
    sim.dispatch({ type: 'DEV_BREAK', crane: 1, minutes: 20 });
    let downAt = -1;
    while (sim.t < 3 * 3600) {
      sim.step();
      const c = sim.cranes[1];
      if (downAt < 0 && c.downUntil >= 0) {
        downAt = sim.t;
        expect(c.downUntil - sim.t).toBeCloseTo(20 * 60, -1);
        const guess = c.downGuess - sim.t;
        expect(guess).toBeGreaterThanOrEqual(0.7 * 20 * 60 - 1);
        expect(guess).toBeLessThanOrEqual(1.3 * 20 * 60 + 1);
      }
      if (downAt >= 0 && c.downUntil < 0) break;
    }
    expect(downAt).toBeGreaterThan(0);
    expect(sim.t - downAt).toBeGreaterThanOrEqual(20 * 60 - 1);
    expect(sim.t - downAt).toBeLessThan(21 * 60);
  });

  it('fixed tractors: a tractor only ever works for its own crane', () => {
    const sim = createSim(scenarioById('breakdown'), 1);
    while (sim.t < 4 * 3600) {
      sim.step();
      for (const t of sim.tractors) if (t.wi >= 0 && sim.wis[t.wi].call === sim.activeCall) expect(sim.wis[t.wi].crane, t.name).toBe(t.fixedTo);
    }
  });

  it('radio, due-out cues and next loads speak for every crane', () => {
    const sim = createSim(scenarioById('three-crane'), 1);
    sim.run(2 * 3600);
    const who = new Set(sim.radio.calls.map((c) => c.who));
    expect(who.has('STS1') && who.has('STS2')).toBe(true);
    // A tractor names the crane it is holding up, and only says so while that crane is waiting.
    expect(sim.radio.calls.some((c) => /STS\d's waiting on me/.test(c.msg))).toBe(true);
    expect(sim.radio.calls.some((c) => /Crane's waiting on me/.test(c.msg))).toBe(false);
    const loads = nextLoads(sim);
    expect(loads.by?.map((b) => b.crane)).toEqual(sim.cranes.filter((c) => c.active && c.downUntil < 0).map((c) => c.name));
    const exp = [...sim.containers.values()].find((c) => c.flow !== 'IMP' && c.loc.k === 'yard' && c.boundWi < 0 && loads.includes(c.wclass));
    if (exp) expect(dueOut(sim, exp, loads).label).toMatch(/ on STS\d in /);
    for (const h of sim.radio.health) expect(h.craneWait).toBeLessThanOrEqual(100);
  });

  it('keeps the yard queue off the crane rail: its buffer stands lie past the rail end (owner report)', () => {
    for (const sc of SCENARIOS) {
      const sim = createSim(sc, 1), net = sim.layout.net;
      expect(sim.layout.bufferStands.length, sc.id).toBe(YARD_QUEUE_CAP);
      for (const id of sim.layout.bufferStands) for (const p of net.links[net.stands[id].link].line.pts) expect(p.x, `${sc.id} ${net.stands[id].name}`).toBeGreaterThan(RAIL_MAX + PORTAL_HALF);
      for (const lane of sim.layout.craneLanes) expect(net.stands.some((st) => st.link === lane), sc.id).toBe(false);
    }
  });
});
